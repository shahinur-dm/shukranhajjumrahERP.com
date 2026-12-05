"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useLocale } from "next-intl";
import { Eye, Plus, Printer, Trash2, UserPlus } from "lucide-react";
import { AlertBanner, EmptyState, Field, Modal, PageHeader, TableSkeleton } from "@/components/ui";
import { fmtDate, moneyTk, TravelPrintLetterhead, TravelStatusBadge } from "@/components/travel/TravelUI";

type UmrahGroupRow = {
  _id: string;
  groupCode: string;
  groupName: string;
  travelMonth: string;
  departureDate?: string;
  returnDate?: string;
  packageName: string;
  packagePrice: number;
  paxLimit: number;
  status: string;
  occupiedSeats: number;
  availableSeats: number;
  totalGroupPrice: number;
  totalBilling: number;
  totalCollected: number;
  totalOutstanding: number;
};

type GroupDetail = {
  group: UmrahGroupRow;
  summary: {
    occupiedSeats: number;
    availableSeats: number;
    totalGroupPrice: number;
    totalBilling: number;
    totalCollected: number;
    totalOutstanding: number;
  };
  members: {
    _id: string;
    packageSubOption?: string;
    agreedPrice: number;
    passengerId?: { _id: string; fullName: string; passportNumber: string; paxCode: string; mobile: string };
    invoiceId?: { _id: string; invoiceNo: string; totalAmount: number; paidAmount: number; outstandingAmount: number; paymentStatus: string };
  }[];
};

type PaxOption = { _id: string; fullName: string; passportNumber: string; paxCode: string };

