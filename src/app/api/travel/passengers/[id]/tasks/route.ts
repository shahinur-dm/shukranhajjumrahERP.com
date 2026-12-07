import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { PassengerTask } from "@/models/travel";

const VALID_TASKS = new Set(["medical", "ttc", "finger", "clearance", "ticket"]);
const VALID_STATUSES = new Set(["pending", "in_progress", "completed", "rejected"]);

export async function PUT(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { session, error } = await requireTravelPermission("travel:passengers.edit");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json();

  const taskType = String(body.taskType || "");
  const status = String(body.status || "");

  if (!VALID_TASKS.has(taskType) || !VALID_STATUSES.has(status)) {
    return NextResponse.json({ error: "invalid_task_or_status" }, { status: 400 });
  }

  let task = await PassengerTask.findOne({ passengerId: id, taskType });
  if (!task) {
    task = new PassengerTask({ passengerId: id, taskType, status: "pending" });
  }

  const prevStatus = task.status;
  task.status = status;
  if (body.assignedStaffName !== undefined) {
    task.assignedStaffName = String(body.assignedStaffName || "").trim();
  }
  if (body.assignedStaffId) {
    task.assignedStaffId = body.assignedStaffId;
  }
  if (body.processingDate) {
    task.processingDate = new Date(body.processingDate);
  }
  if (body.completionDate) {
    task.completionDate = new Date(body.completionDate);
  } else if (status === "completed" && !task.completionDate) {
    task.completionDate = new Date();
  }
  if (body.dueDate === null || body.dueDate === "") {
    task.dueDate = undefined;
  } else if (body.dueDate) {
    const parsedDue = new Date(body.dueDate);
    if (!Number.isNaN(parsedDue.getTime())) task.dueDate = parsedDue;
  }
  if (body.notes !== undefined) {
    task.notes = String(body.notes || "").trim();
  }

  task.history.push({
    fromStatus: prevStatus,
    toStatus: status,
    changedBy: session.id,
    changedByName: session.name,
    note: String(body.notes || "").trim(),
    changedAt: new Date(),
  });

  await task.save();

  await recordTravelAudit({
    module: "passengers",
    entityType: "PassengerTask",
    entityId: String(task._id),
    action: "status_update",
    summary: `Updated ${taskType.toUpperCase()} status (${prevStatus} → ${status})`,
    meta: { passengerId: id, taskType, prevStatus, status },
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ data: task });
}
