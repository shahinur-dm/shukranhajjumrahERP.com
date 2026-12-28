import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireAirTicketAccess } from "@/lib/travel/air-ticket-auth";
import {
  clearAirTicketSmartDemoData,
  seedAirTicketSmartDemoData,
} from "@/lib/travel/air-ticket-smart-demo";
import { updateAirTicket } from "@/lib/travel/air-ticket-service";
import { ACTIVE_TICKET_STATUSES } from "@/lib/travel/air-ticket-constants";
import { AirTicket } from "@/models/air-tickets";
import { PassengerTask } from "@/models/travel";

export async function GET() {
  const { error } = await requireAirTicketAccess("view");
  if (error) return error;
  await connectDB();

  const now = new Date();
  const in72h = new Date(now.getTime() + 72 * 3_600_000);
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const [demoCount, bookedCount, urgent72hCount, missingTktNoCount] = await Promise.all([
    AirTicket.countDocuments({ isDeleted: false, $or: [{ isDemoData: true }, { demoSeedTag: "air_tickets_demo" }] }),
    AirTicket.countDocuments({ isDeleted: false, status: "booked" }),
    AirTicket.countDocuments({
      isDeleted: false,
      status: { $in: ACTIVE_TICKET_STATUSES },
      flightDate: { $gte: startToday, $lte: in72h },
      customerDueAmount: { $gt: 0 },
    }),
    AirTicket.countDocuments({
      isDeleted: false,
      status: { $in: ["booked", "confirmed"] },
      $or: [{ ticketNumber: "" }, { ticketNumber: { $exists: false } }],
    }),
  ]);

  return NextResponse.json({
    data: {
      hasDemoData: demoCount > 0,
      demoCount,
      bookedCount,
      urgent72hDueCount: urgent72hCount,
      missingTktNoCount,
    },
  });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireAirTicketAccess("edit");
  if (error || !session) return error!;
  await connectDB();

  const body = await req.json().catch(() => ({}));
  const action = String(body.action || "");

  if (action === "seed_demo") {
    const result = await seedAirTicketSmartDemoData(session.id, session.name);
    return NextResponse.json({ ok: true, result });
  }

  if (action === "clear_demo") {
    const result = await clearAirTicketSmartDemoData();
    return NextResponse.json({ ok: true, result });
  }

  if (action === "quick_status") {
    const ticketId = String(body.ticketId || "");
    const status = String(body.status || "") as "confirmed" | "issued";
    if (!ticketId || (status !== "confirmed" && status !== "issued")) {
      return NextResponse.json({ error: "invalid_request", message: "Ticket ID and valid status required." }, { status: 400 });
    }
    const updated = await updateAirTicket({
      ticketId,
      status,
      ...(body.ticketNumber !== undefined ? { ticketNumber: String(body.ticketNumber).trim() } : {}),
      actorId: session.id,
      actorName: session.name,
    });

    if (updated?.passengerId) {
      await PassengerTask.findOneAndUpdate(
        { passengerId: updated.passengerId, taskType: "ticket" },
        {
          $set: {
            status: status === "issued" ? "completed" : "in_progress",
            pnrNumber: updated.pnr,
            ticketNumber: updated.ticketNumber || "",
            flightDate: updated.flightDate,
            ...(status === "issued" ? { completionDate: new Date() } : {}),
          },
        },
        { upsert: true },
      );
    }

    return NextResponse.json({ ok: true, data: updated });
  }

  if (action === "bulk_confirm_booked") {
    const booked = await AirTicket.find({ isDeleted: false, status: "booked" }).select("_id passengerId pnr flightDate").lean();
    let confirmed = 0;
    for (const row of booked) {
      await updateAirTicket({
        ticketId: String(row._id),
        status: "confirmed",
        actorId: session.id,
        actorName: session.name,
      });
      confirmed += 1;
    }
    return NextResponse.json({ ok: true, confirmed });
  }

  return NextResponse.json({ error: "unknown_action" }, { status: 400 });
}