export default function UmrahGroupsPage() {
  const locale = useLocale();
  const bn = locale === "bn";

  const [groups, setGroups] = useState<UmrahGroupRow[]>([]);
  const [passengers, setPassengers] = useState<PaxOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ tone: "success" | "error"; message: string } | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    groupName: "",
    travelMonth: new Date().toISOString().slice(0, 7),
    departureDate: "",
    returnDate: "",
    packageName: "",
    packagePrice: "",
    paxLimit: "40",
    notes: "",
  });

  const [selectedGroup, setSelectedGroup] = useState<GroupDetail | null>(null);
  const [assignForm, setAssignForm] = useState({ passengerId: "", packageSubOption: "", agreedPrice: "" });
  const [assigning, setAssigning] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [gRes, pRes] = await Promise.all([
        fetch("/api/travel/umrah/groups"),
        fetch("/api/travel/passengers?limit=100"),
      ]);
      const gJson = await gRes.json();
      const pJson = await pRes.json();
      if (gRes.ok) setGroups(gJson.data || []);
      if (pRes.ok) setPassengers(pJson.data || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function openGroupDetail(groupId: string) {
    const res = await fetch(`/api/travel/umrah/groups/${groupId}`);
    const json = await res.json();
    if (res.ok) {
      setSelectedGroup(json.data);
      setAssignForm({
        passengerId: "",
        packageSubOption: "",
        agreedPrice: String(json.data.group.packagePrice || ""),
      });
    }
  }

  async function createGroup(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/travel/umrah/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          packagePrice: Number(form.packagePrice || 0),
          paxLimit: Number(form.paxLimit || 1),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Failed");
      setCreateOpen(false);
      setBanner({ tone: "success", message: `Umrah group "${form.groupName}" created.` });
      await load();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Error" });
    } finally {
      setSaving(false);
    }
  }

  async function assignPassenger(e: FormEvent) {
    e.preventDefault();
    if (!selectedGroup) return;
    setAssigning(true);
    try {
      const res = await fetch(`/api/travel/umrah/groups/${selectedGroup.group._id}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          passengerId: assignForm.passengerId,
          packageSubOption: assignForm.packageSubOption,
          agreedPrice: assignForm.agreedPrice ? Number(assignForm.agreedPrice) : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Could not assign passenger");
      setBanner({ tone: "success", message: "Passenger assigned and group invoice generated automatically." });
      await Promise.all([openGroupDetail(selectedGroup.group._id), load()]);
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Assignment error" });
    } finally {
      setAssigning(false);
    }
  }

  async function removeMember(memberId: string) {
    if (!selectedGroup) return;
    const res = await fetch(
      `/api/travel/umrah/groups/${selectedGroup.group._id}/members?memberId=${memberId}`,
      { method: "DELETE" },
    );
    const json = await res.json();
    if (!res.ok) {
      setBanner({ tone: "error", message: json.message || json.error || "Cannot remove member" });
      return;
    }
    setBanner({ tone: "success", message: "Passenger removed from group." });
    await Promise.all([openGroupDetail(selectedGroup.group._id), load()]);
  }

  return (
    <div className="gp-desk">
      <TravelPrintLetterhead
        title={selectedGroup ? `Umrah Group Passenger List — ${selectedGroup.group.groupName}` : "Monthly Umrah Groups"}
        subtitle={selectedGroup ? `${selectedGroup.group.groupCode} · ${selectedGroup.group.travelMonth}` : undefined}
      />

      <div className="no-print">
        <PageHeader
          kicker={bn ? "শুকরান হজ্ব ওমরাহ · মডিউল ৫A" : "Shukran Hajj Umrah · Module 5A"}
          title={bn ? "ওমরাহ গ্রুপ ব্যবস্থাপনা" : "Umrah Group Management"}
          subtitle="Monthly Umrah groups, capacity (Pax Limit) enforcement, auto-invoice generation, and group financial summaries."
          actions={
            <div className="flex flex-wrap gap-2">
              <Link href="/travel/hajj" className="gp-btn gp-btn-ghost">Switch to Hajj Management</Link>
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> Print A4
              </button>
              <button type="button" className="gp-btn gp-btn-primary" onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" /> New Umrah Group
              </button>
            </div>
          }
        />
      </div>

      {banner ? <AlertBanner tone={banner.tone} message={banner.message} onClose={() => setBanner(null)} /> : null}

      {loading ? (
        <TableSkeleton rows={5} cols={7} />
      ) : groups.length === 0 ? (
        <EmptyState title="No Umrah groups yet" message="Create your first monthly Umrah group to start assigning passengers." />
      ) : (
        <div className="gp-table-wrap no-print">
          <table className="gp-table">
            <thead>
              <tr>
                <th>Group</th>
                <th>Month / Dates</th>
                <th>Package</th>
                <th>Seats (Occupied / Limit)</th>
                <th>Total Billing</th>
                <th>Collected / Due</th>
                <th>Status</th>
                <th>Manage</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <tr key={g._id}>
                  <td>
                    <button type="button" onClick={() => void openGroupDetail(g._id)} className="font-bold text-[#8C6318] hover:underline text-left cursor-pointer">
                      {g.groupName}
                    </button>
                    <p className="text-xs font-mono text-[#756F67]">{g.groupCode}</p>
                  </td>
                  <td>
                    <span className="font-semibold">{g.travelMonth}</span>
                    <p className="text-xs text-[#756F67]">{fmtDate(g.departureDate)} → {fmtDate(g.returnDate)}</p>
                  </td>
                  <td>
                    <span>{g.packageName}</span>
                    <p className="gp-money text-xs text-[#8C6318]">{moneyTk(g.packagePrice)} / pax</p>
                  </td>
                  <td>
                    <span className="gp-money">{g.occupiedSeats} / {g.paxLimit}</span>
                    <p className="text-xs text-emerald-700 font-semibold">{g.availableSeats} available</p>
                  </td>
                  <td className="gp-money">{moneyTk(g.totalBilling)}</td>
                  <td>
                    <span className="gp-money text-emerald-700">{moneyTk(g.totalCollected)}</span>
                    <p className="gp-money text-xs text-rose-700">Due {moneyTk(g.totalOutstanding)}</p>
                  </td>
                  <td><TravelStatusBadge status={g.status} /></td>
                  <td>
                    <button type="button" className="gp-btn gp-btn-primary text-xs" onClick={() => void openGroupDetail(g._id)}>
                      <Eye className="h-3.5 w-3.5" /> Roster & Pax
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selectedGroup ? (
        <div className="dash-panel space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E9E1D5] pb-3">
            <div>
              <h2 className="text-lg font-extrabold text-[#30251B]">
                {selectedGroup.group.groupName} ({selectedGroup.group.groupCode})
              </h2>
              <p className="text-xs text-[#756F67]">
                Package: {selectedGroup.group.packageName} · Occupied: <b>{selectedGroup.summary.occupiedSeats}/{selectedGroup.group.paxLimit}</b> · Available: <b>{selectedGroup.summary.availableSeats}</b>
              </p>
            </div>
            <div className="flex gap-2 no-print">
              <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => window.print()}>
                <Printer className="h-3.5 w-3.5" /> Print Group List
              </button>
              <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => setSelectedGroup(null)}>Close</button>
            </div>
          </div>

          <div className="gp-kpi-grid">
            <div className="gp-card p-3"><span className="text-xs font-bold uppercase text-[#756F67]">Occupied / Available</span><p className="gp-money mt-1 text-lg">{selectedGroup.summary.occupiedSeats} / {selectedGroup.summary.availableSeats}</p></div>
            <div className="gp-card p-3"><span className="text-xs font-bold uppercase text-[#756F67]">Group Billing</span><p className="gp-money mt-1 text-lg">{moneyTk(selectedGroup.summary.totalBilling)}</p></div>
            <div className="gp-card p-3"><span className="text-xs font-bold uppercase text-emerald-700">Collected</span><p className="gp-money mt-1 text-lg text-emerald-700">{moneyTk(selectedGroup.summary.totalCollected)}</p></div>
            <div className="gp-card p-3 border-l-4 border-l-rose-600"><span className="text-xs font-bold uppercase text-rose-700">Outstanding</span><p className="gp-money mt-1 text-lg text-rose-700">{moneyTk(selectedGroup.summary.totalOutstanding)}</p></div>
          </div>

          <form onSubmit={assignPassenger} className="rounded-xl border border-[#E9E1D5] bg-[#F8F7F4] p-3 grid gap-2 sm:grid-cols-4 sm:items-end no-print">
            <Field label="Assign Existing Passenger *">
              <select className="gp-input" required value={assignForm.passengerId} onChange={(e) => setAssignForm({ ...assignForm, passengerId: e.target.value })}>
                <option value="">-- Select Passenger --</option>
                {passengers.map((p) => (
                  <option key={p._id} value={p._id}>{p.fullName} ({p.passportNumber})</option>
                ))}
              </select>
            </Field>
            <Field label="Package Sub-Option">
              <input className="gp-input" value={assignForm.packageSubOption} onChange={(e) => setAssignForm({ ...assignForm, packageSubOption: e.target.value })} placeholder="e.g. Quad Sharing / VIP" />
            </Field>
            <Field label="Agreed Price (BDT)">
              <input type="number" min="0" step="0.01" className="gp-input" value={assignForm.agreedPrice} onChange={(e) => setAssignForm({ ...assignForm, agreedPrice: e.target.value })} />
            </Field>
            <button type="submit" disabled={assigning || selectedGroup.summary.availableSeats <= 0} className="gp-btn gp-btn-primary">
              <UserPlus className="h-4 w-4" />
              {selectedGroup.summary.availableSeats <= 0 ? "Group Full" : assigning ? "Assigning..." : "Assign & Auto-Invoice"}
            </button>
          </form>

          <div className="gp-table-wrap">
            <table className="gp-table">
              <thead>
                <tr><th>SL</th><th>Passenger</th><th>Passport</th><th>Sub-Option</th><th>Invoice</th><th>Total</th><th>Paid</th><th>Due</th><th>Status</th><th className="no-print">Remove</th></tr>
              </thead>
              <tbody>
                {selectedGroup.members.length === 0 ? (
                  <tr><td colSpan={10} className="p-4 text-center text-xs text-[#756F67]">No passengers assigned yet.</td></tr>
                ) : (
                  selectedGroup.members.map((m, idx) => (
                    <tr key={m._id}>
                      <td>{idx + 1}</td>
                      <td className="font-bold">{m.passengerId?.fullName || "—"}</td>
                      <td className="font-mono">{m.passengerId?.passportNumber || "—"}</td>
                      <td>{m.packageSubOption || "Standard"}</td>
                      <td>
                        {m.invoiceId ? (
                          <Link href={`/travel/invoices/${m.invoiceId._id}`} className="font-bold text-[#8C6318] hover:underline">
                            {m.invoiceId.invoiceNo}
                          </Link>
                        ) : "—"}
                      </td>
                      <td className="gp-money">{moneyTk(m.invoiceId?.totalAmount ?? m.agreedPrice)}</td>
                      <td className="gp-money text-emerald-700">{moneyTk(m.invoiceId?.paidAmount || 0)}</td>
                      <td className="gp-money text-rose-700">{moneyTk(m.invoiceId?.outstandingAmount ?? m.agreedPrice)}</td>
                      <td><TravelStatusBadge status={m.invoiceId?.paymentStatus || "unpaid"} /></td>
                      <td className="no-print">
                        <button type="button" className="gp-btn gp-btn-danger text-xs" onClick={() => void removeMember(m._id)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <Modal open={createOpen} title="Create Monthly Umrah Group" onClose={() => setCreateOpen(false)} wide>
        <form onSubmit={createGroup} className="gp-form-grid">
          <Field label="Group Name *"><input className="gp-input" required value={form.groupName} onChange={(e) => setForm({ ...form, groupName: e.target.value })} placeholder="e.g. Ramadan Umrah Group A" /></Field>
          <Field label="Travel Month *"><input type="month" className="gp-input" required value={form.travelMonth} onChange={(e) => setForm({ ...form, travelMonth: e.target.value })} /></Field>
          <Field label="Departure Date"><input type="date" className="gp-input" value={form.departureDate} onChange={(e) => setForm({ ...form, departureDate: e.target.value })} /></Field>
          <Field label="Return Date"><input type="date" className="gp-input" value={form.returnDate} onChange={(e) => setForm({ ...form, returnDate: e.target.value })} /></Field>
          <Field label="Package Name *"><input className="gp-input" required value={form.packageName} onChange={(e) => setForm({ ...form, packageName: e.target.value })} placeholder="e.g. Economy 14 Days" /></Field>
          <Field label="Package Price (BDT) *"><input type="number" min="0" step="0.01" required className="gp-input" value={form.packagePrice} onChange={(e) => setForm({ ...form, packagePrice: e.target.value })} /></Field>
          <Field label="Pax Limit *"><input type="number" min="1" required className="gp-input" value={form.paxLimit} onChange={(e) => setForm({ ...form, paxLimit: e.target.value })} /></Field>
          <Field label="Notes"><input className="gp-input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button type="submit" disabled={saving} className="gp-btn gp-btn-primary">{saving ? "Creating..." : "Create Group"}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
