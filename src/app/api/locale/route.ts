import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { type Locale } from "@/i18n/request";
import { readSession } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { User } from "@/models";

export async function POST(req: Request) {
  await req.json().catch(() => ({}));
  const locale: Locale = "en";
  const jar = await cookies();
  jar.set("NEXT_LOCALE", locale, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
  });

  const session = await readSession();
  if (session?.id) {
    try {
      await connectDB();
      await User.findByIdAndUpdate(session.id, { $set: { locale } });
    } catch {
      /* keep cookie even if user update fails */
    }
  }

  return NextResponse.json({ ok: true, locale });
}
