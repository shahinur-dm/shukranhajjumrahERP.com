import { hashPassword, verifyPassword } from "@/lib/auth";
import { DEMO_ADMIN, DEMO_ADMIN_ALIASES } from "@/lib/seed-data";
import { User } from "@/models";

export { DEMO_ADMIN, DEMO_ADMIN_ALIASES };

const DEMO_EMAILS = DEMO_ADMIN_ALIASES.filter((value) => value.includes("@"));

export function isDemoModeAllowed() {
  return (
    process.env.NODE_ENV !== "production" ||
    process.env.SHUKRAN_DEMO_MODE === "1" ||
    process.env.MONGODB_URI === "memory" ||
    process.env.USE_MEMORY_MONGO === "1"
  );
}

export function normalizeLoginId(value: string) {
  return String(value || "").trim().toLowerCase();
}

export function isDemoAdminIdentity(email: string) {
  return DEMO_ADMIN_ALIASES.includes(normalizeLoginId(email));
}

export async function findDemoAdmin() {
  return User.findOne({ email: { $in: DEMO_EMAILS } });
}

export async function ensureDemoAdminUser(locationId?: unknown, opts?: { resetPassword?: boolean }) {
  if (!isDemoModeAllowed()) {
    throw new Error("demo_admin_disabled_in_production");
  }
  const resetPassword = opts?.resetPassword ?? true;
  let admin = await findDemoAdmin();
  if (!admin) {
    admin = await User.create({
      name: DEMO_ADMIN.name,
      email: DEMO_ADMIN.email,
      passwordHash: await hashPassword(DEMO_ADMIN.password),
      role: "admin",
      phone: DEMO_ADMIN.phone,
      locale: "bn",
      isActive: true,
      ...(locationId ? { locationIds: [locationId] } : {}),
    });
    return admin;
  }

  admin.email = DEMO_ADMIN.email;
  if (resetPassword) admin.passwordHash = await hashPassword(DEMO_ADMIN.password);
  admin.isActive = true;
  admin.name = DEMO_ADMIN.name;
  admin.role = "admin";
  if (locationId) admin.locationIds = [locationId as never];
  await admin.save();
  return admin;
}

/** In isolated demo mode only, demo credentials unlock and sync the hashed demo admin user. */
export async function resolveLoginUser(email: string, password: string) {
  const loginId = normalizeLoginId(email);
  let user = await User.findOne({ email: loginId });

  if (isDemoModeAllowed() && isDemoAdminIdentity(loginId) && password === DEMO_ADMIN.password) {
    if (!user) {
      user = await findDemoAdmin();
    }
    if (!user) {
      return ensureDemoAdminUser();
    }

    let matches = false;
    try {
      matches = Boolean(user.passwordHash) && (await verifyPassword(password, user.passwordHash));
    } catch {
      matches = false;
    }

    if (!matches || !user.isActive || user.email !== DEMO_ADMIN.email) {
      user.passwordHash = await hashPassword(DEMO_ADMIN.password);
      user.email = DEMO_ADMIN.email;
      user.isActive = true;
      if (user.role !== "admin") user.role = "admin";
      await user.save();
    }
    return user;
  }

  if (!user?.passwordHash) return null;
  try {
    return (await verifyPassword(password, user.passwordHash)) ? user : null;
  } catch {
    return null;
  }
}
