import Link from "next/link";
import { ShieldAlert, ArrowLeft, UserCircle } from "lucide-react";

export default async function AccessDeniedPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string }>;
}) {
  const { from } = await searchParams;
  return (
    <div className="mx-auto flex max-w-2xl flex-col items-center px-2 py-10 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-[#0B1120] to-[#12325B] text-[#7DD3FC] shadow-lg">
        <ShieldAlert className="h-8 w-8" />
      </div>
      <p className="mt-5 text-[0.68rem] font-bold uppercase tracking-[0.24em] text-[#0284C7]">Access denied</p>
      <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-[#0F172A]">You do not have access to this module</h1>
      <p className="mt-3 max-w-lg text-sm leading-relaxed text-[#475569]">
        Your role does not currently include permission for this page. If you believe this is a mistake, ask an administrator to
        review your role in <span className="font-semibold text-[#0F172A]">Settings → Power Separator</span>.
      </p>
      {from ? (
        <p className="mt-3 max-w-full truncate rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 font-mono text-[0.7rem] text-[#64748B]">
          Requested: {from}
        </p>
      ) : null}
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
        <Link href="/dashboard" className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#0B1120] to-[#12325B] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:opacity-95">
          <ArrowLeft className="h-4 w-4" /> Back to Dashboard
        </Link>
        <Link href="/profile" className="inline-flex items-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-4 py-2.5 text-sm font-semibold text-[#334155] transition hover:bg-[#F8FAFC]">
          <UserCircle className="h-4 w-4" /> My profile
        </Link>
      </div>
    </div>
  );
}
