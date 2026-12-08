"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useLocale } from "next-intl";
import { CreditCard, Plus, Printer, UserPlus } from "lucide-react";
import { AlertBanner, EmptyState, Field, Modal, PageHeader, TableSkeleton } from "@/components/ui";
import { PaymentAccountFields } from "@/components/travel/PaymentAccountFields";
import { fmtDate, moneyTk, newIdempotencyKey, TravelPrintLetterhead, TravelStatusBadge } from "@/components/travel/TravelUI";

type SeasonRow = {
  _id: string;
  seasonCode: string;
  seasonYear: number;
  title: string;
  packageName: string;
  defaultPrice: number;
  defaultInstallments: number;
  status: string;
  totalPassengers: number;
  totalBilling: number;
  totalCollected: number;
  totalRemaining: number;
};

type RegRow = {
  _id: string;
  seasonId?: { _id: string; title: string; seasonYear: number };
  passengerId?: { _id: string; fullName: string; passportNumber: string; paxCode: string; mobile: string };
  invoiceId?: { _id: string; invoiceNo: string };
  groupName?: string;
  packageName: string;
  totalPackagePrice: number;
  paidAmount: number;
  remainingAmount: number;
  status: string;
  installments: {
    _id: string;
    installmentNo: number;
    title: string;
    dueDate: string;
    amountDue: number;
    amountPaid: number;
    status: string;
  }[];
};

type PaxOption = { _id: string; fullName: string; passportNumber: string };

