"use client";

import { Users } from "lucide-react";
import UsersPanel from "@/components/settings/UsersPanel";

export default function UsersPage() {
  return (
    <div className="gp-desk">
      <section className="relative overflow-hidden rounded-[26px] bg-gradient-to-br from-[#0B1120] via-[#0F1F3D] to-[#0B355C] px-5 py-6 text-white shadow-[0_24px_60px_-28px_rgba(8,20,45,0.65)] sm:px-7">
        <div className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full bg-[#0EA5E9]/25 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[0.68rem] font-bold uppercase tracking-[0.24em] text-[#7DD3FC]">Administration</p>
            <h1 className="mt-2 flex items-center gap-2 text-2xl font-extrabold tracking-tight text-white sm:text-[1.8rem]">
              <Users className="h-6 w-6 text-[#7DD3FC]" /> User Management
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#CBD5E1]">
              Create and manage accounts, roles and activation status. The same authoritative user database is used by
              Settings → User Management.
            </p>
          </div>
        </div>
      </section>
      <div className="mt-4">
        <UsersPanel />
      </div>
    </div>
  );
}
