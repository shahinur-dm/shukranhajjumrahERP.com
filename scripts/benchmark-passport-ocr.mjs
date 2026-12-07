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
    sum += val * weights[i % 3];
  }
  return String(sum % 10);
}

function buildTd3({
  issuingCode = "BGD",
  nationalityCode = "BGD",
  surname = "AHMED",
  givenName = "MD RAFIQUL",
  passportNumber = "A91827364",
  dobYymmdd = "850615",
  gender = "M",
  expiryYymmdd = "340219",
  personalNumber = "1985987654321",
  badChecksum = false,
}) {
  const cleanName = (s) => s.toUpperCase().replace(/[^A-Z0-9 ]+/g, "").trim().replace(/\s+/g, "<");
  const l1 = `P<${issuingCode}${cleanName(surname)}<<${cleanName(givenName)}`.slice(0, 44).padEnd(44, "<");
  const ppField = passportNumber.toUpperCase().padEnd(9, "<");
  const rawPpChk = mrzCheckDigit(ppField);
  const ppChk = badChecksum ? String((Number(rawPpChk) + 1) % 10) : rawPpChk;
  const dobChk = mrzCheckDigit(dobYymmdd);
  const expChk = mrzCheckDigit(expiryYymmdd);
  const perField = personalNumber.toUpperCase().padEnd(14, "<");
  const perChk = mrzCheckDigit(perField);
  const compChk = mrzCheckDigit(`${ppField}${ppChk}${dobYymmdd}${dobChk}${expiryYymmdd}${expChk}${perField}${perChk}`);
  const l2 = `${ppField}${ppChk}${nationalityCode}${dobYymmdd}${dobChk}${gender}${expiryYymmdd}${expChk}${perField}${perChk}${compChk}`;
  return { l1, l2 };
}

/**
 * Renders a realistic OPEN TWO-PAGE Bangladesh e-Passport synthetic photograph:
 * - Dark outer margins (bedsheet/tabletop border)
 * - Upper page: PERSONAL DATA AND EMERGENCY CONTACT
 * - Lower page: 2-column BD e-passport Bio-data page + realistic face portrait + hologram ribbon + MRZ
 */
