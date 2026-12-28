import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requirePayroll, requireSession, requireWrite } from "@/lib/rbac";
import { Attendance, Business, Contact, EmployeeLeave } from "@/models";
import { clearHrDemoData, seedHrDemoData } from "@/lib/hr-demo";
import {
  computeAttendanceTiming,
  formatDateKeyLocal,
  getHrRules,
  normalizeHrRules,
  syncLeaveToAttendance,
} from "@/lib/hr-smart";
import { findEmployee } from "@/lib/payroll-server";

export async function GET() {
  const { session, error } = await requireSession();
  if (error || !session) return error!;
  await connectDB();

  const today = formatDateKeyLocal(new Date());
  const [rules, demoCount, totalEmployees, todayAtt, pendingLeaves] = await Promise.all([
    getHrRules(),
    Contact.countDocuments({ type: "employee", isHrDemo: true, isActive: true }),
    Contact.countDocuments({ type: "employee", isActive: true }),
    Attendance.find({ dateKey: today }).select("status lateMinutes overtimeMinutes").lean(),
    EmployeeLeave.countDocuments({ status: "pending" }),
  ]);

  return NextResponse.json({
    data: {
      rules,
      hasDemoData: demoCount > 0,
      demoCount,
      totalEmployees,
      today,
      todayPresent: todayAtt.filter((a) => a.status === "present" || a.status === "half_day").length,
      todayLate: todayAtt.filter((a) => Number(a.lateMinutes || 0) > 0).length,
      todayLeave: todayAtt.filter((a) => a.status === "leave").length,
      todayAbsent: todayAtt.filter((a) => a.status === "absent").length,
      pendingLeaves,
    },
  });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireWrite();
  if (error || !session) return error!;
  await connectDB();

  const body = await req.json().catch(() => ({}));
  const action = String(body.action || "");

  if (action === "seed_demo") {
    const result = await seedHrDemoData(session.id);
    return NextResponse.json({ ok: true, result });
  }

  if (action === "clear_demo") {
    const result = await clearHrDemoData();
    return NextResponse.json({ ok: true, result });
  }

  if (action === "save_rules") {
    const payCheck = await requirePayroll();
    if (payCheck.error) return payCheck.error;
    const nextRules = normalizeHrRules(body.hrRules || body);
    await Business.updateOne(
      {},
      { $setOnInsert: { name: "Shukran Air International" }, $set: { hrRules: nextRules } },
      { upsert: true },
    );
    return NextResponse.json({ ok: true, rules: nextRules });
  }

  if (action === "bulk_mark_present") {
    const dateKey = String(body.dateKey || formatDateKeyLocal(new Date()));
    const rules = await getHrRules();
    const inTime = String(body.punchIn || rules.officeStartTime || "09:00");
    const outTime = String(body.punchOut || rules.officeEndTime || "18:00");
    const punchIn = new Date(`${dateKey}T${inTime}:00`);
    const punchOut = new Date(`${dateKey}T${outTime}:00`);

    const [employees, existing] = await Promise.all([
      Contact.find({ type: "employee", isActive: true }).select("_id name nameBn workType").lean(),
      Attendance.find({ dateKey }).select("employeeId").lean(),
    ]);
    const existingSet = new Set(existing.map((e) => String(e.employeeId)));
    const unmarked = employees.filter((e) => !existingSet.has(String(e._id)));
    const timing = computeAttendanceTiming(dateKey, punchIn, punchOut, "present", rules);

    let marked = 0;
    for (const emp of unmarked) {
      await Attendance.findOneAndUpdate(
        { employeeId: emp._id, dateKey },
        {
          $setOnInsert: {
            employeeName: emp.name || emp.nameBn,
            punchIn,
            punchOut,
            minutes: timing.minutes,
            lateMinutes: timing.lateMinutes,
            overtimeMinutes: timing.overtimeMinutes,
            status: "present",
            source: emp.workType === "field" ? "field" : "office",
            note: "Smart Roll-Call Batch Present",
          },
        },
        { upsert: true, new: true },
      );
      marked += 1;
    }
    return NextResponse.json({ ok: true, marked, dateKey });
  }

  if (action === "sync_approved_leaves") {
    const dateKey = String(body.dateKey || "");
    const filter: Record<string, unknown> = { status: "approved" };
    if (dateKey) {
      const target = new Date(`${dateKey}T12:00:00`);
      filter.from = { $lte: target };
      filter.to = { $gte: new Date(`${dateKey}T00:00:00`) };
    }
    const leaves = await EmployeeLeave.find(filter).lean();
    let syncedDays = 0;
    for (const lv of leaves) {
      syncedDays += await syncLeaveToAttendance({
        employeeId: lv.employeeId,
        employeeName: lv.employeeName || undefined,
        leaveType: lv.leaveType || undefined,
        from: new Date(lv.from),
        to: new Date(lv.to),
        status: "approved",
        isHrDemo: Boolean(lv.isHrDemo),
      });
    }
    return NextResponse.json({ ok: true, leavesSynced: leaves.length, syncedDays });
  }

  if (action === "approve_all_pending_leaves") {
    const pending = await EmployeeLeave.find({ status: "pending" });
    let approved = 0;
    for (const lv of pending) {
      lv.status = "approved";
      lv.approvedBy = session.id as never;
      lv.decidedAt = new Date();
      await lv.save();
      await syncLeaveToAttendance({
        employeeId: lv.employeeId,
        employeeName: lv.employeeName || undefined,
        leaveType: lv.leaveType || undefined,
        from: lv.from,
        to: lv.to,
        status: "approved",
        isHrDemo: Boolean(lv.isHrDemo),
      });
      approved += 1;
    }
    return NextResponse.json({ ok: true, approved });
  }

  if (action === "quick_attendance") {
    const employee = await findEmployee(String(body.employeeId || ""));
    if (!employee) return NextResponse.json({ error: "missing_employee" }, { status: 400 });
    const dateKey = String(body.dateKey || formatDateKeyLocal(new Date()));
    const status = String(body.status || "present");
    const rules = await getHrRules();
    const punchIn = status === "absent" || status === "leave" ? undefined : new Date(`${dateKey}T${rules.officeStartTime}:00`);
    const punchOut =
      status === "absent" || status === "leave"
        ? undefined
        : status === "half_day"
          ? new Date(`${dateKey}T13:30:00`)
          : new Date(`${dateKey}T${rules.officeEndTime}:00`);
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
          status,
          source: employee.workType === "field" ? "field" : "office",
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    return NextResponse.json({ ok: true, data: row });
  }

  return NextResponse.json({ error: "unknown_action" }, { status: 400 });
}
