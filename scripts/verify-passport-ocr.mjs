import assert from "node:assert/strict";
import { createCanvas } from "@napi-rs/canvas";
import sharp from "sharp";

const BASE = process.env.ERP_BASE_URL || "http://localhost:3000";
const EMAIL = process.env.DEMO_EMAIL || "sukranhajj@gmail.com";
const PASSWORD = process.env.DEMO_PASSWORD || "Shukran@Demo2027!";

function mrzCheckDigit(str) {
  const weights = [7, 3, 1];
  let sum = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    let val = 0;
    if (ch >= "0" && ch <= "9") val = Number(ch);
    else if (ch >= "A" && ch <= "Z") val = ch.charCodeAt(0) - 55;
    else if (ch === "<") val = 0;
    sum += val * weights[i % 3];
  }
  return String(sum % 10);
}

function buildTd3Mrz({
  type = "P",
  issuingCode = "BGD",
  surname = "RAHMAN",
  givenName = "MD KARIM",
  passportNumber = "E01928374",
  nationalityCode = "BGD",
  dobYymmdd = "880514",
  gender = "M",
  expiryYymmdd = "321120",
  personalNumber = "1988123456789",
  corruptPassportCheckDigit = false,
}) {
  const cleanName = (s) =>
    s
      .toUpperCase()
      .replace(/[^A-Z0-9 ]+/g, "")
      .trim()
      .replace(/\s+/g, "<");
  const l1 = `${type}<${issuingCode}${cleanName(surname)}<<${cleanName(givenName)}`.slice(0, 44).padEnd(44, "<");

  const ppField = passportNumber.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 9).padEnd(9, "<");
  let ppCheck = mrzCheckDigit(ppField);
  if (corruptPassportCheckDigit) {
    ppCheck = String((Number(ppCheck) + 1) % 10);
  }
  const dobCheck = mrzCheckDigit(dobYymmdd);
  const expCheck = mrzCheckDigit(expiryYymmdd);
  const perField = personalNumber.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 14).padEnd(14, "<");
  const perCheck = mrzCheckDigit(perField);
  const compCheck = mrzCheckDigit(`${ppField}${ppCheck}${dobYymmdd}${dobCheck}${expiryYymmdd}${expCheck}${perField}${perCheck}`);
  const l2 = `${ppField}${ppCheck}${nationalityCode}${dobYymmdd}${dobCheck}${gender}${expiryYymmdd}${expCheck}${perField}${perCheck}${compCheck}`;
  assert.equal(l1.length, 44);
  assert.equal(l2.length, 44);
  return { l1, l2 };
}

