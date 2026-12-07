/**
 * Targeted Ticket Processing Form Upgrade Acceptance Suite
 * Verifies all backend, DB, storage privacy, orphan prevention, optional flight date,
 * leading-zero/hyphen ticket numbers, dynamic status preservation, Pending Work sync,
 * and UI modal requirements.
 */

import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { jsPDF } from "jspdf";

const BASE = process.env.ERP_BASE_URL || "http://127.0.0.1:3198";
const TAG = `T${Date.now().toString(36).toUpperCase()}`;

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

class Client {
  constructor(base) {
    this.base = base;
    this.cookies = new Map();
  }
  cookieHeader() {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }
  capture(res) {
    for (const raw of res.headers.getSetCookie?.() || []) {
      const part = raw.split(";")[0];
      const idx = part.indexOf("=");
      if (idx > 0) this.cookies.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim());
    }
  }
  async req(p, init = {}) {
    const headers = new Headers(init.headers || {});
    const ck = this.cookieHeader();
    if (ck) headers.set("Cookie", ck);
    const res = await fetch(`${this.base}${p}`, { ...init, headers });
    this.capture(res);
    return res;
  }
  async json(p, init = {}) {
    const headers = new Headers(init.headers || {});
    if (init.body && typeof init.body === "string" && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    const res = await this.req(p, { ...init, headers });
    let body = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    return { status: res.status, body, res };
  }
  async login(email, password) {
    const r = await this.json("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    assert(r.status === 200 && r.body?.ok, `Login failed for ${email}: ${r.status}`);
  }
}

function makePdfBuffer(text = "Airline E-Ticket Itinerary") {
  const doc = new jsPDF();
  doc.setFontSize(14);
  doc.text(text, 20, 30);
  doc.text("PASSENGER TICKET RECEIPT · SHUKRAN TRAVEL", 20, 48);
  return Buffer.from(doc.output("arraybuffer"));
}

async function makeImageBuffer(ext = "png") {
  const s = sharp({
    create: { width: 240, height: 140, channels: 3, background: { r: 245, g: 250, b: 255 } },
  });
  if (ext === "jpeg") return s.jpeg({ quality: 88 }).toBuffer();
  if (ext === "webp") return s.webp({ quality: 85 }).toBuffer();
  return s.png().toBuffer();
}

async function main() {
  console.log(`=== Ticket Processing Acceptance Suite (${BASE}, tag=${TAG}) ===`);

  const admin = new Client(BASE);
  await admin.login("sukranhajj@gmail.com", "Shukran@Demo2027!");

  const viewer = new Client(BASE);
  await viewer.login("viewer@sigmaelevator.bd", "Shukran@Demo2027!");

  // Create passenger for Ticket tests
  const exp = new Date(Date.now() + 420 * 24 * 60 * 60 * 1000).toISOString();
  const paxRes = await admin.json("/api/travel/passengers", {
    method: "POST",
    body: JSON.stringify({
      fullName: `Ticket Pax ${TAG}`,
      passportNumber: `TPX${TAG}`,
      dateOfBirth: "1990-06-15",
      mobile: "01777000201",
      nationality: "Bangladeshi",
      passportExpiryDate: exp,
      clientType: "direct",
    }),
  });
  assert(paxRes.status === 201 && paxRes.body?.data?._id, "Failed to create passenger");
  const pax = paxRes.body.data;

  // 1. Auth & RBAC enforcement on ticket-document endpoint
  const unauthGet = await fetch(`${BASE}/api/travel/passengers/${pax._id}/ticket-document`);
  assert(unauthGet.status === 401, `Unauth GET ticket-document expected 401, got ${unauthGet.status}`);

  const pdfBuf = makePdfBuffer(`PNR-${TAG}`);
  const pngBuf = await makeImageBuffer("png");
  const jpgBuf = await makeImageBuffer("jpeg");
  const webpBuf = await makeImageBuffer("webp");

  const viewerFd = new FormData();
  viewerFd.append("file", new Blob([pdfBuf], { type: "application/pdf" }), "ticket.pdf");
  const viewerPost = await viewer.json(`/api/travel/passengers/${pax._id}/ticket-document`, {
    method: "POST",
    body: viewerFd,
  });
  assert(viewerPost.status === 403, `Viewer POST ticket-document expected 403, got ${viewerPost.status}`);
  console.log("PASS [1]: Auth (401) & RBAC viewer write-block (403) enforced on ticket-document");

  // 2. Seed historical Assigned Staff + Processing Date + independent Medical status
  await admin.json(`/api/travel/passengers/${pax._id}/tasks`, {
    method: "PUT",
    body: JSON.stringify({ taskType: "medical", status: "in_progress", medicalCenterName: `MedCenter ${TAG}` }),
  });
  await admin.json(`/api/travel/passengers/${pax._id}/tasks`, {
    method: "PUT",
    body: JSON.stringify({
      taskType: "ticket",
      status: "in_progress",
      assignedStaffName: "Tariq Mahmud",
      processingDate: "2026-11-11",
      notes: "Initial ticket reservation",
    }),
  });

  // 3. Reject spoofed/corrupt and >10MB ticket uploads cleanly
  const badFd = new FormData();
  badFd.append("file", new Blob([Buffer.from("<html>bad</html>")], { type: "application/pdf" }), "fake.pdf");
  const badRes = await admin.json(`/api/travel/passengers/${pax._id}/ticket-document?validateOnly=1`, {
    method: "POST",
    body: badFd,
  });
  assert(badRes.status === 400, `Expected 400 for spoofed PDF, got ${badRes.status}`);

  const bigFd = new FormData();
  bigFd.append("file", new Blob([Buffer.concat([pdfBuf, Buffer.alloc(10.2 * 1024 * 1024, 0)])], { type: "application/pdf" }), "huge.pdf");
  const bigRes = await admin.json(`/api/travel/passengers/${pax._id}/ticket-document?validateOnly=1`, {
    method: "POST",
    body: bigFd,
  });
  assert(bigRes.status === 400, `Expected 400 for >10MB PDF, got ${bigRes.status}`);

  // 4. Validate staged PDF upload (?validateOnly=1) WITHOUT mutating DB, then Save Completed WITHOUT Flight Date (optional!)
  const stageFd = new FormData();
  stageFd.append("file", new Blob([pdfBuf], { type: "application/pdf" }), "flight-ticket.pdf");
  const stageRes = await admin.json(`/api/travel/passengers/${pax._id}/ticket-document?validateOnly=1`, {
    method: "POST",
    body: stageFd,
  });
  assert(stageRes.status === 200 && stageRes.body?.ok && stageRes.body?.validated?.dataUrl, "Stage validateOnly failed");

  // Confirm DB does NOT have a ticketDocument attached yet (Cancel safety check!)
  const preCheck = await admin.json(`/api/travel/passengers/${pax._id}/ticket-document?mode=meta`);
  assert(preCheck.status === 404, "Staging must NOT create orphan/persisted TicketDocument before Save Status");

  const pwBefore = await admin.json(`/api/travel/pending-work?q=${TAG}&taskType=ticket&status=all_open`);
  assert(pwBefore.body.filteredSummary.matchedTasks === 1, "Expected 1 open ticket task before completion");

  // Save Completed WITH PNR, Ticket Number (with leading zeros & hyphen), Document, Notes, and NO Flight Date!
  const saveNoDate = await admin.json(`/api/travel/passengers/${pax._id}/tasks`, {
    method: "PUT",
    body: JSON.stringify({
      taskType: "ticket",
      status: "completed",
      pnrNumber: `  PNR7XK-${TAG}  `,
      ticketNumber: "001-2345678901",
      flightDate: null,
      notes: "Confirmed ticket without flight date",
      ticketAction: "attach",
      ticketDocument: {
        fileName: stageRes.body.validated.originalFileName,
        claimedMime: stageRes.body.validated.mimeType,
        dataUrl: stageRes.body.validated.dataUrl,
      },
    }),
  });
  assert(saveNoDate.status === 200, `Save Completed without Flight Date failed: ${saveNoDate.status}`);
  assert(saveNoDate.body.data.status === "completed", "Expected status completed");
  assert(saveNoDate.body.data.pnrNumber === `PNR7XK-${TAG}`, "PNR not trimmed/saved");
  assert(saveNoDate.body.data.ticketNumber === "001-2345678901", "Ticket Number leading zero/hyphen lost");
  assert(!saveNoDate.body.data.flightDate, "Flight Date must remain null when omitted");
  assert(saveNoDate.body.data.assignedStaffName === "Tariq Mahmud", "Historical assignedStaffName overwritten!");
  assert(new Date(saveNoDate.body.data.processingDate).toISOString().startsWith("2026-11-11"), "Historical processingDate overwritten!");
  assert(saveNoDate.body.data.ticketDocumentId, "Missing ticketDocumentId after attach");
  const firstDocId = String(saveNoDate.body.data.ticketDocumentId);

  // Pending Work synchronized (open ticket tasks drops 1 -> 0)
  const pwAfter = await admin.json(`/api/travel/pending-work?q=${TAG}&taskType=ticket&status=all_open`);
  assert(pwAfter.body.filteredSummary.matchedTasks === 0, "Pending Work did not sync after Ticket completed");
  console.log("PASS [2]: Spoof/>10MB rejected, optional Flight Date omitted works, leading-zero Ticket No & historical fields preserved, Pending Work synced");

  // 5. Verify list API never leaks raw ticket blobs, and private GET serves inline + download with no-store/nosniff
  const listRes = await admin.json(`/api/travel/passengers?q=${TAG}`);
  const row = listRes.body.data.find((x) => x._id === pax._id);
  assert(row.tasks.ticket.ticketDocumentId === firstDocId, "List missing ticketDocumentId metadata");
  assert(!JSON.stringify(row).includes("data:application/pdf"), "Passenger list leaked raw ticket dataUrl!");

  const inlineRes = await admin.req(`/api/travel/passengers/${pax._id}/ticket-document?docId=${firstDocId}&inline=1`);
  assert(
    inlineRes.status === 200 &&
      inlineRes.headers.get("content-type")?.includes("application/pdf") &&
      inlineRes.headers.get("cache-control") === "no-store" &&
      inlineRes.headers.get("x-content-type-options") === "nosniff",
    "Inline print/preview PDF headers invalid",
  );
  const inlineBytes = Buffer.from(await inlineRes.arrayBuffer());
  assert(inlineBytes.subarray(0, 4).toString("ascii") === "%PDF", "Inline binary not valid PDF");

  // 6. Update WITH explicit Flight Date, then Clear Flight Date, and test Status Toggle Data Preservation
  const withFlight = await admin.json(`/api/travel/passengers/${pax._id}/tasks`, {
    method: "PUT",
    body: JSON.stringify({
      taskType: "ticket",
      status: "completed",
      pnrNumber: `PNR7XK-${TAG}`,
      ticketNumber: "001-2345678901",
      flightDate: "2027-01-15",
      notes: "Added flight date",
    }),
  });
  assert(withFlight.status === 200 && String(withFlight.body.data.flightDate).startsWith("2027-01-15"), "Flight Date save failed");

  // Change status to pending WITHOUT sending pnrNumber/ticketNumber/flightDate -> saved details must NOT be deleted!
  const revertPending = await admin.json(`/api/travel/passengers/${pax._id}/tasks`, {
    method: "PUT",
    body: JSON.stringify({ taskType: "ticket", status: "pending", notes: "Temporarily pending" }),
  });
  assert(revertPending.status === 200 && revertPending.body.data.pnrNumber === `PNR7XK-${TAG}` && revertPending.body.data.ticketNumber === "001-2345678901", "Changing status wiped saved ticket details!");

  // Clear Flight Date explicitly while completing again
  const clearFlight = await admin.json(`/api/travel/passengers/${pax._id}/tasks`, {
    method: "PUT",
    body: JSON.stringify({
      taskType: "ticket",
      status: "completed",
      pnrNumber: `PNR7XK-${TAG}`,
      ticketNumber: "001-2345678901",
      flightDate: null,
      notes: "Cleared flight date cleanly",
    }),
  });
  assert(clearFlight.status === 200 && !clearFlight.body.data.flightDate, "Clearing Flight Date failed");
  console.log("PASS [3]: Private inline/download stream headers, Flight Date set/clear, & non-destructive status change verified");

  // 7. Replace with PNG / JPG / WEBP & Remove Ticket -> confirm old docs cleaned up (no orphans)
  for (const [ext, buf, mime] of [
    ["png", pngBuf, "image/png"],
    ["jpg", jpgBuf, "image/jpeg"],
    ["webp", webpBuf, "image/webp"],
  ]) {
    const replRes = await admin.json(`/api/travel/passengers/${pax._id}/tasks`, {
      method: "PUT",
      body: JSON.stringify({
        taskType: "ticket",
        status: "completed",
        ticketAction: "replace",
        ticketDocument: {
          fileName: `ticket.${ext}`,
          claimedMime: mime,
          dataUrl: `data:${mime};base64,${buf.toString("base64")}`,
        },
      }),
    });
    assert(replRes.status === 200 && replRes.body.data.ticketDocumentMeta?.mimeType === mime, `Replace ${ext} failed`);
  }
  const latestDocId = String((await admin.json(`/api/travel/passengers/${pax._id}`)).body.data.tasks.find((t) => t.taskType === "ticket").ticketDocumentId);
  // Old PDF doc must have been cleaned up on replacement (returns 404)
  const orphanCheck = await admin.json(`/api/travel/passengers/${pax._id}/ticket-document?docId=${firstDocId}`);
  assert(orphanCheck.status === 404, `Replaced old ticket document ${firstDocId} still exists as orphan!`);

  // Remove ticket via save action
  const remRes = await admin.json(`/api/travel/passengers/${pax._id}/tasks`, {
    method: "PUT",
    body: JSON.stringify({ taskType: "ticket", status: "completed", ticketAction: "remove" }),
  });
  assert(remRes.status === 200 && !remRes.body.data.ticketDocumentId, "Ticket remove failed");
  const afterRem = await admin.json(`/api/travel/passengers/${pax._id}/ticket-document?docId=${latestDocId}`);
  assert(afterRem.status === 404, "Removed ticket document still accessible");

  // Medical stage remains completely untouched
  const paxDet = await admin.json(`/api/travel/passengers/${pax._id}`);
  const medTask = paxDet.body.data.tasks.find((t) => t.taskType === "medical");
  assert(medTask.status === "in_progress" && medTask.medicalCenterName === `MedCenter ${TAG}`, "Medical stage altered by Ticket operations!");

  // 8. Component UI structure checks
  const modalSrc = fs.readFileSync(path.resolve("src/components/travel/TicketProcessingModal.tsx"), "utf8");
  for (const needle of [
    "PNR / PNL Number",
    "Enter PNR / PNL number...",
    "Ticket Number",
    "Enter ticket number...",
    "Flight Date (Optional)",
    "Upload Air Ticket",
    "Upload Ticket",
    "Print Ticket",
    "Replace Ticket",
    "Remove Ticket",
    "Enter additional ticket or passenger notes...",
    "Print becomes available after a valid ticket is attached.",
  ]) {
    assert(modalSrc.includes(needle), `TicketProcessingModal missing expected UI text: ${needle}`);
  }
  console.log("PASS [4]: JPG/PNG/WEBP replace, orphan cleanup, delete, independent stage integrity & UI structure verified");

  console.log("\nALL TICKET PROCESSING ACCEPTANCE CHECKS PASSED!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
