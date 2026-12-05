/**
 * Shukran Hajj Umrah ERP — Safe Repeatable Demo Seeder CLI
 *
 * Usage:
 *   node scripts/seed-shukran-demo.mjs              # Seed against running local ERP (default http://localhost:3001)
 *   node scripts/seed-shukran-demo.mjs --reset      # Clean existing demo records and reseed
 *   node scripts/seed-shukran-demo.mjs --dry-run    # Print planned counts without mutating DB
 */

const BASE = process.env.ERP_BASE_URL || "http://localhost:3001";
const args = new Set(process.argv.slice(2));

async function main() {
  const loginRes = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: process.env.DEMO_ADMIN_EMAIL || "sukranhajj@gmail.com",
      password: process.env.DEMO_ADMIN_PASSWORD || "Shukran@Demo2027!",
    }),
  });
  if (!loginRes.ok) {
    throw new Error(`Admin login failed (${loginRes.status}) against ${BASE}`);
  }
  const cookies = (loginRes.headers.getSetCookie?.() || [])
    .map((c) => c.split(";")[0])
    .join("; ");

  const payload = {
    dryRun: args.has("--dry-run"),
    reset: args.has("--reset") || !args.has("--dry-run"),
    confirmIsolatedDemo: true,
  };

  const res = await fetch(`${BASE}/api/travel/demo-seed`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookies,
    },
    body: JSON.stringify(payload),
  });
  const json = await res.json();
  if (!res.ok) {
    throw new Error(`Demo seed failed (${res.status}): ${JSON.stringify(json)}`);
  }
  console.log(JSON.stringify(json, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