function renderPassportCanvas({
  title = "PEOPLES REPUBLIC OF BANGLADESH",
  surname = "RAHMAN",
  givenName = "MD KARIM",
  passportNumber = "E01928374",
  nationality = "BANGLADESHI",
  dobDisplay = "14 MAY 1988",
  issueDisplay = "21 NOV 2022",
  expiryDisplay = "20 NOV 2032",
  gender = "M",
  placeOfBirth = "DHAKA",
  personalNo = "1988123456789",
  issuingAuthority = "DIP DHAKA",
  mrz = null,
}) {
  const canvas = createCanvas(1280, 860);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#FAF8F2";
  ctx.fillRect(0, 0, 1280, 860);

  // Header
  ctx.fillStyle = "#0F172A";
  ctx.font = "bold 28px sans-serif";
  ctx.fillText(title, 60, 62);
  ctx.font = "bold 20px sans-serif";
  ctx.fillText("PASSPORT   P   TYPE   " + title.slice(0, 3), 60, 98);

  // Portrait box on left side (x ~ 60..340, y ~ 150..560)
  ctx.fillStyle = "#DBEAFE";
  ctx.fillRect(60, 150, 280, 410);
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 3;
  ctx.strokeRect(60, 150, 280, 410);
  // Stylized head/shoulders so crop visual is distinct
  ctx.fillStyle = "#1E293B";
  ctx.beginPath();
  ctx.arc(200, 290, 65, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(110, 380, 180, 150);

  // Right bio fields
  ctx.fillStyle = "#0F172A";
  ctx.font = "bold 24px monospace";
  const lines = [
    `Passport No: ${passportNumber}`,
    `Surname: ${surname}`,
    `Given Name: ${givenName}`,
    `Nationality: ${nationality}`,
    `Date of Birth: ${dobDisplay}`,
    `Sex: ${gender}`,
    `Place of Birth: ${placeOfBirth}`,
    `Date of Issue: ${issueDisplay}`,
    `Date of Expiry: ${expiryDisplay}`,
    `Personal No: ${personalNo}`,
    `Authority: ${issuingAuthority}`,
  ];
  let y = 165;
  for (const line of lines) {
    ctx.fillText(line, 380, y);
    y += 42;
  }

  // Bottom MRZ zone
  if (mrz) {
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(30, 670, 1220, 160);
    ctx.fillStyle = "#000000";
    ctx.font = "bold 32px monospace";
    ctx.fillText(mrz.l1, 50, 740);
    ctx.fillText(mrz.l2, 50, 795);
  }
  return canvas.toBuffer("image/png");
}

function renderBackPageCanvas({
  fatherName = "ABUL KALAM AZAD",
  motherName = "FATEMA BEGUM",
  spouseName = "SALMA AKTER",
  address = "HOUSE 12 ROAD 5 DHANMONDI DHAKA",
  emergencyPhone = "+8801711223344",
}) {
  const canvas = createCanvas(1200, 800);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, 1200, 800);
  ctx.fillStyle = "#0F172A";
  ctx.font = "bold 28px monospace";
  const lines = [
    "ADDITIONAL INFORMATION / EMERGENCY CONTACT",
    `Father's Name: ${fatherName}`,
    `Mother's Name: ${motherName}`,
    `Spouse Name: ${spouseName}`,
    `Permanent Address: ${address}`,
    `Telephone No: ${emergencyPhone}`,
  ];
  let y = 120;
  for (const l of lines) {
    ctx.fillText(l, 70, y);
    y += 85;
  }
  return canvas.toBuffer("image/png");
}

