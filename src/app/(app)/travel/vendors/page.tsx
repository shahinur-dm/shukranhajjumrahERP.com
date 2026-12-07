"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useLocale } from "next-intl";
import { Eye, Lock, Pencil, Plus, Printer, Search } from "lucide-react";
import { AlertBanner, EmptyState, Field, Modal, PageHeader, TableSkeleton } from "@/components/ui";
import { moneyTk, TravelPrintLetterhead, TravelStatusBadge } from "@/components/travel/TravelUI";

type VendorRow = {
  _id: string;
  vendorCode: string;
  name: string;
  category: string;
  isSystem: boolean;
  contactPerson?: string;
  phone?: string;
  address?: string;
  country?: string;
  paymentTerms?: string;
  status: string;
  notes?: string;
  totalBilled: number;
  totalPaid: number;
  outstandingBalance: number;
  billCount: number;
};

const CATEGORIES = [
  { value: "airlines", label: "Airlines" },
  { value: "medical", label: "Medical" },
  { value: "stamping", label: "Stamping" },
  { value: "visa_processing", label: "Visa Processing" },
  { value: "hotel", label: "Hotel" },
  { value: "transport", label: "Transport" },
  { value: "other", label: "Other Vendors" },
];

const EMPTY_VENDOR = {
  _id: "",
  name: "",
  category: "airlines",
  contactPerson: "",
  phone: "",
  address: "",
  country: "Bangladesh",
  paymentTerms: "",
  status: "active",
  notes: "",
  isSystem: false,
};

