import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { ensureTravelDefaults, recordTravelAudit } from "@/lib/travel/defaults";
import { createTravelInvoiceAtomic } from "@/lib/travel/invoice-service";
import { roundMoney } from "@/lib/travel/money";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { HajjRegistration, HajjSeason, Passenger, PassengerTask, WorkPurpose } from "@/models/travel";

export async function GET(req: NextRequest) {
  const { error } = await requireTravelPermission("travel:hajj.view");
  if (error) return error;
  await connectDB();
  await ensureTravelDefaults();

  const seasonId = req.nextUrl.searchParams.get("seasonId") || "";
  const status = req.nextUrl.searchParams.get("status") || "";

  const filter: Record<string, unknown> = {};
  if (seasonId) filter.seasonId = seasonId;
  if (status) filter.status = status;

  const rows = await HajjRegistration.find(filter)
    .populate("seasonId", "seasonCode seasonYear title packageName quota")
    .populate({ path: "passengerId", select: "fullName passportNumber paxCode mobile ageCategory agentId", populate: { path: "agentId", select: "name agentCode" } })
    .populate("invoiceId", "invoiceNo totalAmount paidAmount outstandingAmount paymentStatus")
    .sort({ createdAt: -1 })
    .lean();

  const passengerIds = [...new Set(rows.map((r) => (r.passengerId as { _id?: unknown } | null)?._id).filter(Boolean).map(String))];
  const tasks = passengerIds.length
    ? await PassengerTask.find({ passengerId: { $in: passengerIds } })
        .select("passengerId taskType status flightDate pnrNumber ticketNumber")
        .lean()
    : [];
  const taskMap = new Map<string, Array<Record<string, unknown>>>();
  for (const t of tasks) {
    const pid = String((t as { passengerId?: unknown }).passengerId || "");
    const list = taskMap.get(pid) || [];
    list.push(t as Record<string, unknown>);
    taskMap.set(pid, list);
  }

  const data = rows.map((r) => ({
    ...r,
    tasks: taskMap.get(String((r.passengerId as { _id?: unknown } | null)?._id || "")) || [],
  }));

  return NextResponse.json({ data });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:hajj.manage");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();

  const body = await req.json();
  const seasonId = String(body.seasonId || "");
  const passengerId = String(body.passengerId || "");
  if (!seasonId || !passengerId) {
    return NextResponse.json({ error: "season_and_passenger_required" }, { status: 400 });
  }

  const [season, passenger, dup] = await Promise.all([
    HajjSeason.findById(seasonId).lean() as Promise<{
      _id: unknown;
      title: string;
      seasonCode: string;
      packageName: string;
      defaultPrice: number;
      defaultInstallments: number;
    } | null>,
    Passenger.findOne({ _id: passengerId, isDeleted: false }).lean() as Promise<{
      _id: unknown;
      fullName: string;
      clientType?: "agent" | "direct" | "walk_in";
      agentId?: unknown;
    } | null>,
    HajjRegistration.findOne({ seasonId, passengerId }).lean(),
  ]);

  if (!season) return NextResponse.json({ error: "season_not_found" }, { status: 404 });
  if (!passenger) return NextResponse.json({ error: "passenger_not_found" }, { status: 404 });
  if (dup) {
    return NextResponse.json(
      { error: "duplicate_hajj_registration", message: "Passenger is already registered for this Hajj season." },
      { status: 409 },
    );
  }

  const totalPackagePrice = roundMoney(
    body.totalPackagePrice != null ? body.totalPackagePrice : season.defaultPrice,
  );
  if (totalPackagePrice <= 0) {
    return NextResponse.json({ error: "invalid_price", message: "Package price must be positive." }, { status: 400 });
  }

  // Build installment schedule
  let installments: {
    installmentNo: number;
    title: string;
    dueDate: Date;
    amountDue: number;
    amountPaid: number;
    status: "unpaid";
  }[] = [];

  if (Array.isArray(body.installments) && body.installments.length > 0) {
    installments = body.installments.map((inst: { title?: string; dueDate?: string; amountDue?: number }, idx: number) => ({
      installmentNo: idx + 1,
      title: String(inst.title || `Installment ${idx + 1}`),
      dueDate: inst.dueDate ? new Date(inst.dueDate) : new Date(),
      amountDue: roundMoney(inst.amountDue || 0),
      amountPaid: 0,
      status: "unpaid" as const,
    }));
  } else {
    const count = Math.min(12, Math.max(1, Number(body.installmentCount || season.defaultInstallments || 3)));
    const each = roundMoney(totalPackagePrice / count);
    let sum = 0;
    for (let i = 0; i < count; i++) {
      const due = new Date();
      due.setMonth(due.getMonth() + i);
      const amt = i === count - 1 ? roundMoney(totalPackagePrice - sum) : each;
      sum = roundMoney(sum + amt);
      installments.push({
        installmentNo: i + 1,
        title: `Installment ${i + 1}`,
        dueDate: due,
        amountDue: amt,
        amountPaid: 0,
        status: "unpaid",
      });
    }
  }

  const reg = await HajjRegistration.create({
    seasonId,
    passengerId,
    groupName: String(body.groupName || "").trim(),
    packageName: String(body.packageName || season.packageName).trim(),
    totalPackagePrice,
    paidAmount: 0,
    remainingAmount: totalPackagePrice,
    status: "unpaid",
    govtRef: String(body.govtRef || "").trim().slice(0, 120),
    installments,
    notes: String(body.notes || "").trim(),
    createdBy: session.id,
  });

  const hajjPurpose = await WorkPurpose.findOne({ code: "hajj" }).lean() as { _id: unknown } | null;
  if (hajjPurpose) {
    const invRes = await createTravelInvoiceAtomic({
      purposeId: String(hajjPurpose._id),
      passengerId,
      clientType: passenger.clientType || "direct",
      agentId: passenger.agentId ? String(passenger.agentId) : undefined,
      hajjRegistrationId: String(reg._id),
      serviceDetails: {
        hajjSeason: season.title,
        hajjGroup: reg.groupName,
        packageName: reg.packageName,
        installmentDetails: `${installments.length} installments`,
      },
      subtotal: totalPackagePrice,
      dueDate: installments[0]?.dueDate ? installments[0].dueDate.toISOString() : undefined,
      notes: `Auto-generated for Hajj season ${season.title}`,
      idempotencyKey: `hajj-reg-${reg._id}`,
      actorId: session.id,
      actorName: session.name,
    });
    reg.invoiceId = (invRes.invoice as { _id: unknown })._id;
    await reg.save();
  }

  await recordTravelAudit({
    module: "hajj",
    entityType: "HajjRegistration",
    entityId: String(reg._id),
    action: "register",
    summary: `Registered ${passenger.fullName} for ${season.title} (${totalPackagePrice} BDT)`,
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ data: reg }, { status: 201 });
}
