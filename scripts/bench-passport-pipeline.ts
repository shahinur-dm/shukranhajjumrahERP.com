import assert from "node:assert/strict";
import { createCanvas } from "@napi-rs/canvas";
import { processUploadedPassport } from "../src/lib/travel/passport-ocr/processor";

function mrzCheckDigit(str: string) {
  const weights = [7, 3, 1];
  let sum = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i]!;
    let val = 0;
    if (ch >= "0" && ch <= "9") val = Number(ch);
    else if (ch >= "A" && ch <= "Z") val = ch.charCodeAt(0) - 55;
    else if (ch === "<") val = 0;
    sum += val * weights[i % 3]!;
  }
  return String(sum % 10);
}

function buildMrz() {
  const l1 = "P<BGDRAHMAN<<MD<KARIM<<<<<<<<<<<<<<<<<<<<<".padEnd(44, "<").slice(0, 44);
  const pp = "E01928374";
  const dob = "880514";
  const exp = "321120";
  const per = "1988123456789<";
  const ppC = mrzCheckDigit(pp);
  const dobC = mrzCheckDigit(dob);
  const expC = mrzCheckDigit(exp);
  const perC = mrzCheckDigit(per);
  const comp = mrzCheckDigit(`${pp}${ppC}${dob}${dobC}${exp}${expC}${per}${perC}`);
  const l2 = `${pp}${ppC}BGD${dob}${dobC}M${exp}${expC}${per}${perC}${comp}`;
  assert.equal(l1.length, 44);
  assert.equal(l2.length, 44);
  return { l1, l2 };
}

function draw(mrz: { l1: string; l2: string }) {
  const canvas = createCanvas(1400, 900);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#F4F1E8";
  ctx.fillRect(0, 0, 1400, 900);
  ctx.fillStyle = "#111827";
  ctx.font = "bold 30px Arial";
  ctx.fillText("PEOPLES REPUBLIC OF BANGLADESH", 360, 64);
  ctx.font = "20px Arial";
  const fields: Array<[string, string, number, number]> = [
    ["Type", "P", 360, 130],
    ["Country Code", "BGD", 700, 130],
    ["Passport No", "E01928374", 360, 210],
    ["Surname", "RAHMAN", 360, 300],
    ["Given Name", "MD KARIM", 360, 390],
    ["Nationality", "BANGLADESH", 360, 480],
    ["Date of Birth", "14 MAY 1988", 360, 570],
    ["Sex", "M", 820, 570],
    ["Place of Birth", "DHAKA", 360, 660],
    ["Date of Issue", "21 NOV 2022", 820, 660],
    ["Issuing Authority", "DIP/DHAKA", 360, 750],
    ["Date of Expiry", "20 NOV 2032", 820, 750],
  ];
  for (const [label, value, x, y] of fields) {
    ctx.fillStyle = "#64748B";
    ctx.font = "16px Arial";
    ctx.fillText(label, x, y - 28);
    ctx.fillStyle = "#111827";
    ctx.font = "bold 28px Arial";
    ctx.fillText(value, x, y);
  }
  ctx.font = "bold 22px Consolas";
  ctx.fillText(mrz.l1, 70, 830);
  ctx.fillText(mrz.l2, 70, 868);
  return canvas.toBuffer("image/png");
}

async function main() {
  const png = draw(buildMrz());
  const coldT = performance.now();
  const cold = await processUploadedPassport(png, "synthetic-bd.png", "image/png");
  const coldMs = Math.round(performance.now() - coldT);
  const warmT = performance.now();
  const warm = await processUploadedPassport(png, "synthetic-bd.png", "image/png");
  const warmMs = Math.round(performance.now() - warmT);
  const fields = warm.selected.result.fields;
  const stats = warm.selected.result.summaryStats;
  console.log(JSON.stringify({
    coldMs,
    warmMs,
    diagMs: warm.diagnostics?.totalMs,
    passes: warm.diagnostics?.ocrPasses,
    coarseMs: warm.diagnostics?.coarseOcrMs,
    mrzMs: warm.diagnostics?.mrzOcrMs,
    bioMs: warm.diagnostics?.bioOcrMs,
    status: warm.selected.result.extractionStatus,
    validation: warm.selected.result.validationStatus,
    fields,
    stats,
    conflicts: warm.selected.result.reviewMetadata,
  }, null, 2));
  assert.equal(fields.surname, "RAHMAN");
  assert.equal(fields.givenName.replace(/\s+/g, " "), "MD KARIM");
  assert.equal(fields.passportNumber, "E01928374");
  assert.equal(fields.dateOfBirth, "1988-05-14");
  assert.equal(fields.passportExpiryDate, "2032-11-20");
  assert.equal(fields.passportIssueDate, "2022-11-21");
  assert.equal(fields.issuingAuthority, "DIP/DHAKA");
  assert.equal(fields.nationality, "Bangladeshi");
  assert.equal(fields.placeOfBirth, "DHAKA");
  assert.equal(fields.gender, "male");
  assert.equal(stats.conflictCount, 0);
  assert.ok(warmMs < 8000, `warm scan ${warmMs}ms`);
  console.log("PIPELINE ASSERTIONS PASSED");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