export default function HajjManagementPage() {
  const locale = useLocale();
  const bn = locale === "bn";

  const [seasons, setSeasons] = useState<SeasonRow[]>([]);
  const [regs, setRegs] = useState<RegRow[]>([]);
  const [passengers, setPassengers] = useState<PaxOption[]>([]);
  const [seasonFilter, setSeasonFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ tone: "success" | "error"; message: string } | null>(null);

  const [seasonModal, setSeasonModal] = useState(false);
  const [seasonForm, setSeasonForm] = useState({
    seasonYear: String(new Date().getFullYear()),
    title: "",
    packageName: "",
    defaultPrice: "",
    defaultInstallments: "3",
  });

  const [regModal, setRegModal] = useState(false);
  const [regForm, setRegForm] = useState({
    seasonId: "",
    passengerId: "",
    groupName: "",
    packageName: "",
    totalPackagePrice: "",
    installmentCount: "3",
  });

  const [payReg, setPayReg] = useState<RegRow | null>(null);
  const [payForm, setPayForm] = useState({ amount: "", method: "cash" as "cash" | "bank", bankAccountId: "", transactionRef: "", note: "" });
  const [payKey, setPayKey] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = seasonFilter ? `?seasonId=${seasonFilter}` : "";
      const [sRes, rRes, pRes] = await Promise.all([
        fetch("/api/travel/hajj/seasons"),
        fetch(`/api/travel/hajj/registrations${qs}`),
        fetch("/api/travel/passengers?limit=100"),
      ]);
      if (sRes.ok) setSeasons((await sRes.json()).data || []);
      if (rRes.ok) setRegs((await rRes.json()).data || []);
      if (pRes.ok) setPassengers((await pRes.json()).data || []);
    } finally {
      setLoading(false);
    }
  }, [seasonFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function createSeason(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/travel/hajj/seasons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...seasonForm,
          seasonYear: Number(seasonForm.seasonYear),
          defaultPrice: Number(seasonForm.defaultPrice || 0),
          defaultInstallments: Number(seasonForm.defaultInstallments || 3),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Failed");
      setSeasonModal(false);
      setBanner({ tone: "success", message: `Hajj season "${seasonForm.title}" created.` });
      await load();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  }

  async function registerPax(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/travel/hajj/registrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...regForm,
          totalPackagePrice: Number(regForm.totalPackagePrice || 0),
          installmentCount: Number(regForm.installmentCount || 3),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Registration failed");
      setRegModal(false);
      setBanner({ tone: "success", message: "Hajj pilgrim registered with installment schedule & invoice." });
      await load();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  }

  async function submitInstallmentPay(e: FormEvent) {
    e.preventDefault();
    if (!payReg) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/travel/hajj/registrations/${payReg._id}/pay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: Number(payForm.amount),
          method: payForm.method,
          bankAccountId: payForm.method === "bank" ? payForm.bankAccountId : undefined,
          transactionRef: payForm.transactionRef,
          note: payForm.note,
          idempotencyKey: payKey,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Payment failed");
      setPayReg(null);
      setBanner({ tone: "success", message: "Installment payment recorded and ledger updated." });
      await load();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  }

  const totalBilling = regs.reduce((s, r) => s + r.totalPackagePrice, 0);
  const totalPaid = regs.reduce((s, r) => s + r.paidAmount, 0);
  const totalRemaining = regs.reduce((s, r) => s + r.remainingAmount, 0);

  return (
    <div className="gp-desk">
      <TravelPrintLetterhead title="Annual Hajj Passenger & Installment List" subtitle={`Registered Pilgrims: ${regs.length}`} />
      <div className="no-print">
        <PageHeader
          kicker={bn ? "শুকরান হজ্ব ওমরাহ · মডিউল ৫B" : "Shukran Hajj Umrah · Module 5B"}
          title={bn ? "বার্ষিক হজ্ব ব্যবস্থাপনা" : "Annual Hajj Management"}
          subtitle="Hajj seasons, annual pilgrim registration, installment schedules, and automatic balance tracking."
          actions={
            <div className="flex flex-wrap gap-2">
              <Link href="/travel/umrah" className="gp-btn gp-btn-ghost">Switch to Umrah Groups</Link>
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> Print A4
              </button>
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setSeasonModal(true)}>
                <Plus className="h-4 w-4" /> New Season
              </button>
              <button
                type="button"
                className="gp-btn gp-btn-primary"
                onClick={() => {
                  const first = seasons[0];
                  setRegForm({
                    seasonId: first?._id || "",
                    passengerId: "",
                    groupName: "",
                    packageName: first?.packageName || "",
                    totalPackagePrice: first ? String(first.defaultPrice) : "",
                    installmentCount: first ? String(first.defaultInstallments) : "3",
                  });
                  setRegModal(true);
                }}
              >
                <UserPlus className="h-4 w-4" /> Register Pilgrim
              </button>
            </div>
          }
        />
      </div>

      {banner ? <AlertBanner tone={banner.tone} message={banner.message} onClose={() => setBanner(null)} /> : null}

      <div className="gp-kpi-grid">
        <div className="gp-card p-3.5"><span className="text-xs font-bold uppercase text-[#64748B]">Pilgrims Registered</span><p className="gp-money mt-1 text-xl">{regs.length}</p></div>
        <div className="gp-card p-3.5"><span className="text-xs font-bold uppercase text-[#64748B]">Total Package Billing</span><p className="gp-money mt-1 text-xl">{moneyTk(totalBilling)}</p></div>
        <div className="gp-card p-3.5"><span className="text-xs font-bold uppercase text-emerald-700">Total Collected</span><p className="gp-money mt-1 text-xl text-emerald-700">{moneyTk(totalPaid)}</p></div>
        <div className="gp-card p-3.5 border-l-4 border-l-rose-600"><span className="text-xs font-bold uppercase text-rose-700">Remaining Balance</span><p className="gp-money mt-1 text-xl text-rose-700">{moneyTk(totalRemaining)}</p></div>
      </div>

      <div className="dash-panel flex flex-wrap items-center justify-between gap-2 p-3 no-print">
        <div className="flex flex-wrap gap-2">
          <button type="button" className={`gp-btn text-xs ${seasonFilter === "" ? "gp-btn-primary" : "gp-btn-ghost"}`} onClick={() => setSeasonFilter("")}>
            All Seasons ({seasons.length})
          </button>
          {seasons.map((s) => (
            <button
              key={s._id}
              type="button"
              className={`gp-btn text-xs ${seasonFilter === s._id ? "gp-btn-primary" : "gp-btn-ghost"}`}
              onClick={() => setSeasonFilter(s._id)}
            >
              {s.title} ({s.totalPassengers})
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <TableSkeleton rows={5} cols={7} />
      ) : regs.length === 0 ? (
        <EmptyState title="No Hajj registrations yet" message="Create a Hajj season and register pilgrims with installment schedules." />
      ) : (
        <div className="gp-table-wrap">
          <table className="gp-table">
            <thead>
              <tr>
                <th>Pilgrim</th>
                <th>Season / Group</th>
                <th>Package</th>
                <th>Installment Schedule</th>
                <th>Total Price</th>
                <th>Paid / Remaining</th>
                <th>Status</th>
                <th className="no-print">Pay</th>
              </tr>
            </thead>
            <tbody>
              {regs.map((r) => (
                <tr key={r._id}>
                  <td>
                    <Link href={`/travel/passengers/${r.passengerId?._id}`} className="font-bold text-[#0284C7] hover:underline">
                      {r.passengerId?.fullName || "—"}
                    </Link>
                    <p className="text-xs font-mono text-[#64748B]">{r.passengerId?.passportNumber}</p>
                  </td>
                  <td>
                    <span className="font-semibold">{r.seasonId?.title}</span>
                    {r.groupName ? <p className="text-xs text-[#64748B]">{r.groupName}</p> : null}
                  </td>
                  <td>
                    <span>{r.packageName}</span>
                    {r.invoiceId ? (
                      <p className="text-xs"><Link href={`/travel/invoices/${r.invoiceId._id}`} className="text-[#0284C7] hover:underline">{r.invoiceId.invoiceNo}</Link></p>
                    ) : null}
                  </td>
                  <td>
                    <div className="space-y-0.5 text-xs">
                      {r.installments.map((inst) => (
                        <div key={inst._id} className="flex items-center gap-1.5">
                          <span className="font-semibold">#{inst.installmentNo}</span>
                          <span>{moneyTk(inst.amountPaid)}/{moneyTk(inst.amountDue)}</span>
                          <span className="text-[#64748B]">({fmtDate(inst.dueDate)})</span>
                          <TravelStatusBadge status={inst.status} />
                        </div>
                      ))}
                    </div>
                  </td>
                  <td className="gp-money">{moneyTk(r.totalPackagePrice)}</td>
                  <td>
                    <span className="gp-money text-emerald-700">{moneyTk(r.paidAmount)}</span>
                    <p className="gp-money text-xs text-rose-700">Rem: {moneyTk(r.remainingAmount)}</p>
                  </td>
                  <td><TravelStatusBadge status={r.status} /></td>
                  <td className="no-print">
                    {r.remainingAmount > 0 ? (
                      <button
                        type="button"
                        className="gp-btn gp-btn-primary text-xs"
                        onClick={() => {
                          setPayReg(r);
                          setPayKey(newIdempotencyKey("hajj-pay"));
                          setPayForm({ amount: String(r.remainingAmount), method: "cash", bankAccountId: "", transactionRef: "", note: "" });
                        }}
                      >
                        <CreditCard className="h-3.5 w-3.5" /> Pay
                      </button>
                    ) : <span className="text-xs text-emerald-700 font-bold">Paid</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={seasonModal} title="Create Annual Hajj Season" onClose={() => setSeasonModal(false)} compact>
        <form onSubmit={createSeason} className="space-y-3">
          <Field label="Season Year *"><input type="number" required className="gp-input" value={seasonForm.seasonYear} onChange={(e) => setSeasonForm({ ...seasonForm, seasonYear: e.target.value })} /></Field>
          <Field label="Season Title *"><input className="gp-input" required value={seasonForm.title} onChange={(e) => setSeasonForm({ ...seasonForm, title: e.target.value })} placeholder="e.g. Hajj 2027 / 1448H" /></Field>
          <Field label="Default Package Name *"><input className="gp-input" required value={seasonForm.packageName} onChange={(e) => setSeasonForm({ ...seasonForm, packageName: e.target.value })} placeholder="e.g. Shifting Standard" /></Field>
          <Field label="Default Package Price (BDT) *"><input type="number" min="0" required className="gp-input" value={seasonForm.defaultPrice} onChange={(e) => setSeasonForm({ ...seasonForm, defaultPrice: e.target.value })} /></Field>
          <Field label="Default Installments"><input type="number" min="1" max="12" className="gp-input" value={seasonForm.defaultInstallments} onChange={(e) => setSeasonForm({ ...seasonForm, defaultInstallments: e.target.value })} /></Field>
          <div className="flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setSeasonModal(false)}>Cancel</button>
            <button type="submit" disabled={busy} className="gp-btn gp-btn-primary">{busy ? "Saving..." : "Create Season"}</button>
          </div>
        </form>
      </Modal>

      <Modal open={regModal} title="Register Hajj Pilgrim" onClose={() => setRegModal(false)} wide>
        <form onSubmit={registerPax} className="gp-form-grid">
          <Field label="Hajj Season *">
            <select
              className="gp-input"
              required
              value={regForm.seasonId}
              onChange={(e) => {
                const s = seasons.find((x) => x._id === e.target.value);
                setRegForm({
                  ...regForm,
                  seasonId: e.target.value,
                  packageName: s?.packageName || regForm.packageName,
                  totalPackagePrice: s ? String(s.defaultPrice) : regForm.totalPackagePrice,
                  installmentCount: s ? String(s.defaultInstallments) : regForm.installmentCount,
                });
              }}
            >
              <option value="">-- Select Season --</option>
              {seasons.map((s) => <option key={s._id} value={s._id}>{s.title}</option>)}
            </select>
          </Field>
          <Field label="Passenger *">
            <select className="gp-input" required value={regForm.passengerId} onChange={(e) => setRegForm({ ...regForm, passengerId: e.target.value })}>
              <option value="">-- Select Passenger --</option>
              {passengers.map((p) => <option key={p._id} value={p._id}>{p.fullName} ({p.passportNumber})</option>)}
            </select>
          </Field>
          <Field label="Package Name *"><input className="gp-input" required value={regForm.packageName} onChange={(e) => setRegForm({ ...regForm, packageName: e.target.value })} /></Field>
          <Field label="Group Name"><input className="gp-input" value={regForm.groupName} onChange={(e) => setRegForm({ ...regForm, groupName: e.target.value })} placeholder="e.g. Group Alpha" /></Field>
          <Field label="Total Package Price (BDT) *"><input type="number" min="1" required className="gp-input" value={regForm.totalPackagePrice} onChange={(e) => setRegForm({ ...regForm, totalPackagePrice: e.target.value })} /></Field>
          <Field label="Number of Installments *"><input type="number" min="1" max="12" required className="gp-input" value={regForm.installmentCount} onChange={(e) => setRegForm({ ...regForm, installmentCount: e.target.value })} /></Field>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setRegModal(false)}>Cancel</button>
            <button type="submit" disabled={busy} className="gp-btn gp-btn-primary">{busy ? "Registering..." : "Register & Generate Schedule"}</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(payReg)} title={payReg ? `Hajj Installment Payment — ${payReg.passengerId?.fullName}` : ""} onClose={() => setPayReg(null)} compact>
        {payReg ? (
          <form onSubmit={submitInstallmentPay} className="space-y-3">
            <p className="text-xs text-[#64748B]">Remaining Balance: <b>{moneyTk(payReg.remainingAmount)}</b></p>
            <Field label="Amount (BDT) *"><input type="number" step="0.01" min="0.01" max={payReg.remainingAmount} required className="gp-input" value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} /></Field>
            <PaymentAccountFields
              enabled={Boolean(payReg)}
              method={payForm.method}
              onMethodChange={(method) => setPayForm((prev) => ({ ...prev, method, bankAccountId: method === "cash" ? "" : prev.bankAccountId }))}
              bankAccountId={payForm.bankAccountId}
              onBankAccountId={(bankAccountId) => setPayForm((prev) => ({ ...prev, bankAccountId }))}
              transactionRef={payForm.transactionRef}
              onTransactionRef={(transactionRef) => setPayForm((prev) => ({ ...prev, transactionRef }))}
              amount={Number(payForm.amount) || 0}
              direction="in"
            />
            <Field label="Note"><input className="gp-input" value={payForm.note} onChange={(e) => setPayForm({ ...payForm, note: e.target.value })} /></Field>
            <div className="flex justify-end gap-2">
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setPayReg(null)}>Cancel</button>
              <button type="submit" disabled={busy} className="gp-btn gp-btn-primary">{busy ? "Saving..." : "Record Installment"}</button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
