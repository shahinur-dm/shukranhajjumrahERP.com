"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { Field } from "@/components/ui";
import { moneyTk } from "@/components/travel/TravelUI";

type CostRow = {
  _id: string;
  service: string;
  estimatedCost: number;
  actualCost: number | null;
  additionalFee: number;
  totalDirectCost: number;
  costStatus: string;
  paymentStatus: string;
  vendorId?: { name?: string } | null;
  vendorBillId?: { billNo?: string; outstandingAmount?: number } | null;
};

type VendorOption = { _id: string; name: string; category: string };

export function ServiceCostPanel({ passengerId }: { passengerId: string }) {
  const [rows, setRows] = useState<CostRow[]>([]);
  const [vendors, setVendors] = useState<VendorOption[]>([]);
  const [vendorQuery, setVendorQuery] = useState("");
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    service: "medical",
    vendorId: "",
    estimatedCost: "",
    actualCost: "",
    additionalFee: "",
    feeIncludedInCost: false,
    createBill: true,
    notes: "",
  });

  const load = useCallback(async () => {
    const [costRes, vendorRes] = await Promise.all([
      fetch(`/api/travel/passengers/${passengerId}/service-costs`),
      fetch("/api/travel/vendors"),
    ]);
    const costJson = await costRes.json();
    const vendorJson = await vendorRes.json();
    if (costRes.ok) setRows(costJson.data || []);
    if (vendorRes.ok) setVendors(vendorJson.data || []);
  }, [passengerId]);

  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function lookupRate(vendorId: string, service: string) {
    if (!vendorId) return;
    const res = await fetch(`/api/travel/vendors/${vendorId}/rates?service=${encodeURIComponent(service)}`);
    const json = await res.json();
    if (res.ok && json.data) {
      setForm((prev) => ({
        ...prev,
        estimatedCost: String(json.data.baseVendorCost ?? prev.estimatedCost),
        additionalFee: String(json.data.additionalVendorFee ?? prev.additionalFee),
        feeIncludedInCost: Boolean(json.data.feeAlreadyIncluded),
      }));
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setError("");
    const res = await fetch(`/api/travel/passengers/${passengerId}/service-costs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        estimatedCost: form.estimatedCost === "" ? undefined : Number(form.estimatedCost),
        actualCost: form.actualCost === "" ? null : Number(form.actualCost),
        additionalFee: Number(form.additionalFee || 0),
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.message || json.error || "Could not save service cost");
      return;
    }
    setForm((prev) => ({ ...prev, actualCost: "", notes: "" }));
    await load();
  }

  const filteredVendors = vendors.filter((vendor) => vendor.name.toLowerCase().includes(vendorQuery.trim().toLowerCase()));

  return (
    <div className="space-y-2 border-t border-[#E2E8F0] pt-3">
      <h3 className="font-bold text-[#0F172A]">Financial Details</h3>
      <p className="text-xs text-[#64748B]">Operational completion is separate from payment. A missing actual cost stays Missing and is not treated as zero.</p>
      {error ? <p className="text-xs font-bold text-rose-700">{error}</p> : null}
      <form onSubmit={save} className="grid gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 sm:grid-cols-3">
        <Field label="Service">
          <select className="gp-input" value={form.service} onChange={(e) => { setForm({ ...form, service: e.target.value }); void lookupRate(form.vendorId, e.target.value); }}>
            {["medical", "ttc", "finger", "clearance", "air_ticket", "visa", "other"].map((service) => <option key={service} value={service}>{service.replace("_", " ")}</option>)}
          </select>
        </Field>
        <Field label="Search vendor">
          <input className="gp-input" value={vendorQuery} onChange={(e) => setVendorQuery(e.target.value)} placeholder="Vendor name" />
        </Field>
        <Field label="Vendor">
          <select className="gp-input" value={form.vendorId} onChange={(e) => { setForm({ ...form, vendorId: e.target.value }); void lookupRate(e.target.value, form.service); }}>
            <option value="">Select vendor</option>
            {filteredVendors.map((vendor) => <option key={vendor._id} value={vendor._id}>{vendor.name}</option>)}
          </select>
        </Field>
        <Field label="Estimated cost"><input className="gp-input" type="number" min="0" step="0.01" value={form.estimatedCost} onChange={(e) => setForm({ ...form, estimatedCost: e.target.value })} /></Field>
        <Field label="Actual cost"><input className="gp-input" type="number" min="0" step="0.01" value={form.actualCost} onChange={(e) => setForm({ ...form, actualCost: e.target.value })} placeholder="Leave blank if unverified" /></Field>
        <Field label="Additional fee"><input className="gp-input" type="number" min="0" step="0.01" value={form.additionalFee} onChange={(e) => setForm({ ...form, additionalFee: e.target.value })} /></Field>
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={form.feeIncludedInCost} onChange={(e) => setForm({ ...form, feeIncludedInCost: e.target.checked })} /> Fee included in cost</label>
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={form.createBill} onChange={(e) => setForm({ ...form, createBill: e.target.checked })} /> Create linked vendor bill</label>
        <Field label="Notes"><input className="gp-input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
        <div className="sm:col-span-3 flex justify-end"><button type="submit" className="gp-btn gp-btn-primary text-xs">Save service cost</button></div>
      </form>
      <div className="gp-table-wrap">
        <table className="gp-table">
          <thead><tr><th>Service</th><th>Vendor</th><th>Estimated</th><th>Actual</th><th>Total</th><th>Cost status</th><th>Payment</th><th>Bill</th></tr></thead>
          <tbody>
            {rows.length === 0 ? <tr><td colSpan={8} className="text-xs text-[#64748B]">No service costs recorded.</td></tr> : rows.map((row) => (
              <tr key={row._id}>
                <td className="text-xs capitalize">{row.service.replace("_", " ")}</td>
                <td className="text-xs">{row.vendorId?.name || "—"}</td>
                <td className="gp-money text-xs">{moneyTk(row.estimatedCost)}</td>
                <td className="gp-money text-xs">{row.actualCost == null ? "Missing" : moneyTk(row.actualCost)}</td>
                <td className="gp-money text-xs">{moneyTk(row.totalDirectCost)}</td>
                <td className="text-xs uppercase">{row.costStatus}</td>
                <td className="text-xs uppercase">{row.paymentStatus}</td>
                <td className="text-xs">{row.vendorBillId?.billNo || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
