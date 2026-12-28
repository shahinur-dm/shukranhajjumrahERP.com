import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, requireWrite } from "@/lib/rbac";
import { Contact, EmployeeLeave } from "@/models";
import { leaveDays } from "@/lib/hr-records";
import { LEAVE_ANNUAL_QUOTAS, findLinkedEmployeeForUser, syncLeaveToAttendance } from "@/lib/hr-smart";
import { findEmployee } from "@/lib/payroll-server";

export async function GET(req: NextRequest) {
  const { session, error } = await requireSession();
  if (error || !session) return error!;
  await connectDB();
  const canManageHr = session.role === "admin" || session.role === "manager";
  const meEmployee = await findLinkedEmployeeForUser(session);
  const { searchParams } = new URL(req.url);
  const employeeId = searchParams.get("employeeId") || "";
  const status = searchParams.get("status") || "";
  const filter: Record<string, unknown> = {};
  if (!canManageHr && session.role !== "accountant") {
    filter.employeeId = meEmployee?._id || "__none__";
  } else if (employeeId) {
    filter.employeeId = employeeId;
  }
  if (status && status !== "all") filter.status = status;

  const yearStart = new Date(new Date().getFullYear(), 0, 1);
  const [rows, employees, approvedYearLeaves] = await Promise.all([
    EmployeeLeave.find(filter).sort({ from: -1, createdAt: -1 }).limit(300).lean(),
    Contact.find({ type: "employee", isActive: true })
      .select("_id name nameBn mobile whatsapp designation department avatarUrl")
      .sort({ name: 1 })
      .lean(),
    EmployeeLeave.find({ status: "approved", from: { $gte: yearStart } })
      .select("employeeId leaveType days")
      .lean(),
  ]);

  const empMap = new Map(employees.map((e) => [String(e._id), e]));
  const usedByEmp: Record<string, Record<string, number>> = {};
  for (const lv of approvedYearLeaves) {
    const eid = String(lv.employeeId);
    if (!usedByEmp[eid]) usedByEmp[eid] = {};
    const t = String(lv.leaveType || "casual");
    usedByEmp[eid][t] = (usedByEmp[eid][t] || 0) + Number(lv.days || 0);
  }

  const data = rows.map((r) => {
    const emp = empMap.get(String(r.employeeId));
    return {
      ...r,
      mobile: emp?.mobile || "",
      whatsapp: emp?.whatsapp || emp?.mobile || "",
      designation: emp?.designation || "",
      department: emp?.department || "",
      avatarUrl: emp?.avatarUrl || "",
    };
  });

  return NextResponse.json({
    data,
    quotas: LEAVE_ANNUAL_QUOTAS,
    usedByEmp,
    canManageHr,
    meEmployee,
    employees: canManageHr || session.role === "accountant" ? employees : meEmployee ? [meEmployee] : [],
  });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireSession();
  if (error || !session) return error!;
  await connectDB();
  const canManageHr = session.role === "admin" || session.role === "manager";
  const body = await req.json();
  let employee = null;
  if (canManageHr) {
    employee = await findEmployee(String(body.employeeId || ""));
  } else {
    employee = await findLinkedEmployeeForUser(session);
  }
  if (!employee) {
    return NextResponse.json(
      { error: "missing_employee", message: "Link your staff profile to submit leave requests." },
      { status: 400 },
    );
  }
  const from = new Date(body.from);
  const to = new Date(body.to);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to < from) {
    return NextResponse.json({ error: "invalid_dates" }, { status: 400 });
  }
  const days = Number(body.days || leaveDays(from, to));
  const nextStatus = canManageHr && body.status === "approved" ? "approved" : "pending";
  const row = await EmployeeLeave.create({
    employeeId: employee._id,
    employeeName: employee.name || employee.nameBn,
    leaveType: body.leaveType || "casual",
    from,
    to,
    days,
    reason: body.reason,
    status: nextStatus,
    ...(nextStatus === "approved" ? { approvedBy: session.id, decidedAt: new Date() } : {}),
    createdBy: session.id,
  });

  if (nextStatus === "approved") {
    await syncLeaveToAttendance({
      employeeId: row.employeeId,
      employeeName: row.employeeName || undefined,
      leaveType: row.leaveType || undefined,
      from: row.from,
      to: row.to,
      status: "approved",
    });
  }

  return NextResponse.json({ data: row }, { status: 201 });
}

export async function PUT(req: NextRequest) {
  const { session, error } = await requireWrite();
  if (error || !session) return error!;
  if (session.role !== "admin" && session.role !== "manager") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  await connectDB();
  const body = await req.json();
  const id = String(body.id || body._id || "");
  const row = await EmployeeLeave.findById(id);
  if (!row) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (body.status === "approved" || body.status === "rejected" || body.status === "pending") {
    row.status = body.status;
    row.approvedBy = session.id as never;
    row.decidedAt = new Date();
  }
  if (body.reason != null) row.reason = String(body.reason);
  await row.save();

  if (row.status === "approved" || row.status === "rejected") {
    await syncLeaveToAttendance({
      employeeId: row.employeeId,
      employeeName: row.employeeName || undefined,
      leaveType: row.leaveType || undefined,
      from: row.from,
      to: row.to,
      status: row.status,
      isHrDemo: Boolean(row.isHrDemo),
    });
  }

  return NextResponse.json({ data: row });
}

export async function DELETE(req: NextRequest) {
  const { session, error } = await requireWrite();
  if (error || !session) return error!;
  if (session.role !== "admin" && session.role !== "manager") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  await connectDB();
  const id = new URL(req.url).searchParams.get("id") || "";
  if (!id) return NextResponse.json({ error: "missing_id" }, { status: 400 });
  const row = await EmployeeLeave.findById(id);
  if (!row) return NextResponse.json({ error: "not_found" }, { status: 404 });
  await syncLeaveToAttendance({
    employeeId: row.employeeId,
    from: row.from,
    to: row.to,
    status: "rejected",
  });
  await row.deleteOne();
  return NextResponse.json({ ok: true });
}
