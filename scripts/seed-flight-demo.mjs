/**
 * Seeds demo data into the Flight List module.
 *
 *   node --env-file=.env.local scripts/seed-flight-demo.mjs          # add demo flights
 *   node --env-file=.env.local scripts/seed-flight-demo.mjs --clean  # remove them
 *
 * Requires the app to be running (ERP_BASE, default http://localhost:3000 or
 * NEXT_PUBLIC_APP_URL). Uses the standard demo admin login unless
 * ERP_EMAIL / ERP_PASSWORD are provided. Demo flights are tagged "[DEMO]" in
 * their notes so they can be removed safely; no existing passenger, invoice,
 * vendor or group record is modified.
 */
import mongoose from "mongoose";
import sharp from "sharp";

const BASE = (process.env.ERP_BASE || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
const EMAIL = process.env.ERP_EMAIL || "sukranhajj@gmail.com";
const PASSWORD = process.env.ERP_PASSWORD || "Shukran@Demo2027!";
const MONGODB_URI = process.env.MONGODB_URI;
const TAG = "[DEMO]";

if (!MONGODB_URI) {
  console.error("MONGODB_URI is required (run with: node --env-file=.env.local scripts/seed-flight-demo.mjs)");
  process.exit(1);
}

const cleanOnly = process.argv.includes("--clean");

function bizDate(offsetDays = 0, now = new Date()) {
  const base = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const d = new Date(`${base}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}
function local(dateStr, time) {
  return `${dateStr}T${time}`;
}

await mongoose.connect(MONGODB_URI, { family: 4, serverSelectionTimeoutMS: 20000 });
const db = mongoose.connection.db;

async function removeDemoFlights() {
  const demo = await db.collection("flight_segments").find({ notes: new RegExp(TAG.replace(/[[\]]/g, "\\$&")) }).toArray();
  const ids = demo.map((f) => f._id);
  if (ids.length) {
    await db.collection("flight_passengers").deleteMany({ flightId: { $in: ids } });
    await db.collection("flight_documents").deleteMany({ flightId: { $in: ids } });
    await db.collection("flight_segments").deleteMany({ _id: { $in: ids } });
  }
  console.log(`Removed ${ids.length} existing demo flight segment(s).`);
}

if (cleanOnly) {
  await removeDemoFlights();
  await mongoose.disconnect();
  process.exit(0);
}

// ---- auth + api ----
const loginRes = await fetch(`${BASE}/api/auth/login`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
});
if (!loginRes.ok) {
  console.error("Login failed:", loginRes.status, await loginRes.text());
  process.exit(1);
}
const cookies = (loginRes.headers.getSetCookie?.() || []).map((c) => c.split(";")[0]).join("; ");
const api = async (path, init = {}) => {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { cookie: cookies, "content-type": "application/json", ...(init.headers || {}) },
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
};

// ---- reference data (existing records only) ----
const [vendorsRes, umrahRes, hajjRes] = await Promise.all([
  api("/api/travel/vendors"),
  api("/api/travel/umrah/groups"),
  api("/api/travel/hajj/seasons"),
]);
const vendors = vendorsRes.json?.data || [];
const umrahGroups = umrahRes.json?.data || [];
const hajjSeasons = hajjRes.json?.data || [];
const findVendor = (re) => vendors.find((v) => re.test(`${v.name} ${v.vendorCode}`));
const airlineVendors = vendors.filter((v) => (v.category || "").toLowerCase() === "airlines");
const pickAirline = (re) =>
  airlineVendors.find((v) => re.test(v.name)) || airlineVendors[0] || vendors.find((v) => v.category === "airlines") || vendors[0];
const airline = pickAirline(/Biman/i);
const airline2 = pickAirline(/Saudia|Saudi/i) !== airline ? pickAirline(/Saudia|Saudi/i) : pickAirline(/Air Arabia/i);
const airline3 = pickAirline(/US[- ]Bangla/i) !== airline && pickAirline(/US[- ]Bangla/i) !== airline2
  ? pickAirline(/US[- ]Bangla/i)
  : pickAirline(/Air Arabia/i);
const ticketVendor = findVendor(/FlyLokal/i) || airline;
const g1 = umrahGroups[0];
const g2 = umrahGroups[1] || umrahGroups[0];
const hajj = hajjSeasons[0];

// Passengers with real outstanding invoices + a few plain passengers.
const owingAgg = await db
  .collection("travelinvoices")
  .aggregate([
    { $match: { isVoided: false, outstandingAmount: { $gt: 0 } } },
    { $group: { _id: "$passengerId", out: { $sum: "$outstandingAmount" } } },
    { $sort: { out: -1 } },
    { $limit: 10 },
  ])
  .toArray();
const owingIds = owingAgg.map((r) => String(r._id));
const plainPax = await db
  .collection("passengers")
  .find({ isDeleted: false, _id: { $nin: owingAgg.map((r) => r._id) } })
  .limit(6)
  .project({ _id: 1 })
  .toArray();
const plainIds = plainPax.map((p) => String(p._id));
const allPaxIds = [...new Set([...owingIds, ...plainIds])];
if (!allPaxIds.length) {
  console.error("No passengers found — seed passengers first.");
  process.exit(1);
}
const pax = (start, count) => allPaxIds.slice(start, start + count).filter(Boolean);

// ---- remove previous demo flights so re-runs stay deterministic ----
await removeDemoFlights();

let created = 0;
let assigned = 0;
let failed = 0;

async function createFlight(payload, label) {
  const res = await api("/api/travel/flights", { method: "POST", body: JSON.stringify(payload) });
  if (res.status !== 201) {
    failed += 1;
    console.error(`✗ ${label}: ${res.status} ${res.json?.message || res.json?.error || ""}`);
    return null;
  }
  created += 1;
  return res.json.data;
}

async function flightIdOf(reference) {
  const res = await api(`/api/travel/flights?q=${encodeURIComponent(reference)}&limit=10`);
  const found = (res.json?.data || []).find((f) => f.flightReference === reference);
  return found?._id || "";
}

async function assign(reference, passengerIds) {
  if (!passengerIds.length) return;
  const id = await flightIdOf(reference);
  if (!id) return;
  const res = await api(`/api/travel/flights/${id}/passengers`, {
    method: "POST",
    body: JSON.stringify({ passengerIds }),
  });
  if (res.status !== 200) {
    console.error(`  assign failed for ${reference}: ${res.status} ${res.json?.message || ""}`);
    return;
  }
  assigned += res.json?.data?.assigned || 0;
}

const today = bizDate(0);
const yesterday = bizDate(-1);
const tomorrow = bizDate(1);
const day = (n) => bizDate(n);

// ---- 1. Today's departures ----
const f1 = await createFlight(
  {
    status: "scheduled",
    airlineName: airline?.name || "Biman Bangladesh Airlines",
    airlineVendorId: airline?._id,
    flightNumber: "BG-4101",
    departureAirport: "DAC",
    arrivalAirport: "JED",
    departureLocal: local(today, "23:20"),
    arrivalLocal: local(tomorrow, "03:40"),
    serviceType: "umrah",
    ticketVendorId: ticketVendor?._id,
    umrahGroupId: g1?._id,
    seatCapacity: 60,
    notes: `${TAG} Umrah charter group departure`,
  },
  "BG-4101",
);
const f2 = await createFlight(
  {
    status: "departed",
    airlineName: airline2?.name || "Saudi Arabian Airlines",
    airlineVendorId: airline2?._id,
    flightNumber: "SV-8051",
    departureAirport: "DAC",
    arrivalAirport: "MED",
    departureLocal: local(today, "18:05"),
    arrivalLocal: local(today, "21:15"),
    serviceType: "hajj",
    hajjSeasonId: hajj?._id,
    ticketVendorId: ticketVendor?._id,
    seatCapacity: 55,
    notes: `${TAG} Hajj group departure`,
  },
  "SV-8051",
);
// today's outgoing flight already departed, plus one today return from JED
const f2b = await createFlight(
  {
    status: "scheduled",
    airlineName: airline2?.name || "Saudi Arabian Airlines",
    airlineVendorId: airline2?._id,
    flightNumber: "SV-8052",
    departureAirport: "JED",
    arrivalAirport: "DAC",
    departureLocal: local(today, "22:10"),
    arrivalLocal: local(tomorrow, "06:20"),
    serviceType: "umrah",
    umrahGroupId: g1?._id,
    ticketVendorId: ticketVendor?._id,
    seatCapacity: 55,
    notes: `${TAG} Positioning flight JED → DAC`,
  },
  "SV-8052",
);

// ---- 2. Arrived flights (yesterday) ----
const f3 = await createFlight(
  {
    status: "arrived",
    airlineName: airline3?.name || "US-Bangla Airlines",
    airlineVendorId: airline3?._id,
    flightNumber: "BS-301",
    departureAirport: "DAC",
    arrivalAirport: "JED",
    departureLocal: local(yesterday, "09:00"),
    arrivalLocal: local(yesterday, "13:15"),
    serviceType: "umrah",
    umrahGroupId: g2?._id,
    seatCapacity: 48,
    notes: `${TAG} Arrived yesterday`,
  },
  "BS-301",
);
const f4 = await createFlight(
  {
    status: "arrived",
    airlineName: airline?.name || "Biman Bangladesh Airlines",
    airlineVendorId: airline?._id,
    flightNumber: "BG-4102",
    departureAirport: "JED",
    arrivalAirport: "DAC",
    departureLocal: local(yesterday, "14:30"),
    arrivalLocal: local(yesterday, "22:40"),
    serviceType: "umrah",
    umrahGroupId: g2?._id,
    seatCapacity: 50,
    notes: `${TAG} Return arrival`,
  },
  "BG-4102",
);

// ---- 3. Upcoming: delayed / confirmed / scheduled ----
const f5 = await createFlight(
  {
    status: "delayed",
    airlineName: airline2?.name || "Saudi Arabian Airlines",
    airlineVendorId: airline2?._id,
    flightNumber: "SV-8061",
    departureAirport: "DAC",
    arrivalAirport: "JED",
    departureLocal: local(tomorrow, "07:45"),
    arrivalLocal: local(tomorrow, "11:55"),
    serviceType: "umrah",
    umrahGroupId: g1?._id,
    ticketVendorId: ticketVendor?._id,
    seatCapacity: 55,
    notes: `${TAG} Delayed by 1h 30m (manual update)`,
  },
  "SV-8061",
);
const f6 = await createFlight(
  {
    status: "confirmed",
    airlineName: airline?.name || "Biman Bangladesh Airlines",
    airlineVendorId: airline?._id,
    flightNumber: "BG-4105",
    departureAirport: "DAC",
    arrivalAirport: "MED",
    departureLocal: local(day(3), "10:30"),
    arrivalLocal: local(day(3), "13:45"),
    serviceType: "hajj",
    hajjSeasonId: hajj?._id,
    ticketVendorId: ticketVendor?._id,
    seatCapacity: 55,
    notes: `${TAG} Confirmed Hajj departure`,
  },
  "BG-4105",
);
const f7 = await createFlight(
  {
    status: "scheduled",
    airlineName: airline3?.name || "Air Arabia",
    airlineVendorId: airline3?._id,
    flightNumber: "G9-512",
    departureAirport: "DAC",
    arrivalAirport: "DXB",
    departureLocal: local(day(5), "06:10"),
    arrivalLocal: local(day(5), "09:30"),
    serviceType: "air_ticket",
    seatCapacity: 40,
    notes: `${TAG} Air ticket only`,
  },
  "G9-512",
);

// ---- 4. Round trip (linked journey, two segments) ----
const rt = await createFlight(
  {
    status: "confirmed",
    journeyType: "round_trip",
    airlineName: airline2?.name || "Saudi Arabian Airlines",
    airlineVendorId: airline2?._id,
    flightNumber: "SV-8070",
    departureAirport: "DAC",
    arrivalAirport: "JED",
    departureLocal: local(day(8), "08:20"),
    arrivalLocal: local(day(8), "12:35"),
    returnFlightNumber: "SV-8071",
    returnAirlineName: airline2?.name || "Saudi Arabian Airlines",
    returnDepartureAirport: "JED",
    returnArrivalAirport: "DAC",
    returnDepartureLocal: local(day(18), "21:00"),
    returnArrivalLocal: local(day(19), "05:30"),
    serviceType: "umrah",
    umrahGroupId: g1?._id,
    ticketVendorId: ticketVendor?._id,
    seatCapacity: 55,
    notes: `${TAG} Round trip Umrah group`,
  },
  "SV-8070/8071",
);

// ---- 5. Cancelled + draft (operational states) ----
const f9 = await createFlight(
  {
    status: "cancelled",
    airlineName: airline3?.name || "US-Bangla Airlines",
    airlineVendorId: airline3?._id,
    flightNumber: "BS-411",
    departureAirport: "DAC",
    arrivalAirport: "JED",
    departureLocal: local(day(6), "12:00"),
    arrivalLocal: local(day(6), "16:10"),
    serviceType: "umrah",
    seatCapacity: 48,
    notes: `${TAG} Cancelled by airline`,
  },
  "BS-411",
);
const f10 = await createFlight(
  {
    status: "draft",
    airlineName: "Turkish Airlines",
    flightNumber: "TK-713",
    departureAirport: "DAC",
    arrivalAirport: "IST",
    serviceType: "other",
    notes: `${TAG} Draft — schedule not confirmed yet`,
  },
  "TK-713 (draft)",
);

// ---- passenger assignments ----
await assign(f1?.outboundReference || "", pax(0, 4));
await assign(f2?.outboundReference || "", pax(4, 5));
await assign(f2b?.outboundReference || "", pax(0, 3));
await assign(f3?.outboundReference || "", pax(2, 3));
await assign(f5?.outboundReference || "", pax(0, 2));
await assign(f6?.outboundReference || "", pax(5, 4));
await assign(rt?.outboundReference || "", pax(0, 4));
await assign(rt?.returnReference || "", pax(0, 4));
await assign(f7?.outboundReference || "", pax(7, 2));

// ---- demo document on two flights (boarding schedule image) ----
async function attachDemoDoc(reference, title) {
  const id = await flightIdOf(reference);
  if (!id) return;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="560">
    <rect width="900" height="560" fill="#0B1120"/>
    <rect x="24" y="24" width="852" height="512" rx="18" fill="#0F172A" stroke="#1D4ED8" stroke-width="2"/>
    <text x="48" y="86" fill="#38BDF8" font-family="Arial" font-size="22" font-weight="700">SHUKRAN HAJJ UMRAH · FLIGHT OPERATIONS</text>
    <text x="48" y="136" fill="#FFFFFF" font-family="Arial" font-size="34" font-weight="800">${title}</text>
    <text x="48" y="196" fill="#CBD5E1" font-family="Arial" font-size="18">Boarding schedule · ${reference}</text>
    <text x="48" y="240" fill="#94A3B8" font-family="Arial" font-size="16">Demo attachment generated for the Flight List module.</text>
  </svg>`;
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  const res = await api(`/api/travel/flights/${id}/documents`, {
    method: "POST",
    body: JSON.stringify({
      fileName: `boarding-schedule-${reference}.png`,
      claimedMime: "image/png",
      dataUrl: `data:image/png;base64,${png.toString("base64")}`,
    }),
  });
  if (res.status !== 201) console.error(`  document failed for ${reference}: ${res.status} ${res.json?.message || ""}`);
}
await attachDemoDoc(f1?.outboundReference || "", "BG-4101 · DAC → JED");
await attachDemoDoc(rt?.outboundReference || "", "SV-8070 · DAC → JED");

// ---- summary ----
const list = await api("/api/travel/flights?limit=1");
const k = list.json?.kpis || {};
console.log(`\nSeeded demo flights: ${created} (failed: ${failed}); passenger assignments: ${assigned}.`);
console.log("KPI check:", JSON.stringify(k));
console.log("Tagged with:", TAG, "— re-run with --clean to remove them.");
await mongoose.disconnect();
