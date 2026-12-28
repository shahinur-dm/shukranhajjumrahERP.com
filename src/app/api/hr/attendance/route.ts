import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, requireWrite } from "@/lib/rbac";
import { Attendance, Contact } from "@/models";
import { computeAttendanceTiming, getHrRules, getMonthlyAttendanceMap } from "@/lib/hr-smart";
import { findEmployee } from "@/lib/payroll-server";
import { todayKey } from "@/lib/service-visit";
import { isPeriodKey } from "@/lib/payroll";

export async function GET(req: NextRequest) {
  const { session, error } = await requireSession();
  if (error || !session) return error!;
  await connectDB();
  const { searchParams } = new URL(req.url);
  const employeeId = searchParams.get("employeeId") || "";
  const dateKey = searchParams.get("date") || "";
  const monthKey = searchParams.get("month") || "";

  const rules = await getHrRules();

  if (monthKey && isPeriodKey(monthKey)) {
    const employees = await Contact.find({ type: "employee", isActive: true })
      .select("name nameBn designation department mobile avatarUrl workType")
      .sort({ name: 1 })
      .lean();
    const map = await getMonthlyAttendanceMap(
      employees.map((e) => String(e._id)),
      monthKey,
    );
    const monthly = employees.map((emp) => ({
      employee: emp,
      stats: map.get(String(emp._id)) || null,
    }));
    return NextResponse.json({ monthly, rules, month: monthKey });
  }

  const filter: Record<string, unknown> = {};
  if (employeeId) filter.employeeId = employeeId;
  if (dateKey) filter.dateKey = dateKey;
  const [data, empMeta] = await Promise.all([
    Attendance.find(filter).sort({ dateKey: -1, employeeName: 1 }).limit(400).lean(),
    Contact.find({ type: "employee", isActive: true })
      .select("_id name nameBn mobile whatsapp designation department avatarUrl workType")
      .lean(),
  ]);
  const empById = new Map(empMeta.map((e) => [String(e._id), e]));
  const enriched = data.map((row) => {
    const emp = empById.get(String(row.employeeId));
    return {
      ...row,
      designation: emp?.designation || "",
      department: emp?.department || "",
      mobile: emp?.mobile || "",
      whatsapp: emp?.whatsapp || emp?.mobile || "",
      avatarUrl: emp?.avatarUrl || "",
    };
  });

  return NextResponse.json({ data: enriched, rules });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireWrite();
  if (error || !session) return error!;
  await connectDB();
  const body = await req.json();
  const employee = await findEmployee(String(body.employeeId || ""));
  if (!employee) return NextResponse.json({ error: "missing_employee" }, { status: 400 });
  const dateKey = String(body.dateKey || todayKey());
  const status = String(body.status || (body.punchIn ? "present" : "absent"));
  const punchIn = status === "absent" || status === "leave" ? undefined : body.punchIn ? new Date(body.punchIn) : undefined;
  const punchOut = status === "absent" || status === "leave" ? undefined : body.punchOut ? new Date(body.punchOut) : undefined;
  const rules = await getHrRules();
  const timing = computeAttendanceTiming(dateKey, punchIn, punchOut, status, rules);
  const row = await Attendance.findOneAndUpdate(
    { employeeId: employee._id, dateKey },
    {
      $set: {
        employeeName: employee.name || employee.nameBn,
        punchIn,
        punchOut,
        minutes: timing.minutes,
        lateMinutes: timing.lateMinutes,
        overtimeMinutes: timing.overtimeMinutes,
        isLeaveSynced: status === "leave" ? Boolean(body.isLeaveSynced) : false,
        status,
        source: body.source || (employee.workType === "field" ? "field" : "office"),
        note: body.note,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  return NextResponse.json({ data: row }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  const { session, error } = await requireWrite();
  if (error || !session) return error!;
  await connectDB();
  const id = new URL(req.url).searchParams.get("id") || "";
  if (!id) return NextResponse.json({ error: "missing_id" }, { status: 400 });
  await Attendance.findByIdAndDelete(id);
  return NextResponse.json({ ok: true });
}