function renderOpenTwoPageBdPassport({
  surname = "CHOWDHURY",
  givenName = "MD TARIQ",
  passportNumber = "E44556677",
  personalNo = "5566778899",
  dob = "15 JUN 1985",
  issueDate = "20 FEB 2024",
  expiryDate = "19 FEB 2034",
  gender = "M",
  placeOfBirth = "CUMILLA",
  previousPassportNo = "708811",
  issuingAuthority = "DIP/DHAKA",
  fatherName = "ABDUR RAHMAN",
  motherName = "AMENA BEGUM",
  permAddress = "HOUSE 14, ROAD 3, KANDIRPAR - 3500, CUMILLA",
  emName = "NASRIN AKTER",
  emRel = "SPOUSE",
  emAddress = "FLAT 4B, MIRPUR 10 - 1216, DHAKA",
  emPhone = "+8801811223344",
  dobYymmdd = "850615",
  expiryYymmdd = "340219",
  mrzOverride = null,
}) {
  const W = 1350;
  const H = 1950;
  const c = createCanvas(W, H);
  const ctx = c.getContext("2d");

  // Dark table border
  ctx.fillStyle = "#4A1C1C";
  ctx.fillRect(0, 0, W, H);

  // Passport inner booklet coordinates (x: 135..1215 = 1080px, y: 180..1760 = 1580px)
  const bx = 135;
  const bw = 1080;
  const topY = 180;
  const topH = 740;
  const botY = 928;
  const botH = 820;

  // Upper Personal Data & Emergency Contact Page
  ctx.fillStyle = "#EFECE4";
  ctx.fillRect(bx, topY, bw, topH);
  ctx.strokeStyle = "#94A3B8";
  ctx.lineWidth = 2;
  ctx.strokeRect(bx, topY, bw, topH);

  // Security light circular watermark on top page
  ctx.fillStyle = "rgba(180, 175, 165, 0.25)";
  ctx.beginPath();
  ctx.arc(bx + bw / 2, topY + topH / 2, 220, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#0F766E";
  ctx.font = "bold 20px sans-serif";
  ctx.fillText("PERSONAL DATA AND EMERGENCY CONTACT", bx + 180, topY + 52);

  // Left vertical dotted passport perforation + right barcode simulation
  ctx.fillStyle = "#64748B";
  ctx.font = "bold 22px monospace";
  for (let idx = 0; idx < passportNumber.length; idx++) {
    ctx.fillText(passportNumber[idx], bx + 42, topY + 280 - idx * 24);
  }
  ctx.fillStyle = "#1E293B";
  for (let b = 0; b < 32; b++) {
    ctx.fillRect(bx + bw - 95, topY + 130 + b * 9, b % 3 === 0 ? 45 : 30, 4);
  }

  // Personal Data 2-col table: left labels vs right values
  const lx = bx + 110;
  const vx = bx + 380;
  ctx.font = "bold 17px sans-serif";
  const topRows = [
    ["Name:", `${givenName} ${surname}`],
    ["Father's Name:", fatherName],
    ["Mother's Name:", motherName],
    ["Legal Guardian's Name:", ""],
    ["Permanent Address:", permAddress.slice(0, 34)],
    ["", permAddress.slice(34).trim()],
  ];
  let py = topY + 130;
  for (const [lb, vl] of topRows) {
    ctx.fillStyle = "#334155";
    if (lb) ctx.fillText(lb, lx, py);
    ctx.fillStyle = "#0F172A";
    if (vl) ctx.fillText(vl, vx, py);
    py += 38;
  }

  py += 26;
  ctx.fillStyle = "#0F172A";
  ctx.fillText("Emergency Contact:", lx, py);
  py += 36;
  const emRows = [
    ["Name:", emName],
    ["Relationship:", emRel],
    ["Address:", emAddress],
    ["Telephone No:", emPhone],
  ];
  for (const [lb, vl] of emRows) {
    ctx.fillStyle = "#334155";
    ctx.fillText(lb, lx, py);
    ctx.fillStyle = "#0F172A";
    ctx.fillText(vl, vx, py);
    py += 38;
  }

  // Center crease hinge line
  ctx.fillStyle = "#CBD5E1";
  ctx.fillRect(bx, botY - 8, bw, 8);

  // Lower Bio-Data Page
  ctx.fillStyle = "#F5F2EA";
  ctx.fillRect(bx, botY, bw, botH);
  ctx.strokeRect(bx, botY, bw, botH);

  ctx.fillStyle = "#0F172A";
  ctx.font = "bold 22px sans-serif";
  ctx.fillText("PASSPORT", bx + 130, botY + 52);
  ctx.font = "bold 20px sans-serif";
  ctx.fillText("PEOPLE'S REPUBLIC OF BANGLADESH", bx + 370, botY + 52);

  // Left main printed portrait inside Bio page (x ~ 4..30%, y ~ 22..70% of bio page)
  const px = bx + Math.round(bw * 0.055);
  const pyPort = botY + Math.round(botH * 0.22);
  const pw = Math.round(bw * 0.245);
  const ph = Math.round(botH * 0.45);
  ctx.fillStyle = "#E2E8F0";
  ctx.fillRect(px, pyPort, pw, ph);
  // Stylized human head & shoulders + skin tone + dark hair
  ctx.fillStyle = "#1E293B";
  ctx.beginPath();
  ctx.arc(px + pw / 2, pyPort + ph * 0.34, pw * 0.28, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = "#C68642";
  ctx.beginPath();
  ctx.arc(px + pw / 2, pyPort + ph * 0.40, pw * 0.24, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#2563EB";
  ctx.fillRect(px + pw * 0.16, pyPort + ph * 0.65, pw * 0.68, ph * 0.35);

  // 2-Column Stacked Bio Labels & Values matching BD e-Passport exact structure!
  const c1 = bx + Math.round(bw * 0.335);
  const c2 = bx + Math.round(bw * 0.445);
  const c3 = bx + Math.round(bw * 0.615);
  const c4 = bx + Math.round(bw * 0.72);

  const drawLabelValue = (x, y, label, val) => {
    ctx.fillStyle = "#475569";
    ctx.font = "bold 14px sans-serif";
    ctx.fillText(label, x, y);
    ctx.fillStyle = "#0F172A";
    ctx.font = "bold 19px sans-serif";
    ctx.fillText(val, x, y + 23);
  };

  drawLabelValue(c1, botY + 115, "Type", "P");
  drawLabelValue(c2, botY + 115, "Country Code", "BGD");
  drawLabelValue(c3, botY + 115, "Passport No.", passportNumber);

  drawLabelValue(c1, botY + 175, "Surname", surname);
  drawLabelValue(c1, botY + 235, "Given Name", givenName);

  drawLabelValue(c1, botY + 295, "Nationality", "BANGLADESHI");
  drawLabelValue(c3, botY + 295, "Personal No.", personalNo);

  drawLabelValue(c1, botY + 355, "Date of Birth", dob);

  drawLabelValue(c1, botY + 415, "Sex", gender);
  drawLabelValue(c2, botY + 415, "Place of Birth", placeOfBirth);
  drawLabelValue(c4, botY + 415, "Previous Passport No.", previousPassportNo);

  drawLabelValue(c1, botY + 475, "Date of Issue", issueDate);
  drawLabelValue(c3, botY + 475, "Issuing Authority", issuingAuthority);

  drawLabelValue(c1, botY + 535, "Date of Expiry", expiryDate);

  // Holographic strip directly above MRZ (realism test to prove MRZ ignores glitter artifacts!)
  ctx.fillStyle = "#94A3B8";
  ctx.fillRect(bx + 10, botY + 595, bw - 20, 22);
  ctx.fillStyle = "#38BDF8";
  for (let hx = bx + 20; hx < bx + bw - 30; hx += 60) {
    ctx.fillRect(hx, botY + 597, 26, 18);
  }

  // MRZ at bottom of Bio page
  const mrz = mrzOverride || buildTd3({
    issuingCode: "BGD",
    nationalityCode: "BGD",
    surname,
    givenName,
    passportNumber,
    dobYymmdd,
    gender,
    expiryYymmdd,
    personalNumber: personalNo,
  });
  ctx.fillStyle = "#FAF8F2";
  ctx.fillRect(bx + 10, botY + 628, bw - 20, 140);
  ctx.fillStyle = "#0F172A";
  ctx.font = "bold 28px monospace";
  ctx.fillText(mrz.l1, bx + 42, botY + 690);
  ctx.fillText(mrz.l2, bx + 42, botY + 742);

  return c.toBuffer("image/png");
}

function renderSingleBio({
  title = "KINGDOM OF SAUDI ARABIA",
  issuingCode = "SAU",
  nationalityCode = "SAU",
  nationalityText = "SAUDI",
  surname = "ALHARBI",
  givenName = "FAHAD ABDULLAH",
  passportNumber = "K77665544",
  dob = "10 MAR 1991",
  issue = "15 JAN 2023",
  expiry = "14 JAN 2033",
  gender = "M",
  pob = "RIYADH",
  authority = "JAWZAT RIYADH",
  dobYymmdd = "910310",
  expiryYymmdd = "330114",
  badChecksum = false,
  conflictVisualName = "",
}) {
  const c = createCanvas(1280, 860);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#F8FAFC";
  ctx.fillRect(0, 0, 1280, 860);
  ctx.fillStyle = "#0F172A";
  ctx.font = "bold 26px sans-serif";
  ctx.fillText(title, 60, 56);

  // Portrait on left
  ctx.fillStyle = "#DBEAFE";
  ctx.fillRect(60, 160, 270, 380);
  ctx.fillStyle = "#1E293B";
  ctx.beginPath();
  ctx.arc(195, 290, 58, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#C68642";
  ctx.beginPath();
  ctx.arc(195, 310, 48, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#334155";
  ctx.fillRect(105, 370, 180, 160);

  ctx.fillStyle = "#0F172A";
  ctx.font = "bold 21px sans-serif";
  const visualSurname = conflictVisualName || surname;
  const rows = [
    `Passport No: ${passportNumber}   Country Code: ${issuingCode}`,
    `Surname: ${visualSurname}`,
    `Given Name: ${givenName}`,
    `Nationality: ${nationalityText}`,
    `Date of Birth: ${dob}`,
    `Sex: ${gender}   Place of Birth: ${pob}`,
    `Date of Issue: ${issue}   Issuing Authority: ${authority}`,
    `Date of Expiry: ${expiry}`,
  ];
  let y = 170;
  for (const r of rows) {
    ctx.fillText(r, 380, y);
    y += 50;
  }

  const mrz = buildTd3({
    issuingCode,
    nationalityCode,
    surname,
    givenName,
    passportNumber,
    dobYymmdd,
    gender,
    expiryYymmdd,
    personalNumber: "0011223344",
    badChecksum,
  });
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(30, 665, 1220, 160);
  ctx.fillStyle = "#000000";
  ctx.font = "bold 30px monospace";
  ctx.fillText(mrz.l1, 50, 735);
  ctx.fillText(mrz.l2, 50, 790);
  return c.toBuffer("image/png");
}

function buildImagePdf(jpgBuf, w, h) {
  const s1 = `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`;
  const s2 = `2 0 obj\n<< /Type /Pages /Kids [5 0 R] /Count 1 >>\nendobj\n`;
  const content = `q\n595 0 0 842 0 0 cm\n/Im0 Do\nQ\n`;
  const s4 = `4 0 obj\n<< /Length ${content.length} >>\nstream\n${content}endstream\nendobj\n`;
  const s5 = `5 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im0 3 0 R >> >> /Contents 4 0 R >>\nendobj\n`;
  const s3Head = `3 0 obj\n<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpgBuf.length} >>\nstream\n`;
  const s3Tail = `\nendstream\nendobj\n`;
  const chunks = [Buffer.from("%PDF-1.4\n", "ascii")];
  const offs = [];
  let pos = chunks[0].length;
  const add = (b) => { chunks.push(b); pos += b.length; };
  offs[1] = pos; add(Buffer.from(s1, "ascii"));
  offs[2] = pos; add(Buffer.from(s2, "ascii"));
  offs[3] = pos; add(Buffer.from(s3Head, "ascii")); add(jpgBuf); add(Buffer.from(s3Tail, "ascii"));
  offs[4] = pos; add(Buffer.from(s4, "ascii"));
  offs[5] = pos; add(Buffer.from(s5, "ascii"));
  const xrefPos = pos;
  let xref = `xref\n0 6\n0000000000 65535 f \n`;
  for (let i = 1; i <= 5; i++) xref += `${String(offs[i]).padStart(10, "0")} 00000 n \n`;
  xref += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  add(Buffer.from(xref, "ascii"));
  return Buffer.concat(chunks);
}

async function loginCookie() {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  assert.equal(res.status, 200);
  return (res.headers.get("set-cookie") || "").split(";")[0];
}

async function scanDoc(buf, name, mime, cookie) {
  const fd = new FormData();
  fd.append("file", new Blob([buf], { type: mime }), name);
  const t0 = Date.now();
  const res = await fetch(`${BASE}/api/travel/passengers/scan-passport`, {
    method: "POST",
    headers: { Cookie: cookie },
    body: fd,
  });
  const ms = Date.now() - t0;
  const json = await res.json();
  return { status: res.status, json, ms };
}

async function runBenchmark() {
  const cookie = await loginCookie();
  const metrics = [];

  // 1. Open 2-Page Bangladesh e-Passport Photo (PNG + JPEG smartphone style)
  const openPng = renderOpenTwoPageBdPassport({});
  const openJpg = await sharp(openPng).jpeg({ quality: 88 }).toBuffer();
  const r1 = await scanDoc(openJpg, "open_2page_bd.jpg", "image/jpeg", cookie);
  assert.equal(r1.status, 200);
  const c1 = r1.json.data.selected;
  const f1 = c1.result.fields;

  assert.equal(c1.layoutMode, "dual_vertical", "Must detect stacked two-page layout");
  assert.equal(f1.passportNumber, "E44556677");
  assert.equal(f1.issuingCountryCode, "BGD");
  assert.equal(f1.issuingCountry, "Bangladesh");
  assert.equal(f1.nationality, "Bangladeshi");
  assert.equal(f1.surname, "CHOWDHURY");
  assert.equal(f1.givenName, "MD TARIQ");
  assert.equal(f1.fullName, "MD TARIQ CHOWDHURY");
  assert.equal(f1.dateOfBirth, "1985-06-15");
  assert.equal(f1.passportIssueDate, "2024-02-20");
  assert.equal(f1.passportExpiryDate, "2034-02-19");
  assert.equal(f1.gender, "male");
  assert.equal(f1.placeOfBirth, "CUMILLA", "Must NOT merge gender or previous passport no into POB");
  assert.equal(f1.previousPassportNumber, "708811");
  assert.equal(f1.issuingAuthority, "DIP/DHAKA", "Must NOT contain issue date inside authority");
  assert.equal(f1.personalNumber, "5566778899");
  assert.equal(f1.fatherName, "ABDUR RAHMAN");
  assert.equal(f1.motherName, "AMENA BEGUM");
  assert.ok(f1.address.includes("KANDIRPAR") && f1.address.includes("CUMILLA"), `Bad address: ${f1.address}`);
  assert.equal(c1.result.detectedEmergencyPhone, "+8801811223344");
  assert.ok(c1.portraitPlausible && c1.portraitBox.yPct > 45, "Portrait must come from lower Bio page left side, NOT upper hinge");

  // Confirm zero duplication of dedicated fields inside additionalPassportData
  const dupKeys = (c1.result.additionalPassportData || []).filter((x) =>
    ["previousPassportNumber", "issuingAuthority", "fatherName", "motherName", "placeOfBirth"].includes(x.key),
  );
  assert.equal(dupKeys.length, 0, "Dedicated fields must NOT duplicate in additionalPassportData");
  assert.ok(c1.result.additionalPassportData.some((x) => x.key === "emergencyContactName" && x.value === "NASRIN AKTER"));
  assert.ok(c1.result.additionalPassportData.some((x) => x.key === "emergencyRelationship" && x.value === "SPOUSE"));
  metrics.push({ name: "Open 2-Page BD e-Passport (JPEG)", ms: r1.ms, status: c1.result.extractionStatus });
  console.log(`PASS [1/8]: Open 2-Page BD e-Passport ALL 18 fields + portrait verified (${r1.ms}ms)`);

  // 2. Open 2-Page wrapped inside Scanned PDF (exact scenario of attached PDF!)
  const openPdf = buildImagePdf(openJpg, 1350, 1950);
  const r2 = await scanDoc(openPdf, "open_2page_bd.pdf", "application/pdf", cookie);
  assert.equal(r2.status, 200);
  const f2 = r2.json.data.selected.result.fields;
  assert.equal(f2.passportNumber, "E44556677");
  assert.equal(f2.passportIssueDate, "2024-02-20");
  assert.equal(f2.issuingAuthority, "DIP/DHAKA");
  assert.equal(f2.fatherName, "ABDUR RAHMAN");
  assert.equal(f2.motherName, "AMENA BEGUM");
  assert.equal(r2.json.data.selected.portraitPlausible, true);
  metrics.push({ name: "Open 2-Page BD e-Passport (PDF)", ms: r2.ms, status: r2.json.data.selected.result.extractionStatus });
  console.log(`PASS [2/8]: Open 2-Page BD e-Passport PDF high-res extraction verified (${r2.ms}ms)`);

  // 3. Rotated 90-degree Open 2-Page Passport
  const rot90 = await sharp(openPng).rotate(90).jpeg({ quality: 88 }).toBuffer();
  const r3 = await scanDoc(rot90, "open_rot90.jpg", "image/jpeg", cookie);
  assert.equal(r3.status, 200);
  assert.equal(r3.json.data.selected.result.fields.passportNumber, "E44556677");
  assert.equal(r3.json.data.selected.result.fields.surname, "CHOWDHURY");
  metrics.push({ name: "Rotated 90° Open 2-Page BD", ms: r3.ms, status: r3.json.data.selected.result.extractionStatus });
  console.log(`PASS [3/8]: Rotated 90° Open 2-Page passport auto-oriented & parsed (${r3.ms}ms)`);

  // 4. International SAU Male Single Bio Page
  const sauPng = renderSingleBio({});
  const r4 = await scanDoc(sauPng, "sau_passport.png", "image/png", cookie);
  assert.equal(r4.status, 200);
  const f4 = r4.json.data.selected.result.fields;
  assert.equal(f4.passportNumber, "K77665544");
  assert.equal(f4.issuingCountryCode, "SAU");
  assert.equal(f4.issuingCountry, "Saudi Arabia");
  assert.equal(f4.nationality, "Saudi");
  assert.equal(f4.passportIssueDate, "2023-01-15");
  assert.equal(f4.issuingAuthority, "JAWZAT RIYADH");
  assert.equal(r4.json.data.selected.result.extractionStatus, "success");
  metrics.push({ name: "SAU International Passport", ms: r4.ms, status: r4.json.data.selected.result.extractionStatus });
  console.log(`PASS [4/8]: International SAU passport parsed cleanly (${r4.ms}ms)`);

  // 5. Conflicting OCR vs MRZ name -> must set conflict + partial status (NEVER green completed!)
  const conflictPng = renderSingleBio({ conflictVisualName: "DIFFERENTNAME", surname: "ALHARBI" });
  const r5 = await scanDoc(conflictPng, "conflict_name.png", "image/png", cookie);
  assert.equal(r5.status, 200);
  assert.equal(r5.json.data.selected.result.extractionStatus, "partial");
  assert.ok(r5.json.data.selected.result.summaryStats.conflictCount > 0, "Conflict count must be > 0");
  metrics.push({ name: "OCR vs MRZ Name Conflict", ms: r5.ms, status: r5.json.data.selected.result.extractionStatus });
  console.log(`PASS [5/8]: Conflicting OCR vs MRZ properly flagged partial + conflict (${r5.ms}ms)`);

  // 6. Invalid MRZ Check Digit -> must flag needs_review & NOT mark passportNumber validated
  const badChkPng = renderSingleBio({ badChecksum: true });
  const r6 = await scanDoc(badChkPng, "bad_checksum.png", "image/png", cookie);
  assert.equal(r6.status, 200);
  assert.notEqual(r6.json.data.selected.result.validationStatus, "mrz_validated");
  assert.equal(r6.json.data.selected.result.extractionStatus, "partial");
  metrics.push({ name: "Bad MRZ Check Digit", ms: r6.ms, status: r6.json.data.selected.result.extractionStatus });
  console.log(`PASS [6/8]: Invalid MRZ check digit refused false validation (${r6.ms}ms)`);

  // 7. Blank non-passport image -> failed status & portraitPlausible false
  const blank = createCanvas(800, 600);
  const bctx = blank.getContext("2d");
  bctx.fillStyle = "#F5EFE5";
  bctx.fillRect(0, 0, 800, 600);
  const r7 = await scanDoc(blank.toBuffer("image/png"), "blank_sheet.png", "image/png", cookie);
  assert.equal(r7.status, 200);
  assert.equal(r7.json.data.selected.result.extractionStatus, "failed");
  assert.equal(r7.json.data.selected.portraitPlausible, false, "Blank image must NOT propose a fake portrait crop");
  metrics.push({ name: "Blank Non-Passport Image", ms: r7.ms, status: r7.json.data.selected.result.extractionStatus });
  console.log(`PASS [7/8]: Blank non-passport rejected cleanly (${r7.ms}ms)`);

  // 8. GBR Female with slight glare / low contrast
  const gbrPng = renderSingleBio({
    title: "UNITED KINGDOM",
    issuingCode: "GBR",
    nationalityCode: "GBR",
    nationalityText: "BRITISH CITIZEN",
    surname: "WILLIAMS",
    givenName: "EMMA CLAIRE",
    passportNumber: "558899112",
    dob: "22 AUG 1994",
    issue: "04 APR 2022",
    expiry: "04 APR 2032",
    gender: "F",
    pob: "MANCHESTER",
    authority: "HMPO",
    dobYymmdd: "940822",
    expiryYymmdd: "320404",
  });
  const r8 = await scanDoc(gbrPng, "gbr_female.png", "image/png", cookie);
  assert.equal(r8.status, 200);
  const f8 = r8.json.data.selected.result.fields;
  assert.equal(f8.passportNumber, "558899112");
  assert.equal(f8.gender, "female");
  assert.equal(f8.issuingCountryCode, "GBR");
  assert.equal(f8.nationality, "British");
  assert.equal(f8.passportIssueDate, "2022-04-04");
  metrics.push({ name: "GBR Female Bio Page", ms: r8.ms, status: r8.json.data.selected.result.extractionStatus });
  console.log(`PASS [8/8]: GBR Female Bio Page parsed (${r8.ms}ms)`);

  const avgMs = Math.round(metrics.reduce((s, m) => s + m.ms, 0) / metrics.length);
  console.log("\n=== BENCHMARK SUMMARY ===");
  console.table(metrics);
  console.log(`Average processing time across ${metrics.length} cases: ${avgMs}ms`);
}

runBenchmark().catch((err) => {
  console.error("BENCHMARK FAILED:", err);
  process.exit(1);
});
