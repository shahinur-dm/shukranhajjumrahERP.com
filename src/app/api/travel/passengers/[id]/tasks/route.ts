import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import {
  sanitizeMedicalCenterDisplayName,
  upsertMedicalCenter,
} from "@/lib/travel/medical-centers";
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

  let savedMedicalCenter = null;
  if (taskType === "medical" && body.medicalCenterName !== undefined) {
    const cleanedName = sanitizeMedicalCenterDisplayName(body.medicalCenterName);
    if (cleanedName) {
      const upserted = await upsertMedicalCenter({
        name: cleanedName,
        userId: session.id,
        userName: session.name,
      });
      if (upserted) {
        savedMedicalCenter = upserted.record;
        task.medicalCenterId = upserted.record._id;
        task.medicalCenterName = upserted.record.name;
      }
    } else {
      task.medicalCenterId = null;
      task.medicalCenterName = "";
    }
  }

  if (body.processingDate === null || body.processingDate === "") {
    task.processingDate = undefined;
  } else if (body.processingDate) {
    const parsedProc = new Date(body.processingDate);
    if (Number.isNaN(parsedProc.getTime())) {
      return NextResponse.json({ error: "invalid_processing_date" }, { status: 400 });
    }
    task.processingDate = parsedProc;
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
    meta: {
      passengerId: id,
      taskType,
      prevStatus,
      status,
      ...(savedMedicalCenter ? { medicalCenterId: savedMedicalCenter._id, medicalCenterName: savedMedicalCenter.name } : {}),
    },
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ data: task, medicalCenter: savedMedicalCenter });
}
