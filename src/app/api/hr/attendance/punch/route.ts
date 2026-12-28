import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession } from "@/lib/rbac";
import { Attendance, Contact } from "@/models";
import {
  computeAttendanceTiming,
  dhakaDateKeyNow,
  findLinkedEmployeeForUser,
  getHrRules,
} from "@/lib/hr-smart";

function isHrManager(role: string) {
  return role === "admin" || role === "manager";
}

export async function GET(req: NextRequest) {
  const { session, error } = await requireSession();
  if (error || !session) return error!;
  await connectDB();

  const dateKey = new URL(req.url).searchParams.get("date") || dhakaDateKeyNow();
  const meEmployee = await findLinkedEmployeeForUser(session);
  const canManageHr = isHrManager(session.role);

  const todayRow = meEmployee
    ? await Attendance.findOne({ employeeId: meEmployee._id, dateKey }).lean()
    : null;

  const employees = await Contact.find({ type: "employee", isActive: true })
    .select("_id name designation department cardNumber avatarUrl userId")
    .sort({ name: 1 })
    .lean();

  return NextResponse.json({
    dateKey,
    canManageHr,
    meEmployee,
    todayRow,
    employees: canManageHr ? employees : meEmployee ? [meEmployee] : [],
    unlinkedEmployees: !meEmployee ? employees.filter((e) => !e.userId) : [],
  });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireSession();
  if (error || !session) return error!;
  await connectDB();

  const body = await req.json().catch(() => ({}));
  const canManageHr = isHrManager(session.role);
  const dateKey = String(body.dateKey || dhakaDateKeyNow());
  const action = String(body.action || "");

  // HR/Admin: assign/update employee Card / RFID Badge number
  if (action === "assign_card") {
    if (!canManageHr) {
      return NextResponse.json({ error: "forbidden", message: "Only HR / Admin can assign cards." }, { status: 403 });
    }
    const employeeId = String(body.employeeId || "");
    const cardNumber = String(body.cardNumber || "").trim().toUpperCase();
    if (!employeeId) return NextResponse.json({ error: "missing_employee" }, { status: 400 });
    await Contact.updateOne(
      { _id: employeeId, type: "employee" },
      cardNumber ? { $set: { cardNumber } } : { $unset: { cardNumber: "" } },
    );
    return NextResponse.json({ ok: true, employeeId, cardNumber });
  }

  // Self-service user -> employee linking for partial-access login 1-click punch
  if (action === "link_self") {
    const targetEmpId = String(body.employeeId || "");
    if (!targetEmpId) return NextResponse.json({ error: "missing_employee" }, { status: 400 });
    const emp = await Contact.findOne({ _id: targetEmpId, type: "employee", isActive: true });
    if (!emp) return NextResponse.json({ error: "not_found" }, { status: 404 });
    if (emp.userId && String(emp.userId) !== session.id) {
      return NextResponse.json({ error: "already_linked", message: "This staff profile is already linked to another user." }, { status: 409 });
    }
    await Contact.updateMany({ userId: session.id, _id: { $ne: emp._id } }, { $unset: { userId: "" } });
    emp.userId = session.id as never;
    await emp.save();
    return NextResponse.json({ ok: true, employee: emp });
  }

  // Determine target employee:
  // - If HR/Admin provides cardNumber or employeeId -> Kiosk/Card Punch for that staff member
  // - If mode === "self" or non-HR staff -> punches their own linked employee profile (or matches by card if they entered their own card)
  const cardInput = String(body.cardNumber || "").trim();
  const explicitEmpId = String(body.employeeId || "").trim();
  const mode = String(body.mode || (cardInput ? "card" : "self"));

  let employee = null;
  if (mode === "card" && (cardInput || explicitEmpId)) {
    if (cardInput) {
      const escaped = cardInput.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      employee = await Contact.findOne({
        type: "employee",
        isActive: true,
        $or: [
          { cardNumber: new RegExp(`^${escaped}$`, "i") },
          { mobile: cardInput },
        ],
      }).lean();
    } else if (explicitEmpId) {
      employee = await Contact.findOne({ _id: explicitEmpId, type: "employee", isActive: true }).lean();
    }
    if (!employee) {
      return NextResponse.json(
        { error: "card_not_found", message: `No active employee found for Card ID "${cardInput}".` },
        { status: 404 },
      );
    }
    if (!canManageHr) {
      const own = await findLinkedEmployeeForUser(session);
      if (!own || String(own._id) !== String(employee._id)) {
        return NextResponse.json(
          { error: "forbidden", message: "You can only start/end your own attendance timing." },
          { status: 403 },
        );
      }
    }
  } else {
    if (explicitEmpId) {
      if (!canManageHr) {
        const own = await findLinkedEmployeeForUser(session);
        if (!own || String(own._id) !== explicitEmpId) {
          return NextResponse.json(
            { error: "forbidden", message: "You can only start/end your own attendance timing." },
            { status: 403 },
          );
        }
        employee = own;
      } else {
        employee = await Contact.findOne({ _id: explicitEmpId, type: "employee", isActive: true }).lean();
      }
    } else {
      employee = await findLinkedEmployeeForUser(session);
    }
    if (!employee) {
      return NextResponse.json(
        { error: "no_linked_employee", message: "Please link your staff profile once before using Start / End attendance." },
        { status: 400 },
      );
    }
  }

  const now = new Date();
  const existing = await Attendance.findOne({ employeeId: employee._id, dateKey }).lean();
  const rules = await getHrRules();

  // Decide Punch In vs Punch Out (supports explicit direction="in" | "out", or smart auto-toggle)
  const direction = String(body.direction || "");
  let nextPunchIn = existing?.punchIn ? new Date(existing.punchIn) : undefined;
  let nextPunchOut = existing?.punchOut ? new Date(existing.punchOut) : undefined;
  let punchAction: "punch_in" | "punch_out" = "punch_in";

  if (direction === "in") {
    nextPunchIn = nextPunchIn || now;
    punchAction = "punch_in";
  } else if (direction === "out") {
    nextPunchIn = nextPunchIn || now;
    nextPunchOut = now;
    punchAction = "punch_out";
  } else if (!existing || !existing.punchIn || existing.status === "absent") {
    nextPunchIn = now;
    nextPunchOut = undefined;
    punchAction = "punch_in";
  } else {
    nextPunchOut = now;
    punchAction = "punch_out";
  }

  const timing = computeAttendanceTiming(dateKey, nextPunchIn, nextPunchOut, "present", rules);
  const punchMethod = mode === "card" ? "card" : "web_click";
  const empCard = String((employee as { cardNumber?: string }).cardNumber || cardInput || "");

  const row = await Attendance.findOneAndUpdate(
    { employeeId: employee._id, dateKey },
    {
      $set: {
        employeeName: employee.name || (employee as { nameBn?: string }).nameBn,
        punchIn: nextPunchIn,
        punchOut: nextPunchOut,
        minutes: timing.minutes,
        lateMinutes: timing.lateMinutes,
        overtimeMinutes: timing.overtimeMinutes,
        isLeaveSynced: false,
        status: "present",
        source: employee.workType === "field" ? "field" : "office",
        punchMethod,
        ...(empCard ? { cardNumber: empCard } : {}),
        note:
          punchMethod === "card"
            ? `Instant Card Punch (${empCard || "ID"})`
            : "1-Click ERP Attendance",
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );

  return NextResponse.json({
    ok: true,
    action: punchAction,
    punchMethod,
    employee: {
      _id: String(employee._id),
      name: employee.name,
      designation: employee.designation || "",
      cardNumber: empCard,
      avatarUrl: employee.avatarUrl || "",
    },
    data: row,
  });
}
