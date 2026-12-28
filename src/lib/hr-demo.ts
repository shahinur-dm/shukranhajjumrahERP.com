import { Attendance, Business, Contact, EmployeeLeave, EmployeeTask, Expense, Payslip, nextSeq } from "@/models";
import { makeDemoAvatarSvg } from "@/lib/crm-images";
import {
  computeAttendanceTiming,
  DEFAULT_HR_RULES,
  formatDateKeyLocal,
  syncLeaveToAttendance,
} from "@/lib/hr-smart";
import { computePayrollTotals, currentPeriodKey, periodBounds, periodLabelFromKey, snapshotFromEmployee } from "@/lib/payroll";
import { generateDocNo } from "@/lib/utils";

function prevPeriodKey(periodKey: string) {
  const [y, m] = periodKey.split("-").map(Number);
  if (m <= 1) return `${y - 1}-12`;
  return `${y}-${String(m - 1).padStart(2, "0")}`;
}

export async function seedHrDemoData(actorId: string) {
  const existingEmps = await Contact.find({ type: "employee", isHrDemo: true, isActive: true })
    .select("_id name cardNumber")
    .lean();
  if (existingEmps.length > 0) {
    // Backfill cardNumbers and demo tasks if this DB already had earlier HR demo staff
    for (let i = 0; i < existingEmps.length; i++) {
      const emp = existingEmps[i];
      if (!(emp as { cardNumber?: string }).cardNumber) {
        await Contact.updateOne(
          { _id: emp._id },
          { $set: { cardNumber: `EMP-${101 + i}` } },
        ).catch(() => null);
      }
    }
    const existingTasks = await EmployeeTask.countDocuments({ isHrDemo: true });
    if (existingTasks === 0) {
      const now = new Date();
      const dayRel = (delta: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + delta);
      const defs = [
        { title: "Finalize January Umrah Group Hotel & Maktab Rooming List", category: "Umrah Operations", priority: "urgent", status: "in_progress", dueDate: dayRel(1) },
        { title: "Re-issue Saudia PNR SV8K9L & Verify BMET Smart Card", category: "Ticketing", priority: "high", status: "pending", dueDate: dayRel(1) },
        { title: "Coordinate Ziyarat Bus & Mutawiff Briefing for 15-Pax Group", category: "Umrah Operations", priority: "normal", status: "completed", dueDate: dayRel(-1), completedAt: now, whatsappSentAt: dayRel(-1), whatsappSentCount: 1 },
        { title: "Reconcile Weekly Agent Ledger & Airline Consolidator Payables", category: "Accounts & BMET", priority: "high", status: "completed", dueDate: dayRel(0), completedAt: now, whatsappSentAt: dayRel(-1), whatsappSentCount: 1 },
        { title: "Submit 8 Pending Saudi E-Visa Enjaz Applications", category: "Visa & Passport", priority: "urgent", status: "pending", dueDate: dayRel(0) },
        { title: "Airport Departure Escort for SV-805 Evening Batch", category: "Airport Protocol", priority: "normal", status: "in_progress", dueDate: dayRel(0), whatsappSentAt: now, whatsappSentCount: 1 },
      ];
      await EmployeeTask.insertMany(
        defs.map((d, idx) => {
          const emp = existingEmps[idx % existingEmps.length];
          return {
            employeeId: emp._id,
            employeeName: emp.name,
            ...d,
            assignedBy: actorId,
            assignedByName: "Shukran Admin",
            isHrDemo: true,
          };
        }),
      );
    }
    return { alreadySeeded: true, employees: existingEmps.length };
  }

  await Business.updateOne(
    {},
    {
      $setOnInsert: { name: "Shukran Air International" },
      $set: { hrRules: DEFAULT_HR_RULES },
    },
    { upsert: true },
  );

  const staffSeed = [
    {
      name: "Tariqul Islam",
      cardNumber: "EMP-101",
      mobile: "01711334455",
      whatsapp: "01711334455",
      email: "tariqul.ops@shukran.example.com",
      nid: "1989269451001",
      designation: "Head of Hajj & Umrah Ops",
      department: "Operations",
      workType: "office" as const,
      speciality: "Hajj Group Logistics & Maktab",
      joinDate: new Date("2022-03-15"),
      basicSalary: 55000,
      houseRent: 16000,
      medical: 4000,
      conveyance: 3000,
      incentive: 8000,
      campaign: 5000,
      yearlyCollection: 4000,
      bankName: "Islami Bank Bangladesh PLC",
      bankAccount: "205011220048912",
      fatherName: "Md. Nurul Islam",
      motherName: "Mrs. Halima Khatun",
      bloodGroup: "O+",
      presentAddress: "Purana Paltan, Dhaka-1000",
      permanentAddress: "Sadar, Cumilla",
      emergencyName: "Farzana Islam",
      emergencyPhone: "01711000999",
      avatarUrl: makeDemoAvatarSvg("Tariqul Islam", "#0F172A", "#0EA5E9"),
    },
    {
      name: "Nusrat Jahan",
      cardNumber: "EMP-102",
      mobile: "01819223344",
      whatsapp: "01819223344",
      email: "nusrat.gds@shukran.example.com",
      nid: "1994269451002",
      designation: "Senior GDS & Ticketing Exec",
      department: "Ticketing",
      workType: "office" as const,
      speciality: "Sabre / Amadeus / Saudi Airlines",
      joinDate: new Date("2023-01-10"),
      basicSalary: 38000,
      houseRent: 11000,
      medical: 3000,
      conveyance: 2000,
      incentive: 6500,
      campaign: 2500,
      yearlyCollection: 0,
      bankName: "Dutch-Bangla Bank PLC",
      bankAccount: "1051100049218",
      fatherName: "Abdul Karim",
      motherName: "Rasheda Begum",
      bloodGroup: "A+",
      presentAddress: "Motijheel, Dhaka-1000",
      permanentAddress: "Kotwali, Chattogram",
      emergencyName: "Rafiqul Karim",
      emergencyPhone: "01819000111",
      avatarUrl: makeDemoAvatarSvg("Nusrat Jahan", "#7C3AED", "#EC4899"),
    },
    {
      name: "Hafez Maulana Abdullah",
      cardNumber: "EMP-103",
      mobile: "01755667788",
      whatsapp: "01755667788",
      email: "abdullah.guide@shukran.example.com",
      nid: "1986269451003",
      designation: "Senior Muallem & Field Lead",
      department: "Umrah Field",
      workType: "field" as const,
      speciality: "Makkah / Madinah Ziyarat Guide",
      joinDate: new Date("2021-08-01"),
      basicSalary: 34000,
      houseRent: 9000,
      medical: 3000,
      conveyance: 4500,
      incentive: 7000,
      campaign: 4000,
      yearlyCollection: 3000,
      bankName: "City Bank PLC",
      bankAccount: "2301887412001",
      fatherName: "Maulana Siddique",
      motherName: "Amena Khatun",
      bloodGroup: "B+",
      presentAddress: "Kakrail, Dhaka-1000",
      permanentAddress: "Brahmanbaria Sadar",
      emergencyName: "Yusuf Abdullah",
      emergencyPhone: "01755000222",
      avatarUrl: makeDemoAvatarSvg("Maulana Abdullah", "#059669", "#10B981"),
    },
    {
      name: "Kamrul Hasan",
      cardNumber: "EMP-104",
      mobile: "01911445566",
      whatsapp: "01911445566",
      email: "kamrul.acc@shukran.example.com",
      nid: "1992269451004",
      designation: "Accounts & BMET Finance",
      department: "Accounts",
      workType: "office" as const,
      speciality: "Reconciliation & Ledger Audit",
      joinDate: new Date("2023-06-15"),
      basicSalary: 42000,
      houseRent: 12000,
      medical: 3000,
      conveyance: 2500,
      incentive: 3000,
      campaign: 0,
      yearlyCollection: 2000,
      bankName: "Sonali Bank PLC",
      bankAccount: "4410201039821",
      fatherName: "Delwar Hossain",
      motherName: "Salma Begum",
      bloodGroup: "AB+",
      presentAddress: "Segunbagicha, Dhaka-1000",
      permanentAddress: "Noakhali Sadar",
      emergencyName: "Nazma Hasan",
      emergencyPhone: "01911000333",
      avatarUrl: makeDemoAvatarSvg("Kamrul Hasan", "#0284C7", "#38BDF8"),
    },
    {
      name: "Farhana Yasmin",
      cardNumber: "EMP-105",
      mobile: "01677889900",
      whatsapp: "01677889900",
      email: "farhana.visa@shukran.example.com",
      nid: "1996269451005",
      designation: "Visa & Passport Officer",
      department: "Operations",
      workType: "both" as const,
      speciality: "Saudi E-Visa & Enjaz Portal",
      joinDate: new Date("2024-02-01"),
      basicSalary: 30000,
      houseRent: 8500,
      medical: 2500,
      conveyance: 2000,
      incentive: 4500,
      campaign: 2000,
      yearlyCollection: 0,
      bankName: "Mercantile Bank PLC",
      bankAccount: "1109200481122",
      fatherName: "Mozammel Haque",
      motherName: "Shahnaz Parvin",
      bloodGroup: "B+",
      presentAddress: "Malibagh, Dhaka-1217",
      permanentAddress: "Bogura Sadar",
      emergencyName: "Tanvir Haque",
      emergencyPhone: "01677000444",
      avatarUrl: makeDemoAvatarSvg("Farhana Yasmin", "#D97706", "#F59E0B"),
    },
    {
      name: "Sajib Ahmed",
      cardNumber: "EMP-106",
      mobile: "01533445566",
      whatsapp: "01533445566",
      email: "sajib.airport@shukran.example.com",
      nid: "1998269451006",
      designation: "Airport Protocol Executive",
      department: "Logistics",
      workType: "field" as const,
      speciality: "HSIA Hajj Terminal Escort",
      joinDate: new Date("2024-09-01"),
      basicSalary: 24000,
      houseRent: 7000,
      medical: 2000,
      conveyance: 3500,
      incentive: 2500,
      campaign: 1500,
      yearlyCollection: 0,
      bankName: "Islami Bank Bangladesh PLC",
      bankAccount: "205033190024115",
      fatherName: "Rafiq Ahmed",
      motherName: "Kulsum Akter",
      bloodGroup: "O-",
      presentAddress: "Uttara Sector 7, Dhaka",
      permanentAddress: "Gazipur Sadar",
      emergencyName: "Jahir Ahmed",
      emergencyPhone: "01533000555",
      avatarUrl: makeDemoAvatarSvg("Sajib Ahmed", "#E11D48", "#FB7185"),
    },
  ];

  // Filter out any NIDs that already belong to real staff to guarantee zero conflict
  const existingNids = new Set(
    (await Contact.find({ nid: { $in: staffSeed.map((s) => s.nid) } }).select("nid").lean()).map((x) =>
      String(x.nid),
    ),
  );
  const toInsert = staffSeed.filter((s) => !existingNids.has(s.nid));
  const employees = await Contact.insertMany(
    toInsert.map((s) => ({
      ...s,
      type: "employee" as const,
      isActive: true,
      isHrDemo: true,
    })),
  );

  if (employees.length === 0) {
    return { alreadySeeded: true, employees: 0 };
  }

  const now = new Date();
  const todayStr = formatDateKeyLocal(now);

  // Seed 10 working days of smart attendance including today (leaving last employee unmarked today so Quick Roll-Call is immediately interactive)
  const attendanceDocs: Record<string, unknown>[] = [];
  for (let offset = 10; offset >= 0; offset--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    if (d.getDay() === 5) continue; // Friday off
    const dateKey = formatDateKeyLocal(d);
    employees.forEach((emp, idx) => {
      if (offset === 0 && idx >= employees.length - 1) return; // leave 1 staff unmarked today to demo quick roll-call
      let status: "present" | "half_day" | "absent" = "present";
      let inTime = "08:52";
      let outTime = "18:05";
      if (idx === 1 && offset % 4 === 1) {
        inTime = "09:32"; // late arrival demo
      }
      if (idx === 5 && offset % 3 === 0) {
        inTime = "08:50";
        outTime = "20:15"; // 2h 15m overtime demo
      }
      if (idx === 4 && offset === 2) {
        status = "absent";
      } else if (idx === 2 && offset === 4) {
        status = "half_day";
        outTime = "13:30";
      }

      const punchIn = status === "absent" ? undefined : new Date(`${dateKey}T${inTime}:00`);
      const punchOut = status === "absent" ? undefined : new Date(`${dateKey}T${outTime}:00`);
      const timing = computeAttendanceTiming(dateKey, punchIn, punchOut, status, DEFAULT_HR_RULES);
      attendanceDocs.push({
        employeeId: emp._id,
        employeeName: emp.name,
        dateKey,
        punchIn,
        punchOut,
        minutes: timing.minutes,
        lateMinutes: timing.lateMinutes,
        overtimeMinutes: timing.overtimeMinutes,
        status,
        source: emp.workType === "field" ? "field" : "office",
        isHrDemo: true,
      });
    });
  }
  if (attendanceDocs.length) {
    await Attendance.insertMany(attendanceDocs, { ordered: false }).catch(() => null);
  }

  // Seed Leave requests (Pending, Approved, Rejected) + auto-sync Approved to Attendance
  const dayRel = (delta: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + delta);
  const leaveSeeds = [
    employees[2] && {
      employeeId: employees[2]._id,
      employeeName: employees[2].name,
      leaveType: "casual",
      from: dayRel(2),
      to: dayRel(3),
      days: 2,
      reason: "Family ceremony in Brahmanbaria",
      status: "pending",
      isHrDemo: true,
    },
    employees[4] && {
      employeeId: employees[4]._id,
      employeeName: employees[4].name,
      leaveType: "sick",
      from: dayRel(0),
      to: dayRel(1),
      days: 2,
      reason: "Seasonal fever — doctor advised rest",
      status: "pending",
      isHrDemo: true,
    },
    employees[1] && {
      employeeId: employees[1]._id,
      employeeName: employees[1].name,
      leaveType: "annual",
      from: dayRel(-6),
      to: dayRel(-5),
      days: 2,
      reason: "Annual family break",
      status: "approved",
      decidedAt: dayRel(-7),
      isHrDemo: true,
    },
    employees[3] && {
      employeeId: employees[3]._id,
      employeeName: employees[3].name,
      leaveType: "casual",
      from: dayRel(-12),
      to: dayRel(-12),
      days: 1,
      reason: "Personal bank & passport work",
      status: "approved",
      decidedAt: dayRel(-13),
      isHrDemo: true,
    },
  ].filter(Boolean) as Record<string, unknown>[];

  if (leaveSeeds.length) {
    const insertedLeaves = await EmployeeLeave.insertMany(leaveSeeds);
    for (const lv of insertedLeaves) {
      if (lv.status === "approved") {
        await syncLeaveToAttendance({
          employeeId: lv.employeeId,
          employeeName: lv.employeeName || undefined,
          leaveType: lv.leaveType || undefined,
          from: lv.from,
          to: lv.to,
          status: lv.status,
          isHrDemo: true,
        });
      }
    }
  }

  // Seed Payslips for Previous Month (all Paid) and Current Month (first 3 Paid, rest Draft/Pending)
  const currKey = currentPeriodKey(now);
  const prevKey = prevPeriodKey(currKey);

  let createdSlips = 0;
  for (const pKey of [prevKey, currKey]) {
    const { from, to } = periodBounds(pKey);
    const label = periodLabelFromKey(pKey, "en");
    for (let i = 0; i < employees.length; i++) {
      const emp = employees[i];
      const existingSlip = await Payslip.findOne({ employeeId: emp._id, periodKey: pKey }).lean();
      if (existingSlip) continue;

      const comp = snapshotFromEmployee(emp);
      if (pKey === currKey && i === 5) comp.overtime = 1850;
      if (pKey === currKey && i === 0) comp.bonus = 5000;
      const totals = computePayrollTotals(comp);
      const seq = await nextSeq("payslip");
      const slipNo = generateDocNo("PAY", seq);
      const isPaid = pKey === prevKey || i < 3;
      const paymentMethod = i % 2 === 0 ? "bank" : "bkash";

      let expenseId: unknown = undefined;
      if (isPaid && totals.netPay > 0) {
        const exp = await Expense.create({
          category: "Salary",
          title: `Salary ${emp.name} ${label}`,
          amount: totals.netPay,
          paymentMethod,
          note: `Payslip ${slipNo} (HR Demo)`,
          expenseDate: pKey === prevKey ? to : now,
          createdBy: actorId,
        });
        expenseId = exp._id;
      }

      await Payslip.create({
        slipNo,
        employeeId: emp._id,
        employeeName: emp.name,
        periodKey: pKey,
        periodLabel: label,
        periodFrom: from,
        periodTo: to,
        ...comp,
        allowances: totals.allowances,
        deductions: totals.deductions,
        netPay: totals.netPay,
        presentDays: pKey === prevKey ? 25 : 18 + (i % 3),
        absentDays: i === 4 ? 1 : 0,
        leaveDaysCount: i === 1 || i === 3 ? 1 : 0,
        lateCount: i === 1 ? 2 : 0,
        overtimeHours: i === 5 ? 6.5 : 0,
        status: isPaid ? "paid" : "draft",
        paymentMethod,
        expenseId,
        paidAt: isPaid ? (pKey === prevKey ? to : now) : undefined,
        paidBy: isPaid ? actorId : undefined,
        note: isPaid ? "Salary disbursed cleanly" : "Pending monthly approval",
        isHrDemo: true,
        createdBy: actorId,
      });
      createdSlips += 1;
    }
  }

  // Seed Employee Tasks for HR Task Management + WhatsApp Dispatch
  const taskSeeds = [
    employees[0] && {
      employeeId: employees[0]._id,
      employeeName: employees[0].name,
      title: "Finalize January Umrah Group Hotel & Maktab Rooming List",
      description: "Confirm Makkah & Madinah hotel vouchers and send final rooming list before 5 PM.",
      category: "Umrah Operations",
      priority: "urgent",
      status: "in_progress",
      dueDate: dayRel(1),
      assignedBy: actorId,
      assignedByName: "Shukran Admin",
      isHrDemo: true,
    },
    employees[1] && {
      employeeId: employees[1]._id,
      employeeName: employees[1].name,
      title: "Re-issue Saudia PNR SV8K9L & Verify BMET Smart Card",
      description: "Send updated E-Ticket PDF to passenger and confirm terminal timing.",
      category: "Ticketing",
      priority: "high",
      status: "pending",
      dueDate: dayRel(1),
      assignedBy: actorId,
      assignedByName: "Shukran Admin",
      isHrDemo: true,
    },
    employees[2] && {
      employeeId: employees[2]._id,
      employeeName: employees[2].name,
      title: "Coordinate Ziyarat Bus & Mutawiff Briefing for 15-Pax Group",
      description: "Prepare Dua checklist, Zamzam tags, and HSIA terminal greeting desk.",
      category: "Umrah Operations",
      priority: "normal",
      status: "completed",
      dueDate: dayRel(-1),
      completedAt: now,
      whatsappSentAt: dayRel(-1),
      whatsappSentCount: 1,
      assignedBy: actorId,
      assignedByName: "Shukran Admin",
      isHrDemo: true,
    },
    employees[3] && {
      employeeId: employees[3]._id,
      employeeName: employees[3].name,
      title: "Reconcile Weekly Agent Ledger & Airline Consolidator Payables",
      description: "Match DBBL/IBBL bank receipts with Master Due List outstanding invoices.",
      category: "Accounts & BMET",
      priority: "high",
      status: "completed",
      dueDate: dayRel(0),
      completedAt: now,
      whatsappSentAt: dayRel(-1),
      whatsappSentCount: 1,
      assignedBy: actorId,
      assignedByName: "Shukran Admin",
      isHrDemo: true,
    },
    employees[4] && {
      employeeId: employees[4]._id,
      employeeName: employees[4].name,
      title: "Submit 8 Pending Saudi E-Visa Enjaz Applications",
      description: "Verify passport validity >= 6 months and attach biometric slip.",
      category: "Visa & Passport",
      priority: "urgent",
      status: "pending",
      dueDate: dayRel(0),
      assignedBy: actorId,
      assignedByName: "Shukran Admin",
      isHrDemo: true,
    },
    employees[5] && {
      employeeId: employees[5]._id,
      employeeName: employees[5].name,
      title: "Airport Departure Escort for SV-805 Evening Batch",
      description: "Arrive HSIA Gate 2 two hours prior, assist elderly pilgrims with wheelchairs.",
      category: "Airport Protocol",
      priority: "normal",
      status: "in_progress",
      dueDate: dayRel(0),
      whatsappSentAt: now,
      whatsappSentCount: 1,
      assignedBy: actorId,
      assignedByName: "Shukran Admin",
      isHrDemo: true,
    },
  ].filter(Boolean) as Record<string, unknown>[];

  if (taskSeeds.length) {
    await EmployeeTask.insertMany(taskSeeds);
  }

  return {
    alreadySeeded: false,
    employees: employees.length,
    attendance: attendanceDocs.length,
    leaves: leaveSeeds.length,
    tasks: taskSeeds.length,
    payslips: createdSlips,
    todayStr,
  };
}

export async function clearHrDemoData() {
  const demoSlips = await Payslip.find({ isHrDemo: true }).select("_id expenseId").lean();
  const expenseIds = demoSlips.map((s) => s.expenseId).filter(Boolean);

  const [empRes, attRes, lvRes, taskRes, slipRes, expRes] = await Promise.all([
    Contact.deleteMany({ type: "employee", isHrDemo: true }),
    Attendance.deleteMany({ isHrDemo: true }),
    EmployeeLeave.deleteMany({ isHrDemo: true }),
    EmployeeTask.deleteMany({ isHrDemo: true }),
    Payslip.deleteMany({ isHrDemo: true }),
    expenseIds.length ? Expense.deleteMany({ _id: { $in: expenseIds } }) : Promise.resolve({ deletedCount: 0 }),
  ]);

  return {
    employeesDeleted: empRes.deletedCount || 0,
    attendanceDeleted: attRes.deletedCount || 0,
    leavesDeleted: lvRes.deletedCount || 0,
    tasksDeleted: taskRes.deletedCount || 0,
    payslipsDeleted: slipRes.deletedCount || 0,
    expensesDeleted: expRes.deletedCount || 0,
  };
}