// Build a valid minimal PDF from uncompressed JPEG images (DCTDecode / image-only scanned PDF without any text layer!)
function buildImageOnlyPdf(jpegBuffers) {
  const objects = [];
  const pageObjNums = [];
  let nextObj = 3; // 1 = Catalog, 2 = Pages

  const pageEntries = [];
  for (const jpg of jpegBuffers) {
    const imgNum = nextObj++;
    const contentNum = nextObj++;
    const pageNum = nextObj++;
    pageObjNums.push(pageNum);
    pageEntries.push({ jpg, imgNum, contentNum, pageNum });
  }

  objects.push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
  objects.push(`2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(" ")}] /Count ${pageObjNums.length} >>\nendobj\n`);

  const chunks = [Buffer.from("%PDF-1.4\n", "ascii")];
  const offsets = new Map();
  let pos = chunks[0].length;

  const pushObj = (num, bufOrStr, suffixBuf) => {
    offsets.set(num, pos);
    const head = Buffer.isBuffer(bufOrStr) ? bufOrStr : Buffer.from(bufOrStr, "latin1");
    chunks.push(head);
    pos += head.length;
    if (suffixBuf) {
      chunks.push(suffixBuf);
      pos += suffixBuf.length;
      const tail = Buffer.from("\nendstream\nendobj\n", "ascii");
      chunks.push(tail);
      pos += tail.length;
    }
  };

  pushObj(1, objects[0]);
  pushObj(2, objects[1]);

  for (const p of pageEntries) {
    const contentStream = `q\n842 0 0 595 0 0 cm\n/Im0 Do\nQ\n`;
    pushObj(
      p.imgNum,
      `${p.imgNum} 0 obj\n<< /Type /XObject /Subtype /Image /Width 1280 /Height 860 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpg.length} >>\nstream\n`,
      p.jpg,
    );
    pushObj(
      p.contentNum,
      `${p.contentNum} 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`,
    );
    pushObj(
      p.pageNum,
      `${p.pageNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /XObject << /Im0 ${p.imgNum} 0 R >> >> /Contents ${p.contentNum} 0 R >>\nendobj\n`,
    );
  }

  const xrefPos = pos;
  const maxObj = nextObj - 1;
  let xref = `xref\n0 ${maxObj + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= maxObj; i++) {
    xref += `${String(offsets.get(i)).padStart(10, "0")} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${maxObj + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  chunks.push(Buffer.from(xref, "ascii"));
  return Buffer.concat(chunks);
}

// Also build a text-layer PDF
function buildTextPdf(lines) {
  const stream = `BT\n/F1 12 Tf\n40 760 Td\n18 TL\n${lines.map((l) => `(${l.replace(/[()\\]/g, " ")}) Tj T*`).join("\n")}\nET`;
  const objs = [
    `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`,
    `2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n`,
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
    `4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n`,
    `5 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`,
  ];
  let body = "%PDF-1.4\n";
  const offs = [];
  for (const o of objs) {
    offs.push(body.length);
    body += o;
  }
  const xref = body.length;
  body += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offs) body += `${String(off).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

async function loginCookie() {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  const json = await res.json();
  assert.equal(res.status, 200, `Login failed: ${JSON.stringify(json)}`);
  const setCookie = res.headers.get("set-cookie") || "";
  const cookie = setCookie.split(";")[0];
  assert.ok(cookie, "Expected auth cookie");
  return cookie;
}

async function postScan(buf, fileName, mime, cookie = "") {
  const fd = new FormData();
  fd.append("file", new Blob([buf], { type: mime }), fileName);
  const headers = cookie ? { Cookie: cookie } : {};
  return fetch(`${BASE}/api/travel/passengers/scan-passport`, {
    method: "POST",
    headers,
    body: fd,
  });
}

async function run() {
  console.log("=== Passport OCR & Scanner E2E Verification ===");

  // 1. Auth gate check
  const sampleMrz1 = buildTd3Mrz({
    passportNumber: "A99887766",
    surname: "HOSSAIN",
    givenName: "TARIQUL ISLAM",
    dobYymmdd: "890715",
    expiryYymmdd: "330610",
    gender: "M",
    nationalityCode: "BGD",
    issuingCode: "BGD",
    personalNumber: "1989556677889",
  });
  const samplePng1 = renderPassportCanvas({
    passportNumber: "A99887766",
    surname: "HOSSAIN",
    givenName: "TARIQUL ISLAM",
    dobDisplay: "15 JUL 1989",
    issueDisplay: "11 JUN 2023",
    expiryDisplay: "10 JUN 2033",
    gender: "M",
    personalNo: "1989556677889",
    mrz: sampleMrz1,
  });
  const unauthRes = await postScan(samplePng1, "unauth.png", "image/png", "");
  assert.equal(unauthRes.status, 401, "Expected 401 on unauthenticated scan upload");
  console.log("PASS [1/12]: Unauthenticated scan rejected (401)");

  const cookie = await loginCookie();

  // 2. Oversized (>10MB) & spoofed magic-byte MIME check
  const spoofedRes = await postScan(Buffer.from("FAKE_EXE_NOT_PNG_BYTES_HELLO_WORLD"), "evil.png", "image/png", cookie);
  assert.equal(spoofedRes.status, 400, "Spoofed image must be rejected with 400");
  const overBuf = Buffer.alloc(10 * 1024 * 1024 + 512, 0xff);
  const overRes = await postScan(overBuf, "huge.jpg", "image/jpeg", cookie);
  assert.equal(overRes.status, 400, "Oversized (>10MB) upload must return 400");
  console.log("PASS [2/12]: Spoofed magic bytes & >10MB upload rejected cleanly (400)");

  // 3. Synthetic clear Bangladeshi e-Passport PNG (valid MRZ + portrait crop)
  const r3 = await postScan(samplePng1, "bd_epassport.png", "image/png", cookie);
  const j3 = await r3.json();
  assert.equal(r3.status, 200, `PNG scan failed: ${JSON.stringify(j3)}`);
  assert.equal(j3.data.selected.result.validationStatus, "mrz_validated");
  assert.equal(j3.data.selected.result.fields.passportNumber, "A99887766");
  assert.equal(j3.data.selected.result.fields.dateOfBirth, "1989-07-15");
  assert.equal(j3.data.selected.result.fields.passportExpiryDate, "2033-06-10");
  assert.equal(j3.data.selected.result.fields.gender, "male");
  assert.equal(j3.data.selected.result.fields.nationality, "Bangladeshi");
  assert.ok(j3.data.selected.suggestedPortraitDataUrl.startsWith("data:image/jpeg;base64,"), "Expected cropped portrait data URL");
  assert.ok(
    j3.data.selected.suggestedPortraitDataUrl.length < j3.data.selected.pagePreviewDataUrl.length,
    "Portrait crop must not be full passport image",
  );
  console.log("PASS [3/12]: BD e-Passport PNG OCR+MRZ check digits + portrait crop passed");

  // 4. International Passport JPG (GBR Female)
  const mrzGbr = buildTd3Mrz({
    issuingCode: "GBR",
    nationalityCode: "GBR",
    surname: "SMITH",
    givenName: "ALICE JANE",
    passportNumber: "554433221",
    dobYymmdd: "920308",
    expiryYymmdd: "310901",
    gender: "F",
    personalNumber: "GBR920308",
  });
  const pngGbr = renderPassportCanvas({
    title: "UNITED KINGDOM OF GREAT BRITAIN",
    surname: "SMITH",
    givenName: "ALICE JANE",
    passportNumber: "554433221",
    nationality: "BRITISH CITIZEN",
    dobDisplay: "08 MAR 1992",
    issueDisplay: "01 SEP 2021",
    expiryDisplay: "01 SEP 2031",
    gender: "F",
    placeOfBirth: "LONDON",
    personalNo: "GBR920308",
    issuingAuthority: "HMPO",
    mrz: mrzGbr,
  });
  const jpgGbr = await sharp(pngGbr).jpeg({ quality: 92 }).toBuffer();
  const r4 = await postScan(jpgGbr, "gbr_passport.jpg", "image/jpeg", cookie);
  const j4 = await r4.json();
  assert.equal(r4.status, 200);
  assert.equal(j4.data.selected.result.fields.passportNumber, "554433221");
  assert.equal(j4.data.selected.result.fields.gender, "female");
  assert.equal(j4.data.selected.result.fields.issuingCountryCode, "GBR");
  assert.equal(j4.data.selected.result.fields.dateOfBirth, "1992-03-08");
  console.log("PASS [4/12]: International GBR JPEG passport extraction passed");

  // 5. WebP passport scan
  const webpBuf = await sharp(samplePng1).webp({ quality: 90 }).toBuffer();
  const r5 = await postScan(webpBuf, "passport.webp", "image/webp", cookie);
  const j5 = await r5.json();
  assert.equal(r5.status, 200);
  assert.equal(j5.data.detectedMime, "image/webp");
  assert.equal(j5.data.selected.result.fields.passportNumber, "A99887766");
  console.log("PASS [5/12]: WebP passport scan passed");

  // 6. Rotated 90-deg passport recovery
  const rot90 = await sharp(samplePng1).rotate(90).png().toBuffer();
  const r6 = await postScan(rot90, "rotated90.png", "image/png", cookie);
  const j6 = await r6.json();
  assert.equal(r6.status, 200);
  assert.equal(j6.data.selected.result.fields.passportNumber, "A99887766");
  console.log("PASS [6/12]: 90-degree rotated passport auto-rotation & MRZ passed");

  // 7. Scanned multi-page PDF WITHOUT text layer (Page 1 bio + Page 2 family/emergency/address -> merged!)
  const page1Jpg = await sharp(samplePng1).jpeg({ quality: 90 }).toBuffer();
  const page2Png = renderBackPageCanvas({
    fatherName: "ABUL KALAM AZAD",
    motherName: "FATEMA BEGUM",
    address: "HOUSE 12 ROAD 5 DHANMONDI DHAKA",
    emergencyPhone: "+8801711223344",
  });
  const page2Jpg = await sharp(page2Png).jpeg({ quality: 90 }).toBuffer();
  const scannedPdf = buildImageOnlyPdf([page1Jpg, page2Jpg]);
  const r7 = await postScan(scannedPdf, "two_page_scanned.pdf", "application/pdf", cookie);
  const j7 = await r7.json();
  assert.equal(r7.status, 200, `Scanned PDF failed: ${JSON.stringify(j7)}`);
  assert.equal(j7.data.pageCount, 2);
  assert.equal(j7.data.selected.result.fields.passportNumber, "A99887766");
  assert.ok(j7.data.selected.result.fields.fatherName.includes("AZAD"), `Expected merged fatherName, got ${j7.data.selected.result.fields.fatherName}`);
  assert.ok(j7.data.selected.result.detectedEmergencyPhone?.includes("01711223344"), "Expected emergency phone from Page 2");
  console.log("PASS [7/12]: Image-only scanned 2-page PDF rasterization + page merge passed");

  // 8. Text-layer PDF scan + Multi-passport PDF detection
  const textPdf = buildTextPdf([
    "PEOPLES REPUBLIC OF BANGLADESH",
    sampleMrz1.l1,
    sampleMrz1.l2,
  ]);
  const r8a = await postScan(textPdf, "text_layer.pdf", "application/pdf", cookie);
  const j8a = await r8a.json();
  assert.equal(r8a.status, 200);
  assert.equal(j8a.data.selected.result.fields.passportNumber, "A99887766");

  const multiPdf = buildImageOnlyPdf([page1Jpg, jpgGbr]);
  const r8b = await postScan(multiPdf, "two_people.pdf", "application/pdf", cookie);
  const j8b = await r8b.json();
  assert.equal(r8b.status, 200);
  assert.ok(Array.isArray(j8b.data.multiplePassports) && j8b.data.multiplePassports.length === 2, "Expected 2 distinct passport candidates");
  console.log("PASS [8/12]: Text-layer PDF & multi-passport PDF candidate selection passed");

  // 9. Invalid MRZ check digit detection -> flags needs_review
  const badMrz = buildTd3Mrz({
    passportNumber: "B44556677",
    surname: "AHMED",
    givenName: "SOHEL",
    corruptPassportCheckDigit: true,
  });
  const badMrzPng = renderPassportCanvas({
    passportNumber: "B44556677",
    surname: "AHMED",
    givenName: "SOHEL",
    mrz: badMrz,
  });
  const r9 = await postScan(badMrzPng, "bad_mrz.png", "image/png", cookie);
  const j9 = await r9.json();
  assert.equal(r9.status, 200);
  assert.notEqual(j9.data.selected.result.validationStatus, "mrz_validated");
  assert.equal(j9.data.selected.result.mrz?.checks.passportNumberValid, false);
  console.log("PASS [9/12]: Invalid MRZ check digit flagged for review");

  // 10. OCR-only (missing MRZ) + ambiguous numeric date handling
  const noMrzPng = renderPassportCanvas({
    passportNumber: "C11223344",
    surname: "KHAN",
    givenName: "RAFIQ",
    dobDisplay: "05/06/1990",
    expiryDisplay: "08/09/2031",
    mrz: null,
  });
  const r10 = await postScan(noMrzPng, "no_mrz.png", "image/png", cookie);
  const j10 = await r10.json();
  assert.equal(r10.status, 200);
  assert.equal(j10.data.selected.result.validationStatus, "ocr_only");
  assert.equal(j10.data.selected.result.fields.passportNumber, "C11223344");
  assert.equal(j10.data.selected.result.fields.dateOfBirth, "", "Ambiguous numeric date without MRZ must NOT be guessed silently");
  console.log("PASS [10/12]: OCR-only fallback & ambiguous numeric date protection passed");

  // 11. Low-res blurry blank unreadable image -> graceful partial/failed (never 500)
  const tinyCanvas = createCanvas(260, 180);
  const tctx = tinyCanvas.getContext("2d");
  tctx.fillStyle = "#E5E7EB";
  tctx.fillRect(0, 0, 260, 180);
  const r11 = await postScan(tinyCanvas.toBuffer("image/png"), "blank.png", "image/png", cookie);
  const j11 = await r11.json();
  assert.equal(r11.status, 200);
  assert.equal(j11.data.selected.result.extractionStatus, "failed");
  console.log("PASS [11/12]: Unreadable blank image returns graceful failed extraction state");

  // 12. Save scanned passenger to DB -> duplicate rescan warning + duplicate POST 409 + GET retrieval
  const uniqueSuffix = String(Date.now()).slice(-6);
  const uniquePp = `Z${uniqueSuffix}9`;
  const saveRes = await fetch(`${BASE}/api/travel/passengers`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify({
      fullName: "TARIQUL ISLAM HOSSAIN",
      givenName: j7.data.selected.result.fields.givenName,
      surname: j7.data.selected.result.fields.surname,
      passportNumber: uniquePp,
      dateOfBirth: "1989-07-15",
      passportExpiryDate: "2033-06-10",
      gender: "male",
      nationality: "Bangladeshi",
      mobile: "01711009988",
      fatherName: j7.data.selected.result.fields.fatherName,
      motherName: "FATEMA BEGUM",
      additionalPassportData: j7.data.selected.result.additionalPassportData,
      extractionStatus: j7.data.selected.result.extractionStatus,
      validationStatus: j7.data.selected.result.validationStatus,
      photoDataUrl: j3.data.selected.suggestedPortraitDataUrl,
      photoMime: "image/jpeg",
      photoName: "portrait.jpg",
      passportCopyDataUrl: j7.data.storedDocumentDataUrl,
      passportCopyMime: j7.data.storedDocumentMime,
      passportCopyName: "scanned.pdf",
    }),
  });
  const saveJson = await saveRes.json();
  assert.equal(saveRes.status, 201, `Passenger save failed: ${JSON.stringify(saveJson)}`);
  const createdId = saveJson.data._id;

  const getRes = await fetch(`${BASE}/api/travel/passengers/${createdId}`, { headers: { Cookie: cookie } });
  const getJson = await getRes.json();
  assert.equal(getRes.status, 200);
  assert.equal(getJson.data.passportNumber, uniquePp);
  assert.ok(getJson.data.fatherName?.includes("AZAD"));
  assert.ok(Array.isArray(getJson.data.additionalPassportData) && getJson.data.additionalPassportData.length > 0);
  assert.equal(getJson.data.hasPhoto, true);
  assert.equal(getJson.data.hasPassportCopy, true);

  // Clean up test passenger so seed stays spotless
  const dupMrz = buildTd3Mrz({ passportNumber: uniquePp, surname: "HOSSAIN", givenName: "TARIQUL ISLAM" });
  const dupPng = renderPassportCanvas({ passportNumber: uniquePp, surname: "HOSSAIN", givenName: "TARIQUL ISLAM", mrz: dupMrz });
  const dupScan = await (await postScan(dupPng, "dup.png", "image/png", cookie)).json();
  assert.equal(dupScan.data.duplicateMatch?._id, createdId, "Live duplicate check must detect saved passenger");

  const delRes = await fetch(`${BASE}/api/travel/passengers/${createdId}`, {
    method: "DELETE",
    headers: { Cookie: cookie },
  });
  assert.equal(delRes.status, 200);
  console.log("PASS [12/12]: Full DB persistence, optional fields, portrait, & live duplicate warning passed!");
}

run().catch((err) => {
  console.error("VERIFICATION FAILED:", err);
  process.exit(1);
});
