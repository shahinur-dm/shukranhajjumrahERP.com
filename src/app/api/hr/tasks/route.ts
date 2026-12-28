import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession } from "@/lib/rbac";
import { Contact, EmployeeTask } from "@/models";
import { findLinkedEmployeeForUser } from "@/lib/hr-smart";

function canManageAllTasks(role: string) {
  return role === "admin" || role === "manager";
}

export async function GET(req: NextRequest) {
  const { session, error } = await requireSession();
  if (error || !session) return error!;
  await connectDB();

  const { searchParams } = new URL(req.url);
  const employeeId = searchParams.get("employeeId") || "";
  const status = searchParams.get("status") || "";
  const priority = searchParams.get("priority") || "";
  const q = String(searchParams.get("q") || "").trim();

  const isHrAdmin = canManageAllTasks(session.role);
  const meEmployee = await findLinkedEmployeeForUser(session);

  const filter: Record<string, unknown> = {};
  if (!isHrAdmin && session.role !== "accountant") {
    filter.employeeId = meEmployee?._id || "__none__";
  } else if (employeeId) {
    filter.employeeId = employeeId;
  }
  if (status && status !== "all") filter.status = status;
  if (priority && priority !== "all") filter.priority = priority;
  if (q) {
    const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ title: rx }, { description: rx }, { employeeName: rx }, { category: rx }];
  }

  const [rows, employees] = await Promise.all([
    EmployeeTask.find(filter).sort({ createdAt: -1 }).limit(300).lean(),
    Contact.find({ type: "employee", isActive: true })
      .select("_id name nameBn mobile whatsapp designation department avatarUrl cardNumber")
      .sort({ name: 1 })
      .lean(),
  ]);

  const empMap = new Map(employees.map((e) => [String(e._id), e]));
  const enriched = rows.map((t) => {
    const emp = empMap.get(String(t.employeeId));
    return {
      ...t,
      designation: emp?.designation || "",
      department: emp?.department || "",
      mobile: emp?.mobile || "",
      whatsapp: emp?.whatsapp || emp?.mobile || "",
      avatarUrl: emp?.avatarUrl || "",
      cardNumber: (emp as { cardNumber?: string } | undefined)?.cardNumber || "",
    };
  });

  return NextResponse.json({
    data: enriched,
    employees: isHrAdmin || session.role === "accountant" ? employees : meEmployee ? [meEmployee] : [],
    canManageTasks: isHrAdmin,
    meEmployee,
  });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireSession();
  if (error || !session) return error!;
  if (!canManageAllTasks(session.role)) {
    return NextResponse.json({ error: "forbidden", message: "Only HR / Admin can assign tasks." }, { status: 403 });
  }
  await connectDB();

  const body = await req.json().catch(() => ({}));
  const employeeId = String(body.employeeId || "").trim();
  const title = String(body.title || "").trim();
  if (!employeeId || !title) {
    return NextResponse.json({ error: "missing_fields", message: "Employee and task title are required." }, { status: 400 });
  }

  const employee = await Contact.findOne({ _id: employeeId, type: "employee", isActive: true }).lean();
  if (!employee) {
    return NextResponse.json({ error: "missing_employee", message: "Selected employee not found." }, { status: 404 });
  }

  const task = await EmployeeTask.create({
    employeeId: employee._id,
    employeeName: employee.name || (employee as { nameBn?: string }).nameBn,
    title,
    description: String(body.description || "").trim(),
    category: String(body.category || "General").trim() || "General",
    priority: ["urgent", "high", "normal", "low"].includes(String(body.priority)) ? String(body.priority) : "normal",
    status: "pending",
    dueDate: body.dueDate ? new Date(body.dueDate) : undefined,
    whatsappSentAt: body.whatsappSent ? new Date() : undefined,
    whatsappSentCount: body.whatsappSent ? 1 : 0,
    assignedBy: session.id,
    assignedByName: session.name,
  });

  return NextResponse.json({
    ok: true,
    data: {
      ...task.toObject(),
      mobile: employee.mobile || "",
      whatsapp: employee.whatsapp || employee.mobile || "",
      designation: employee.designation || "",
      department: employee.department || "",
      avatarUrl: employee.avatarUrl || "",
    },
  }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const { session, error } = await requireSession();
  if (error || !session) return error!;
  await connectDB();

  const body = await req.json().catch(() => ({}));
  const id = String(body.id || body._id || "");
  if (!id) return NextResponse.json({ error: "missing_id" }, { status: 400 });

  const task = await EmployeeTask.findById(id);
  if (!task) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const isHrAdmin = canManageAllTasks(session.role);
  if (!isHrAdmin) {
    const me = await findLinkedEmployeeForUser(session);
    if (!me || String(me._id) !== String(task.employeeId)) {
      return NextResponse.json({ error: "forbidden" }, { status: 403 });
    }
  }

  if (body.action === "mark_whatsapp_sent") {
    task.whatsappSentAt = new Date();
    task.whatsappSentCount = Number(task.whatsappSentCount || 0) + 1;
    await task.save();
    return NextResponse.json({ ok: true, data: task });
  }

  if (body.status && ["pending", "in_progress", "completed", "cancelled"].includes(String(body.status))) {
    task.status = String(body.status);
    if (task.status === "completed") task.completedAt = new Date();
    else task.completedAt = undefined;
  }

  if (isHrAdmin) {
    if (body.title !== undefined) task.title = String(body.title).trim();
    if (body.description !== undefined) task.description = String(body.description).trim();
    if (body.category !== undefined) task.category = String(body.category).trim();
    if (body.priority && ["urgent", "high", "normal", "low"].includes(String(body.priority))) {
      task.priority = String(body.priority);
    }
    if (body.dueDate !== undefined) {
      task.dueDate = body.dueDate ? new Date(body.dueDate) : undefined;
    }
  }

  await task.save();
  return NextResponse.json({ ok: true, data: task });
}

export async function DELETE(req: NextRequest) {
  const { session, error } = await requireSession();
  if (error || !session) return error!;
  if (!canManageAllTasks(session.role)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  await connectDB();

  const id = new URL(req.url).searchParams.get("id") || "";
  if (!id) return NextResponse.json({ error: "missing_id" }, { status: 400 });
  await EmployeeTask.findByIdAndDelete(id);
  return NextResponse.json({ ok: true });
}
