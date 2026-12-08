import { createCanvas } from "@napi-rs/canvas";
import sharp from "sharp";
import { recognizePassportRgba, warmPaddleOcr } from "../src/lib/travel/passport-ocr/paddle-engine";

function drawPassport() {
  const canvas = createCanvas(1280, 860);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#F7F4EC";
  ctx.fillRect(0, 0, 1280, 860);
  ctx.fillStyle = "#1F2937";
  ctx.font = "bold 28px Arial";
  ctx.fillText("PEOPLES REPUBLIC OF BANGLADESH", 280, 70);
  ctx.font = "22px Arial";
  const rows: Array<[string, string, number]> = [
    ["Type", "P", 140],
    ["Country Code", "BGD", 140],
    ["Passport No", "E01928374", 190],
    ["Surname", "RAHMAN", 250],
    ["Given Name", "MD KARIM", 310],
    ["Nationality", "BANGLADESHI", 370],
    ["Date of Birth", "14 MAY 1988", 430],
    ["Place of Birth", "DHAKA", 490],
    ["Sex", "M", 490],
    ["Date of Issue", "21 NOV 2022", 550],
    ["Issuing Authority", "DIP/DHAKA", 610],
    ["Date of Expiry", "20 NOV 2032", 670],
  ];
  for (const [label, value, y] of rows) {
    const x = label === "Sex" ? 760 : label === "Country Code" ? 520 : 340;
    ctx.fillStyle = "#64748B";
    ctx.font = "18px Arial";
    ctx.fillText(label, x, y - 26);
    ctx.fillStyle = "#111827";
    ctx.font = "bold 26px Arial";
    ctx.fillText(value, x, y);
  }
  ctx.font = "22px monospace";
  ctx.fillText("P<BGDRAHMAN<<MD<KARIM<<<<<<<<<<<<<<<<<<<<<", 80, 760);
  ctx.fillText("E019283748BGD8805147M3211207<<<<<<<<<<<<<<04", 80, 800);
  return canvas.toBuffer("image/png");
}

async function main() {
  const png = drawPassport();
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const t0 = performance.now();
  await warmPaddleOcr();
  const cold = Math.round(performance.now() - t0);
  const t1 = performance.now();
  const result = await recognizePassportRgba(new Uint8Array(data), info.width, info.height);
  const warm = Math.round(performance.now() - t1);
  const t2 = performance.now();
  await recognizePassportRgba(new Uint8Array(data), info.width, info.height);
  const warm2 = Math.round(performance.now() - t2);
  console.log(JSON.stringify({
    coldInitMs: cold,
    firstPassMs: warm,
    secondPassMs: warm2,
    detMs: result.detMs,
    recMs: result.recMs,
    confidence: result.confidence,
    sideways: result.sideways,
    words: result.words.length,
    text: result.text,
  }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