export default function TravelVendorsPage() {
  const locale = useLocale();
  const bn = locale === "bn";

  const [rows, setRows] = useState<VendorRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [banner, setBanner] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_VENDOR);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (q.trim()) qs.set("q", q.trim());
      if (category) qs.set("category", category);
      const res = await fetch(`/api/travel/vendors?${qs}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Load failed");
      setRows(json.data || []);
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Error" });
    } finally {
      setLoading(false);
    }
  }, [q, category]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function saveVendor(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const isEdit = Boolean(form._id);
      const res = await fetch(isEdit ? `/api/travel/vendors/${form._id}` : "/api/travel/vendors", {
        method: isEdit ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Save failed");
      setOpen(false);
      setBanner({ tone: "success", message: isEdit ? "Vendor updated" : "Vendor created" });
      await load();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Save error" });
    } finally {
      setSaving(false);
    }
  }

  const totalBilled = rows.reduce((s, r) => s + r.totalBilled, 0);
  const totalPaid = rows.reduce((s, r) => s + r.totalPaid, 0);
  const totalPayable = rows.reduce((s, r) => s + r.outstandingBalance, 0);

  return (
    <div className="gp-desk">
      <TravelPrintLetterhead title="Vendor Directory & Payable Summary" subtitle={`Vendors: ${rows.length}`} />
      <div className="no-print">
        <PageHeader
          kicker={bn ? "শুকরান হজ্ব ওমরাহ · মডিউল ৩" : "Shukran Hajj Umrah · Module 3"}
          title={bn ? "ভেন্ডর ব্যবস্থাপনা" : "Vendor Management"}
          subtitle="Airlines, Medical, Stamping, Visa Processing, Hotel, Transport + Default Office Self & Manpower Self."
          stats={[
            { label: "Vendors", value: rows.length },
            { label: "Payable", value: moneyTk(totalPayable) },
          ]}
          actions={
            <>
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> Print
              </button>
              <button type="button" className="gp-btn gp-btn-primary" onClick={() => { setForm(EMPTY_VENDOR); setOpen(true); }}>
                <Plus className="h-4 w-4" /> Add Vendor
              </button>
            </>
          }
        />
      </div>

      {banner ? <AlertBanner tone={banner.tone} message={banner.message} onClose={() => setBanner(null)} /> : null}

      <div className="gp-kpi-grid">
        <div className="gp-card p-3.5"><span className="text-xs font-bold uppercase text-[#64748B]">Total Vendors</span><p className="gp-money mt-1 text-xl">{rows.length}</p></div>
        <div className="gp-card p-3.5"><span className="text-xs font-bold uppercase text-[#64748B]">Total Vendor Bills</span><p className="gp-money mt-1 text-xl">{moneyTk(totalBilled)}</p></div>
        <div className="gp-card p-3.5"><span className="text-xs font-bold uppercase text-emerald-700">Total Paid</span><p className="gp-money mt-1 text-xl text-emerald-700">{moneyTk(totalPaid)}</p></div>
        <div className="gp-card p-3.5 border-l-4 border-l-rose-600"><span className="text-xs font-bold uppercase text-rose-700">Total Payable</span><p className="gp-money mt-1 text-xl text-rose-700">{moneyTk(totalPayable)}</p></div>
      </div>

      <div className="dash-panel grid gap-2 p-3 sm:grid-cols-3 no-print">
        <div className="relative sm:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
          <input className="gp-input gp-input-icon-left" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search vendor name, code, phone..." />
        </div>
        <select className="gp-input" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All Categories</option>
          {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </div>

      {loading ? (
        <TableSkeleton rows={5} cols={7} />
      ) : rows.length === 0 ? (
        <EmptyState title="No vendors found" message="Add a vendor or clear filters." />
      ) : (
        <div className="gp-table-wrap">
          <table className="gp-table">
            <thead>
              <tr>
                <th>Vendor</th>
                <th>Category</th>
                <th>Contact</th>
                <th>Bills</th>
                <th>Total Cost</th>
                <th>Paid</th>
                <th>Outstanding</th>
                <th>Status</th>
                <th className="no-print">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r._id}>
                  <td>
                    <div className="flex items-center gap-1.5">
                      <Link href={`/travel/vendors/${r._id}`} className="font-bold text-[#0284C7] hover:underline">
                        {r.name}
                      </Link>
                      {r.isSystem ? (
                        <span className="inline-flex items-center gap-0.5 rounded bg-[#F0F9FF] border border-[#38BDF8] px-1.5 py-0.5 text-[0.65rem] font-bold text-[#0284C7]">
                          <Lock className="h-2.5 w-2.5" /> SYSTEM
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs text-[#64748B] font-mono">{r.vendorCode}</p>
                  </td>
                  <td className="capitalize">{r.category.replace("_", " ")}</td>
                  <td>
                    <span>{r.phone || "—"}</span>
                    {r.contactPerson ? <p className="text-xs text-[#64748B]">{r.contactPerson}</p> : null}
                  </td>
                  <td className="gp-money">{r.billCount}</td>
                  <td className="gp-money">{moneyTk(r.totalBilled)}</td>
                  <td className="gp-money text-emerald-700">{moneyTk(r.totalPaid)}</td>
                  <td className="gp-money text-rose-700">{moneyTk(r.outstandingBalance)}</td>
                  <td><TravelStatusBadge status={r.status} /></td>
                  <td className="no-print">
                    <div className="flex items-center gap-1">
                      <Link href={`/travel/vendors/${r._id}`} className="gp-btn gp-btn-ghost" title="Vendor Ledger">
                        <Eye className="h-3.5 w-3.5" />
                      </Link>
                      <button
                        type="button"
                        className="gp-btn gp-btn-ghost"
                        onClick={() => {
                          setForm({
                            _id: r._id,
                            name: r.name,
                            category: r.category,
                            contactPerson: r.contactPerson || "",
                            phone: r.phone || "",
                            address: r.address || "",
                            country: r.country || "Bangladesh",
                            paymentTerms: r.paymentTerms || "",
                            status: r.status || "active",
                            notes: r.notes || "",
                            isSystem: r.isSystem,
                          });
                          setOpen(true);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={open} title={form._id ? "Edit Vendor" : "Add Vendor"} onClose={() => setOpen(false)} wide>
        <form onSubmit={saveVendor} className="gp-form-grid">
          <Field label="Vendor Name *">
            <input className="gp-input" required disabled={form.isSystem} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="Category *">
            <select className="gp-input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </Field>
          <Field label="Contact Person"><input className="gp-input" value={form.contactPerson} onChange={(e) => setForm({ ...form, contactPerson: e.target.value })} /></Field>
          <Field label="Phone"><input className="gp-input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
          <Field label="Country"><input className="gp-input" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} /></Field>
          <Field label="Payment Terms"><input className="gp-input" value={form.paymentTerms} onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })} placeholder="e.g. Net 7 days" /></Field>
          <Field label="Address" className="sm:col-span-2"><input className="gp-input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
          <Field label="Status">
            <select className="gp-input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </Field>
          <Field label="Notes"><input className="gp-input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" disabled={saving} className="gp-btn gp-btn-primary">{saving ? "Saving..." : "Save Vendor"}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
