/** Password policy for admin-created users and admin password resets. */
export function validateNewPassword(password: string): string | null {
  const value = String(password || "");
  if (value.length < 8) return "password_too_short";
  if (value.length > 200) return "password_too_long";
  if (!/[A-Za-z]/.test(value) || !/[0-9]/.test(value)) return "password_too_weak";
  return null;
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || "").trim());
}

export function safeUser(user: Record<string, unknown>) {
  return {
    id: String(user._id || ""),
    name: String(user.name || ""),
    email: String(user.email || ""),
    role: String(user.role || "viewer"),
    phone: String(user.phone || ""),
    isActive: user.isActive !== false,
    avatarUrl: String(user.avatarUrl || ""),
    locationIds: Array.isArray(user.locationIds) ? user.locationIds.map((v) => String(v)) : [],
    createdAt: user.createdAt ? new Date(String(user.createdAt)).toISOString() : null,
    updatedAt: user.updatedAt ? new Date(String(user.updatedAt)).toISOString() : null,
  };
}
