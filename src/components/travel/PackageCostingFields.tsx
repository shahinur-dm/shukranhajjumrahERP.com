"use client";

export type CostComponentForm = {
  key: string;
  label: string;
  amount: string;
  basis: "per_passenger" | "group" | "quantity" | "room_night";
  quantity: string;
};

const DEFAULTS: Array<[string, string]> = [
  ["air_ticket", "Air Ticket"],
  ["visa", "Visa"],
  ["medical", "Medical"],
  ["ttc", "TTC"],
  ["finger", "Finger"],
  ["clearance", "Clearance"],
  ["hotel", "Hotel"],
  ["transportation", "Transportation"],
  ["food", "Food"],
  ["government", "Government / registration"],
  ["vendor_fee", "Additional vendor charges"],
  ["other", "Other direct expenses"],
];

export function emptyCostComponents(): CostComponentForm[] {
  return DEFAULTS.map(([key, label]) => ({ key, label, amount: "", basis: "per_passenger", quantity: "1" }));
}

export function costComponentsPayload(rows: CostComponentForm[]) {
  return rows
    .filter((row) => Number(row.amount || 0) > 0)
    .map((row) => ({
      key: row.key,
      label: row.label,
      amount: Number(row.amount || 0),
      basis: row.basis,
      quantity: Number(row.quantity || 1),
    }));
}

export function PackageCostingFields({
  rows,
  onChange,
}: {
  rows: CostComponentForm[];
  onChange: (rows: CostComponentForm[]) => void;
}) {
  return (
    <div className="sm:col-span-2 space-y-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
      <p className="text-xs font-extrabold uppercase tracking-wider text-[#0F172A]">Package Costing</p>
      <p className="text-[11px] text-[#64748B]">Estimated costs stay off the General Ledger until an actual vendor bill is recorded. Later edits do not change bookings already snapshotted.</p>
      <div className="grid gap-2">
        {rows.map((row, index) => (
          <div key={row.key} className="grid gap-2 sm:grid-cols-4">
            <span className="self-center text-xs font-bold text-[#334155]">{row.label}</span>
            <input className="gp-input" type="number" min="0" step="0.01" placeholder="Amount" value={row.amount} onChange={(e) => onChange(rows.map((item, i) => i === index ? { ...item, amount: e.target.value } : item))} />
            <select className="gp-input" value={row.basis} onChange={(e) => onChange(rows.map((item, i) => i === index ? { ...item, basis: e.target.value as CostComponentForm["basis"] } : item))}>
              <option value="per_passenger">Per passenger</option>
              <option value="group">Group</option>
              <option value="quantity">Quantity</option>
              <option value="room_night">Room / night</option>
            </select>
            <input className="gp-input" type="number" min="0" step="0.01" value={row.quantity} onChange={(e) => onChange(rows.map((item, i) => i === index ? { ...item, quantity: e.target.value } : item))} />
          </div>
        ))}
      </div>
    </div>
  );
}
