"use client";

export type VendorRateForm = {
  service: string;
  pricingType: string;
  baseRate: string;
  fixedAmount: string;
  percentageCharge: string;
  percentageBasis: string;
  additionalFee: string;
  feeIncludedInCost: boolean;
  effectiveDate: string;
  currency: string;
  active: boolean;
  notes: string;
};

export const EMPTY_VENDOR_RATE: VendorRateForm = {
  service: "medical",
  pricingType: "per_passenger",
  baseRate: "",
  fixedAmount: "",
  percentageCharge: "",
  percentageBasis: "net_selling",
  additionalFee: "",
  feeIncludedInCost: false,
  effectiveDate: new Date().toISOString().slice(0, 10),
  currency: "BDT",
  active: true,
  notes: "",
};

export function VendorRatesEditor({
  rates,
  onChange,
}: {
  rates: VendorRateForm[];
  onChange: (rates: VendorRateForm[]) => void;
}) {
  function update(index: number, patch: Partial<VendorRateForm>) {
    onChange(rates.map((rate, i) => (i === index ? { ...rate, ...patch } : rate)));
  }
  return (
    <div className="sm:col-span-2 space-y-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-wider text-[#0F172A]">Service Rates and Fees</p>
          <p className="text-[11px] text-[#64748B]">Vendor cost is separate from agent commission. A fee marked included is not added again to the bill.</p>
        </div>
        <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => onChange([...rates, { ...EMPTY_VENDOR_RATE }])}>Add rate</button>
      </div>
      {rates.map((rate, index) => (
        <div key={index} className="grid gap-2 rounded-lg border border-[#E2E8F0] bg-white p-2 sm:grid-cols-4">
          <select className="gp-input" value={rate.service} onChange={(e) => update(index, { service: e.target.value })}>
            {["medical", "ttc", "finger", "clearance", "air_ticket", "visa", "hotel", "transport", "other"].map((service) => (
              <option key={service} value={service}>{service.replace("_", " ")}</option>
            ))}
          </select>
          <select className="gp-input" value={rate.pricingType} onChange={(e) => update(index, { pricingType: e.target.value })}>
            <option value="fixed">Fixed</option>
            <option value="per_passenger">Per passenger</option>
            <option value="per_room_night">Per room / night</option>
            <option value="group">Group</option>
            <option value="percentage">Percentage</option>
          </select>
          <input className="gp-input" type="number" min="0" step="0.01" placeholder="Base rate" value={rate.baseRate} onChange={(e) => update(index, { baseRate: e.target.value })} />
          <input className="gp-input" type="number" min="0" step="0.01" placeholder="Fixed amount" value={rate.fixedAmount} onChange={(e) => update(index, { fixedAmount: e.target.value })} />
          <input className="gp-input" type="number" min="0" max="100" step="0.01" placeholder="Percentage" value={rate.percentageCharge} onChange={(e) => update(index, { percentageCharge: e.target.value })} />
          <input className="gp-input" type="number" min="0" step="0.01" placeholder="Additional fee" value={rate.additionalFee} onChange={(e) => update(index, { additionalFee: e.target.value })} />
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={rate.feeIncludedInCost} onChange={(e) => update(index, { feeIncludedInCost: e.target.checked })} /> Fee included in cost</label>
          <input className="gp-input" type="date" value={rate.effectiveDate} onChange={(e) => update(index, { effectiveDate: e.target.value })} />
          <input className="gp-input" value={rate.currency} onChange={(e) => update(index, { currency: e.target.value })} />
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={rate.active} onChange={(e) => update(index, { active: e.target.checked })} /> Active</label>
          <input className="gp-input sm:col-span-3" placeholder="Notes" value={rate.notes} onChange={(e) => update(index, { notes: e.target.value })} />
          <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => onChange(rates.filter((_, i) => i !== index))}>Remove</button>
        </div>
      ))}
    </div>
  );
}
