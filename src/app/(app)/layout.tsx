import { redirect } from "next/navigation";
import { readSession } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { Business, User } from "@/models";
import { resolveUserAccess } from "@/lib/access/server";
import { AppShell } from "@/components/AppShell";
import { PageAnimator } from "@/components/ui";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await readSession();
  if (!session) redirect("/login");

  await connectDB();
  const [business, user, access] = await Promise.all([
    Business.findOne().lean(),
    User.findById(session.id).select("avatarUrl").lean(),
    resolveUserAccess(session.id),
  ]);

  return (
    <AppShell
      userName={session.name}
      role={session.role}
      roleKey={access?.roleKey || session.roleKey || session.role}
      roleLabel={access?.roleName || ""}
      permissions={access?.grants}
      logoUrl={(business as { logoUrl?: string } | null)?.logoUrl || ""}
      avatarUrl={(user as { avatarUrl?: string } | null)?.avatarUrl || ""}
      canUploadBranding={Boolean(access?.isAdmin)}
    >
      <PageAnimator>{children}</PageAnimator>
    </AppShell>
  );
}
