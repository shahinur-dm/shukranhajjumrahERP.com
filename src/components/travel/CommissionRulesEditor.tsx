"use client";

export type CommissionRuleForm = {
  service: string;
  packageName: string;
  commissionType: "percentage" | "fixed";
  commissionValue: string;
  calculationBasis: "net_selling" | "gross_selling" | "service_line";
  effectiveDate: string;
  active: boolean;
  additive: boolean;
  notes: string;
};

export const EMPTY_COMMISSION_RULE: CommissionRuleForm = {
  service: "hajj",
  packageName: "",
  commissionType: "percentage",
  commissionValue: "",
  calculationBasis: "net_selling",
  effectiveDate: new Date().toISOString().slice(0, 10),
  active: true,
  additive: false,
  notes: "",
};

const SERVICES = [
  ["hajj", "Hajj"],
  ["umrah", "Umrah"],
  ["air_ticket", "Air Ticket"],
  ["medical", "Medical"],
  ["ttc", "TTC"],
  ["finger", "Finger"],
  ["clearance", "Clearance"],
  ["visa", "Visa Processing"],
  ["visit_visa", "Visit Visa"],
  ["other", "Other"],
] as const;

export function CommissionRulesEditor({
  rules,
  onChange,
}: {
  rules: CommissionRuleForm[];
  onChange: (rules: CommissionRuleForm[]) => void;
}) {
  function update(index: number, patch: Partial<CommissionRuleForm>) {
    onChange(rules.map((rule, i) => (i === index ? { ...rule, ...patch } : rule)));
  }
  return (
    <div className="sm:col-span-3 space-y-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-wider text-[#0F172A]">Commission Settings</p>
          <p className="text-[11px] text-[#64748B]">Rules are snapshotted on each booking. Editing a rule does not change historical commissions. Direct and walk-in clients stay at zero.</p>
        </div>
        <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => onChange([...rules, { ...EMPTY_COMMISSION_RULE }])}>
          Add rule
        </button>
      </div>
      {rules.length === 0 ? <p className="text-xs text-[#64748B]">No commission rules yet.</p> : null}
      {rules.map((rule, index) => (
        <div key={index} className="grid gap-2 rounded-lg border border-[#E2E8F0] bg-white p-2 sm:grid-cols-4">
          <select className="gp-input" value={rule.service} onChange={(e) => update(index, { service: e.target.value })}>
            {SERVICES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <input className="gp-input" placeholder="Optional package" value={rule.packageName} onChange={(e) => update(index, { packageName: e.target.value })} />
          <select className="gp-input" value={rule.commissionType} onChange={(e) => update(index, { commissionType: e.target.value as "percentage" | "fixed" })}>
            <option value="percentage">Percentage</option>
            <option value="fixed">Fixed amount</option>
          </select>
          <input className="gp-input" type="number" min="0" step="0.01" placeholder={rule.commissionType === "percentage" ? "Percent" : "BDT"} value={rule.commissionValue} onChange={(e) => update(index, { commissionValue: e.target.value })} />
          <select className="gp-input" value={rule.calculationBasis} onChange={(e) => update(index, { calculationBasis: e.target.value as CommissionRuleForm["calculationBasis"] })}>
            <option value="net_selling">Net selling after discount</option>
            <option value="gross_selling">Gross selling amount</option>
            <option value="service_line">Approved service-line amount</option>
          </select>
          <input className="gp-input" type="date" value={rule.effectiveDate} onChange={(e) => update(index, { effectiveDate: e.target.value })} />
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={rule.active} onChange={(e) => update(index, { active: e.target.checked })} /> Active</label>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={rule.additive} onChange={(e) => update(index, { additive: e.target.checked })} /> Additive</label>
          <input className="gp-input sm:col-span-3" placeholder="Notes" value={rule.notes} onChange={(e) => update(index, { notes: e.target.value })} />
          <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => onChange(rules.filter((_, i) => i !== index))}>Remove</button>
        </div>
      ))}
    </div>
  );
}
