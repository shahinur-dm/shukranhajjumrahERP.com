"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  Banknote,
  Building2,
  Eye,
  FileText,
  Lock,
  Pencil,
  Plus,
  Printer,
  Search,
  Sparkles,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { AlertBanner, EmptyState, Field, TableSkeleton } from "@/components/ui";
import { VendorRatesEditor, type VendorRateForm } from "@/components/travel/VendorRatesEditor";
import { moneyTk, TravelPrintLetterhead, TravelStatusBadge } from "@/components/travel/TravelUI";
import { VendorCategoryBadge, categoryVisual } from "@/components/travel/VendorCategoryBadge";
import VendorCategorySelect, { type CategoryOption } from "@/components/travel/VendorCategorySelect";
import VendorModal from "@/components/travel/VendorModal";
import { VENDOR_CATEGORIES, vendorCategoryLabel } from "@/lib/travel/vendor-categories";
import { cn } from "@/lib/utils";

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
  openingBalance?: number;
  openingBalanceType?: "vendor_payable" | "vendor_receivable" | null;
  openingBalanceDate?: string | null;
  openingBalanceRef?: string;
  totalBilled: number;
  totalPaid: number;
  outstandingBalance: number;
  vendorPayable?: number;
  adminReceivable?: number;
  advanceBalance?: number;
  billCount: number;
};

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
  openingBalance: "",
  openingBalanceType: "vendor_payable" as "vendor_payable" | "vendor_receivable",
  openingBalanceDate: "",
  openingBalanceRef: "",
  notes: "",
  isSystem: false,
};

export default function TravelVendorsPage() {
  const [rows, setRows] = useState<VendorRow[]>([]);
  const [allRows, setAllRows] = useState<VendorRow[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>(() =>
    VENDOR_CATEGORIES.map((c) => ({ value: c.value, label: c.label })),
  );
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [banner, setBanner] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_VENDOR);
  const [saving, setSaving] = useState(false);
  const [vendorRates, setVendorRates] = useState<VendorRateForm[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (q.trim()) qs.set("q", q.trim());
      if (category) qs.set("category", category);

      const [filteredRes, allRes, catRes] = await Promise.all([
        fetch(`/api/travel/vendors?${qs}`),
        fetch("/api/travel/vendors"),
        fetch("/api/travel/vendors/categories"),
      ]);
      const filteredJson = await filteredRes.json();
      if (!filteredRes.ok) throw new Error(filteredJson.error || "Load failed");
      setRows(filteredJson.data || []);

      if (allRes.ok) {
        const allJson = await allRes.json();
        setAllRows(allJson.data || []);
      }
      if (catRes.ok) {
        const catJson = await catRes.json();
        if (Array.isArray(catJson.data) && catJson.data.length) setCategories(catJson.data);
      }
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
        body: JSON.stringify({
          ...form,
          openingBalance: Number(form.openingBalance || 0),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Save failed");
      const vendorId = String(json.data?._id || form._id || "");
      if (vendorId) {
        const ratesRes = await fetch(`/api/travel/vendors/${vendorId}/rates`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            rates: vendorRates.map((rate) => ({
              ...rate,
              baseRate: Number(rate.baseRate || 0),
              fixedAmount: Number(rate.fixedAmount || 0),
              percentageCharge: Number(rate.percentageCharge || 0),
              additionalFee: Number(rate.additionalFee || 0),
            })),
          }),
        });
        const ratesJson = await ratesRes.json().catch(() => ({}));
        if (!ratesRes.ok) throw new Error(ratesJson.message || ratesJson.error || "Vendor saved, but service rates were not saved.");
      }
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
  const totalVendorPayable = rows.reduce(
    (s, r) => s + Number(r.vendorPayable ?? (r.outstandingBalance > 0 ? r.outstandingBalance : 0)),
    0,
  );
  const totalAdminReceivable = rows.reduce(
    (s, r) => s + Number(r.adminReceivable ?? (r.outstandingBalance < 0 ? Math.abs(r.outstandingBalance) : 0)),
    0,
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const row of allRows) counts[row.category] = (counts[row.category] || 0) + 1;
    return counts;
  }, [allRows]);

  const kpis = [
    {
      label: "Total Vendors",
      value: String(rows.length),
      hint: `${allRows.length} in directory · ${rows.reduce((s, r) => s + r.billCount, 0)} bills`,
      icon: Users,
      accent: "#0EA5E9",
      soft: "#F0F9FF",
      border: "#BAE6FD",
    },
    {
      label: "Total Cost & Paid",
      value: moneyTk(totalBilled),
      hint: `Paid to vendors: ${moneyTk(totalPaid)}`,
      icon: FileText,
      accent: "#7C3AED",
      soft: "#F5F3FF",
      border: "#DDD6FE",
    },
    {
      label: "Vendor Pabe (Payable)",
      value: moneyTk(totalVendorPayable),
      hint: "Admin owes to vendors",
      icon: Banknote,
      accent: "#DC2626",
      soft: "#FEF2F2",
      border: "#FECACA",
    },
    {
      label: "Admin Pabe (From Vendor)",
      value: moneyTk(totalAdminReceivable),
      hint: "Vendors owe / Advance with vendors",
      icon: Wallet,
      accent: "#059669",
      soft: "#ECFDF5",
      border: "#A7F3D0",
    },
  ];

  return (
    <div className="gp-desk">
      <TravelPrintLetterhead title="Vendor Directory & Payable Summary" subtitle={`Vendors: ${rows.length}`} />

      <div className="no-print space-y-3">
        {/* Premium vendor hero — scoped to this module only */}
        <section
          className="relative overflow-hidden rounded-2xl border border-[#1E293B] px-4 py-4 text-white shadow-[0_16px_40px_rgba(11,17,32,0.28)] sm:px-5"
          style={{ background: "linear-gradient(125deg, #0B1120 0%, #0F172A 48%, #0B2B45 100%)" }}
        >
          <div
            className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full opacity-40 blur-3xl"
            style={{ background: "radial-gradient(circle, #0EA5E9 0%, transparent 70%)" }}
          />
          <div className="relative flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[0.7rem] font-bold uppercase tracking-[0.18em] text-[#38BDF8]">
                Shukran Hajj Umrah · Module 3
              </p>
              <h1 className="mt-1 flex items-center gap-2 text-xl font-extrabold tracking-tight text-white sm:text-2xl">
                <Building2 className="h-5 w-5 text-[#38BDF8]" />
                Vendor Management
              </h1>
              <p className="mt-1 max-w-2xl text-xs font-medium text-[#CBD5E1] sm:text-sm">
                Airlines, Ticket, Medical, Stamping, Visa Processing, Hotel, Transport and Other vendors with live
                payable tracking and ledgers.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-bold text-[#E2E8F0]">
                <Building2 className="h-3.5 w-3.5 text-[#38BDF8]" />
                {rows.length} Vendors
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-bold text-[#E2E8F0]">
                <Wallet className="h-3.5 w-3.5 text-rose-400" />
                Vendor Pabe {moneyTk(totalVendorPayable)}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-bold text-[#E2E8F0]">
                <Banknote className="h-3.5 w-3.5 text-[#34D399]" />
                Admin Pabe {moneyTk(totalAdminReceivable)}
              </span>
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> Print
              </button>
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0EA5E9] px-3 py-2 text-xs font-extrabold text-[#04121F] shadow-[0_6px_18px_rgba(14,165,233,0.35)] transition hover:bg-[#38BDF8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                onClick={() => {
                  setForm(EMPTY_VENDOR);
                  setVendorRates([]);
                  setOpen(true);
                }}
              >
                <Plus className="h-4 w-4" /> Add Vendor
              </button>
            </div>
          </div>
        </section>

        {banner ? <AlertBanner tone={banner.tone} message={banner.message} onClose={() => setBanner(null)} /> : null}

        {/* KPI cards */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
          {kpis.map((kpi) => {
            const Icon = kpi.icon;
            return (
              <div
                key={kpi.label}
                className="relative overflow-hidden rounded-xl border bg-white p-3.5 shadow-sm"
                style={{ borderColor: kpi.border }}
              >
                <div
                  className="pointer-events-none absolute inset-y-0 left-0 w-1"
                  style={{ backgroundColor: kpi.accent }}
                />
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[0.68rem] font-extrabold uppercase tracking-wider" style={{ color: kpi.accent }}>
                      {kpi.label}
                    </p>
                    <p className="gp-money mt-1 truncate text-lg font-extrabold text-[#0F172A]">{kpi.value}</p>
                    <p className="mt-0.5 truncate text-[11px] font-medium text-[#64748B]">{kpi.hint}</p>
                  </div>
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border"
                    style={{ backgroundColor: kpi.soft, borderColor: kpi.border }}
                  >
                    <Icon className="h-4 w-4" style={{ color: kpi.accent }} />
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Category strip + filters */}
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-3 shadow-sm">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 inline-flex items-center gap-1 text-[0.68rem] font-extrabold uppercase tracking-wider text-[#64748B]">
              <Sparkles className="h-3.5 w-3.5 text-[#0EA5E9]" /> Categories
            </span>
            <button
              type="button"
              onClick={() => setCategory("")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[0.7rem] font-bold transition",
                category === ""
                  ? "border-[#0EA5E9] bg-[#0EA5E9] text-white shadow-sm"
                  : "border-[#E2E8F0] bg-white text-[#334155] hover:border-[#0EA5E9] hover:text-[#0284C7]",
              )}
            >
              All
              <span className={cn("text-[0.65rem] font-extrabold", category === "" ? "text-white/80" : "text-[#64748B]")}>
                {allRows.length}
              </span>
            </button>
            {categories.filter((c) => (categoryCounts[c.value] || 0) > 0).map((c) => {
              const visual = categoryVisual(c.value);
              const active = category === c.value;
              return (
                <button
                  key={c.value}
                  type="button"
                  onClick={() => setCategory(active ? "" : c.value)}
                  aria-pressed={active}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[0.7rem] font-bold transition",
                    active ? "text-white shadow-sm" : "bg-white hover:shadow-sm",
                  )}
                  style={
                    active
                      ? { backgroundColor: visual.accent, borderColor: visual.accent }
                      : { backgroundColor: visual.soft, borderColor: visual.border, color: visual.ink }
                  }
                >
                  <visual.icon className="h-3.5 w-3.5" style={{ color: active ? "#FFFFFF" : visual.accent }} />
                  {c.label}
                  <span className={cn("text-[0.65rem] font-extrabold", active ? "text-white/85" : "text-[#64748B]")}>
                    {categoryCounts[c.value]}
                  </span>
                </button>
              );
            })}
            {(category || q) ? (
              <button
                type="button"
                onClick={() => {
                  setCategory("");
                  setQ("");
                }}
                className="ml-1 inline-flex items-center gap-1 rounded-full border border-[#E2E8F0] px-2.5 py-1 text-[0.7rem] font-bold text-[#64748B] transition hover:border-rose-300 hover:text-rose-600"
              >
                <X className="h-3 w-3" /> Clear Filters
              </button>
            ) : null}
          </div>

          <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_240px]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
              <input
                className="gp-input gp-input-icon-left"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search vendor name, code, phone..."
                aria-label="Search vendors"
              />
            </div>
            <VendorCategorySelect
              value={category}
              onChange={setCategory}
              categories={categories}
              allowAll
              allLabel="All Categories"
              ariaLabel="Filter vendors by category"
            />
          </div>
        </div>

        {loading ? (
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-3">
            <TableSkeleton rows={5} cols={7} />
          </div>
        ) : rows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-white px-4 py-10">
            <EmptyState title="No vendors found" message="Adjust the filters, or add your first vendor." />
            <div className="mt-3 flex justify-center">
              <button
                type="button"
                className="gp-btn gp-btn-primary"
                onClick={() => {
                  setForm(EMPTY_VENDOR);
                  setVendorRates([]);
                  setOpen(true);
                }}
              >
                <Plus className="h-4 w-4" /> Add Vendor
              </button>
            </div>
          </div>
        ) : (
          <div className="gp-table-wrap overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-sm">
            <table className="gp-table">
              <thead>
                <tr>
                  <th>Vendor</th>
                  <th>Category</th>
                  <th>Contact</th>
                  <th className="text-right">Bills</th>
                  <th className="text-right">Total Cost</th>
                  <th className="text-right">Paid</th>
                  <th className="text-right">Vendor Pabe</th>
                  <th className="text-right">Admin Pabe</th>
                  <th>Status</th>
                  <th className="no-print">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const vPayable = Number(r.vendorPayable ?? (r.outstandingBalance > 0 ? r.outstandingBalance : 0));
                  const aReceivable = Number(r.adminReceivable ?? (r.outstandingBalance < 0 ? Math.abs(r.outstandingBalance) : 0));
                  const opening = Number(r.openingBalance || 0);
                  return (
                  <tr key={r._id} className="transition-colors hover:bg-[#F8FAFC]">
                    <td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Link
                          href={`/travel/vendors/${r._id}`}
                          className="font-bold text-[#0284C7] hover:text-[#0EA5E9] hover:underline"
                        >
                          {r.name}
                        </Link>
                        {r.isSystem ? (
                          <span className="inline-flex items-center gap-0.5 rounded border border-[#38BDF8] bg-[#F0F9FF] px-1.5 py-0.5 text-[0.65rem] font-bold text-[#0284C7]">
                            <Lock className="h-2.5 w-2.5" /> SYSTEM
                          </span>
                        ) : null}
                      </div>
                      <p className="font-mono text-xs text-[#64748B]">
                        {r.vendorCode}
                        {opening !== 0
                          ? ` · Opening ${moneyTk(Math.abs(opening))} (${opening > 0 ? "Vendor Pabe" : "Admin Pabe"})`
                          : ""}
                      </p>
                    </td>
                    <td>
                      <VendorCategoryBadge category={r.category} compact />
                    </td>
                    <td>
                      <span className="font-semibold text-[#0F172A]">{r.phone || "—"}</span>
                      {r.contactPerson ? <p className="text-xs text-[#64748B]">{r.contactPerson}</p> : null}
                    </td>
                    <td className="gp-money text-right tabular-nums">{r.billCount}</td>
                    <td className="gp-money text-right tabular-nums">{moneyTk(r.totalBilled)}</td>
                    <td className="gp-money text-right tabular-nums text-emerald-700">{moneyTk(r.totalPaid)}</td>
                    <td
                      className={cn(
                        "gp-money text-right font-bold tabular-nums",
                        vPayable > 0 ? "text-rose-700" : "text-[#64748B]",
                      )}
                    >
                      {moneyTk(vPayable)}
                    </td>
                    <td
                      className={cn(
                        "gp-money text-right font-bold tabular-nums",
                        aReceivable > 0 ? "text-emerald-700" : "text-[#64748B]",
                      )}
                    >
                      {moneyTk(aReceivable)}
                      {Number(r.advanceBalance || 0) > 0 ? (
                        <p className="font-sans text-[10px] font-semibold text-emerald-700">
                          Adv: {moneyTk(Number(r.advanceBalance || 0))}
                        </p>
                      ) : null}
                    </td>
                    <td>
                      <TravelStatusBadge status={r.status} />
                    </td>
                    <td className="no-print">
                      <div className="flex items-center gap-1">
                        <Link href={`/travel/vendors/${r._id}`} className="gp-btn gp-btn-ghost" title="Vendor Ledger">
                          <Eye className="h-3.5 w-3.5" />
                        </Link>
                        <button
                          type="button"
                          className="gp-btn gp-btn-ghost"
                          title="Edit Vendor"
                          onClick={() => {
                            setVendorRates([]);
                            void fetch(`/api/travel/vendors/${r._id}/rates`).then(async (ratesRes) => {
                              const ratesJson = await ratesRes.json().catch(() => ({}));
                              if (!ratesRes.ok) return;
                              setVendorRates((ratesJson.data || []).map((rate: Record<string, unknown>) => ({
                                service: String(rate.service || "other"),
                                pricingType: String(rate.pricingType || "fixed"),
                                baseRate: String(rate.baseRate ?? ""),
                                fixedAmount: String(rate.fixedAmount ?? ""),
                                percentageCharge: String(rate.percentageCharge ?? ""),
                                percentageBasis: String(rate.percentageBasis || "net_selling"),
                                additionalFee: String(rate.additionalFee ?? ""),
                                feeIncludedInCost: Boolean(rate.feeIncludedInCost),
                                effectiveDate: rate.effectiveDate ? String(rate.effectiveDate).slice(0, 10) : "",
                                currency: String(rate.currency || "BDT"),
                                active: rate.active !== false,
                                notes: String(rate.notes || ""),
                              })));
                            });
                            const openingVal = Number(r.openingBalance || 0);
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
                              openingBalance: openingVal !== 0 ? String(Math.abs(openingVal)) : "",
                              openingBalanceType:
                                r.openingBalanceType ||
                                (openingVal < 0 ? "vendor_receivable" : "vendor_payable"),
                              openingBalanceDate: r.openingBalanceDate ? String(r.openingBalanceDate).slice(0, 10) : "",
                              openingBalanceRef: r.openingBalanceRef || "",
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
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <VendorModal
        open={open}
        title={form._id ? "Edit Vendor" : "Add Vendor"}
        subtitle={
          form._id
            ? `Update ${vendorCategoryLabel(form.category)} vendor details`
            : "Register an airlines, ticket, medical, hotel or transport vendor"
        }
        icon={form._id ? Pencil : Building2}
        accent={categoryVisual(form.category).accent}
        onClose={() => setOpen(false)}
        footer={
          <>
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button
              type="submit"
              form="vendor-form"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] px-3.5 py-2 text-xs font-extrabold text-white shadow-sm transition hover:bg-[#1E293B] disabled:opacity-60"
            >
              {saving ? "Saving..." : form._id ? "Update Vendor" : "Save Vendor"}
            </button>
          </>
        }
      >
        <form id="vendor-form" onSubmit={saveVendor} className="gp-form-grid">
          <Field label="Vendor Name *">
            <input
              className="gp-input"
              required
              disabled={form.isSystem}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. FlyLokal"
            />
          </Field>
          <Field label="Category *">
            <VendorCategorySelect
              value={form.category}
              onChange={(value) => setForm({ ...form, category: value })}
              categories={categories}
              creatable
              ariaLabel="Vendor category"
            />
          </Field>
          <Field label="Contact Person">
            <input
              className="gp-input"
              value={form.contactPerson}
              onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
            />
          </Field>
          <Field label="Phone">
            <input
              className="gp-input"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
          </Field>
          <Field label="Country">
            <input
              className="gp-input"
              value={form.country}
              onChange={(e) => setForm({ ...form, country: e.target.value })}
            />
          </Field>
          <Field label="Payment Terms">
            <input
              className="gp-input"
              value={form.paymentTerms}
              onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })}
              placeholder="e.g. Net 7 days"
            />
          </Field>
          <Field label="Address" className="sm:col-span-2">
            <input
              className="gp-input"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
            />
          </Field>
          <Field label="Status">
            <select
              className="gp-input"
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value })}
            >
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </Field>
          <Field label="Notes">
            <input
              className="gp-input"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </Field>
          <div className="sm:col-span-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 space-y-2.5">
            <div>
              <p className="text-xs font-extrabold uppercase tracking-wider text-[#0F172A]">
                Opening Balance (Optional)
              </p>
              <p className="text-[11px] text-[#64748B]">
                Record any previous balance — either how much the Vendor will get from Admin (Payable) or how much Admin will get from Vendor (Receivable).
              </p>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Opening Balance Type">
                <select
                  className="gp-input"
                  value={form.openingBalanceType}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      openingBalanceType: e.target.value as "vendor_payable" | "vendor_receivable",
                    })
                  }
                >
                  <option value="vendor_payable">Vendor Pabe (Admin Owes Vendor)</option>
                  <option value="vendor_receivable">Admin Pabe (Vendor Owes Admin)</option>
                </select>
              </Field>
              <Field label="Opening Amount (BDT)">
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  className="gp-input"
                  placeholder="0"
                  value={form.openingBalance}
                  onChange={(e) => setForm({ ...form, openingBalance: e.target.value })}
                />
              </Field>
              <Field label="Effective Date">
                <input
                  type="date"
                  className="gp-input"
                  value={form.openingBalanceDate}
                  onChange={(e) => setForm({ ...form, openingBalanceDate: e.target.value })}
                />
              </Field>
              <Field label="Opening Reference">
                <input
                  className="gp-input"
                  placeholder="e.g. Prev Khata / Advance"
                  value={form.openingBalanceRef}
                  onChange={(e) => setForm({ ...form, openingBalanceRef: e.target.value })}
                />
              </Field>
            </div>
          </div>
          <VendorRatesEditor rates={vendorRates} onChange={setVendorRates} />
        </form>
      </VendorModal>
    </div>
  );
}
