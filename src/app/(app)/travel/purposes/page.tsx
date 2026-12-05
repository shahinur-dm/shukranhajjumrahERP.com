"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useLocale } from "next-intl";
import { Cpu, Lock, Pencil, Plus, Power, Trash2 } from "lucide-react";
import { AlertBanner, Field, Modal, PageHeader, TableSkeleton } from "@/components/ui";
import { TravelStatusBadge } from "@/components/travel/TravelUI";

type FormFieldDef = {
  key: string;
  label: string;
  labelBn?: string;
  type: "text" | "number" | "date" | "select" | "textarea";
  required?: boolean;
};

type PurposeRow = {
  _id: string;
  code: string;
  name: string;
  nameBn?: string;
  category: string;
  description?: string;
  isActive: boolean;
  isSystem: boolean;
  usageCount: number;
  formFields: FormFieldDef[];
};

type ZkStatus = {
  configured: boolean;
  enabled: boolean;
  host: string;
  port: number;
  deviceId: string;
  hasCommKey: boolean;
  lastSyncAt: string | null;
  lastStatus: string;
  hardwareSyncState: string;
  protocolNotes: string;
  probe?: { reachable: boolean; latencyMs: number | null; message: string };
};

export default function WorkPurposesPage() {
  const locale = useLocale();
  const bn = locale === "bn";

  const [rows, setRows] = useState<PurposeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    _id: "",
    name: "",
    nameBn: "",
    category: "other",
    description: "",
    isActive: true,
    formFields: [{ key: "reference", label: "Service Reference", type: "text" as FormFieldDef["type"], required: false }],
  });

  // Age thresholds & ZKTeco adapter config
  const [ageCfg, setAgeCfg] = useState({ adultMinAge: 12, childMinAge: 2, agePolicyNote: "" });
  const [zk, setZk] = useState<ZkStatus | null>(null);
  const [zkForm, setZkForm] = useState({ host: "", port: "4370", deviceId: "", commKey: "", enabled: false });
  const [zkBusy, setZkBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, sRes, zRes] = await Promise.all([
        fetch("/api/travel/purposes"),
        fetch("/api/travel/settings"),
        fetch("/api/travel/zkteco"),
      ]);
      const pJson = await pRes.json();
      if (pRes.ok) setRows(pJson.data || []);
      if (sRes.ok) {
        const s = (await sRes.json()).data;
        if (s) setAgeCfg({ adultMinAge: s.adultMinAge ?? 12, childMinAge: s.childMinAge ?? 2, agePolicyNote: s.agePolicyNote || "" });
      }
      if (zRes.ok) {
        const z = (await zRes.json()).data as ZkStatus;
        setZk(z);
        setZkForm({ host: z.host || "", port: String(z.port || 4370), deviceId: z.deviceId || "", commKey: "", enabled: z.enabled });
      }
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

  async function savePurpose(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const isEdit = Boolean(form._id);
      const res = await fetch(isEdit ? `/api/travel/purposes/${form._id}` : "/api/travel/purposes", {
        method: isEdit ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Save failed");
      setOpen(false);
      setBanner({ tone: "success", message: isEdit ? "Purpose updated" : "Purpose created (available immediately in Dynamic Invoices)" });
      await load();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Error" });
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(row: PurposeRow) {
    const res = await fetch(`/api/travel/purposes/${row._id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !row.isActive }),
    });
    if (res.ok) {
      setBanner({ tone: "success", message: `"${row.name}" ${!row.isActive ? "activated" : "deactivated"}` });
      await load();
    }
  }

  async function deletePurpose(row: PurposeRow) {
    const res = await fetch(`/api/travel/purposes/${row._id}`, { method: "DELETE" });
    const json = await res.json();
    if (!res.ok) {
      setBanner({ tone: "error", message: json.message || json.error || "Cannot delete" });
      return;
    }
    setBanner({ tone: "success", message: `Deleted "${row.name}"` });
    await load();
  }

  async function saveAgeSettings(e: FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/travel/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(ageCfg),
    });
    const json = await res.json();
    if (!res.ok) {
      setBanner({ tone: "error", message: json.message || json.error || "Failed" });
      return;
    }
    setBanner({ tone: "success", message: "Age category policy saved." });
  }

  async function runZkAction(action: "save" | "probe") {
    setZkBusy(true);
    try {
      const res = await fetch("/api/travel/zkteco", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...zkForm, port: Number(zkForm.port || 4370) }),
      });
      const json = await res.json();
      if (res.ok) {
        setZk(json.data);
        setBanner({
          tone: "success",
          message: action === "probe" ? json.data?.probe?.message || "Probe complete" : "ZKTeco settings saved",
        });
      }
    } finally {
      setZkBusy(false);
    }
  }

  return (
    <div className="gp-desk">
      <PageHeader
        kicker={bn ? "শুকরান হজ্ব ওমরাহ · মডিউল ৪" : "Shukran Hajj Umrah · Module 4"}
        title={bn ? "ওয়ার্ক লিস্ট ও পারপাস মাস্টার" : "Work List & Purpose Master"}
        subtitle="Database-driven service purposes, dynamic invoice field schemas, age category thresholds, and ZKTeco adapter."
        actions={
          <button
            type="button"
            className="gp-btn gp-btn-primary"
            onClick={() => {
              setForm({
                _id: "",
                name: "",
                nameBn: "",
                category: "other",
                description: "",
                isActive: true,
                formFields: [{ key: "serviceNote", label: "Service Note", type: "text", required: false }],
              });
              setOpen(true);
            }}
          >
            <Plus className="h-4 w-4" /> New Purpose
          </button>
        }
      />

      {banner ? <AlertBanner tone={banner.tone} message={banner.message} onClose={() => setBanner(null)} /> : null}

      {loading ? (
        <TableSkeleton rows={6} cols={6} />
      ) : (
        <div className="gp-table-wrap">
          <table className="gp-table">
            <thead>
              <tr>
                <th>Purpose</th>
                <th>Code</th>
                <th>Category</th>
                <th>Configured Fields</th>
                <th>Invoices Used</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r._id}>
                  <td>
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-[#30251B]">{r.name}</span>
                      {r.isSystem ? (
                        <span className="inline-flex items-center gap-0.5 rounded bg-[#F5EFE5] border border-[#E5C58B] px-1.5 py-0.5 text-[0.65rem] font-bold text-[#8C6318]">
                          <Lock className="h-2.5 w-2.5" /> DEFAULT
                        </span>
                      ) : null}
                    </div>
                    {r.description ? <p className="text-xs text-[#756F67]">{r.description}</p> : null}
                  </td>
                  <td className="font-mono text-xs">{r.code}</td>
                  <td className="capitalize">{r.category}</td>
                  <td>
                    <div className="flex flex-wrap gap-1">
                      {(r.formFields || []).slice(0, 4).map((f) => (
                        <span key={f.key} className="rounded bg-[#F8F7F4] border border-[#E9E1D5] px-1.5 py-0.5 text-[0.68rem] font-semibold">
                          {f.label}
                        </span>
                      ))}
                      {(r.formFields || []).length > 4 ? <span className="text-xs text-[#756F67]">+{r.formFields.length - 4}</span> : null}
                    </div>
                  </td>
                  <td className="gp-money">{r.usageCount}</td>
                  <td><TravelStatusBadge status={r.isActive ? "active" : "inactive"} label={r.isActive ? "Active" : "Inactive"} /></td>
                  <td>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        className="gp-btn gp-btn-ghost"
                        onClick={() => {
                          setForm({
                            _id: r._id,
                            name: r.name,
                            nameBn: r.nameBn || "",
                            category: r.category,
                            description: r.description || "",
                            isActive: r.isActive,
                            formFields: r.formFields?.length
                              ? r.formFields.map((f) => ({ ...f, required: Boolean(f.required) }))
                              : [],
                          });
                          setOpen(true);
                        }}
                        title="Edit"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" className="gp-btn gp-btn-ghost" onClick={() => void toggleActive(r)} title="Activate / Deactivate">
                        <Power className="h-3.5 w-3.5" />
                      </button>
                      {!r.isSystem && r.usageCount === 0 ? (
                        <button type="button" className="gp-btn gp-btn-danger" onClick={() => void deletePurpose(r)} title="Delete">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <form onSubmit={saveAgeSettings} className="dash-panel space-y-3">
          <h2 className="font-bold text-[#30251B]">Configurable Age Category Policy (Module 1)</h2>
          <p className="text-xs text-[#756F67]">
            Admin-configurable age boundaries for Passenger Adult / Child / Infant automatic categorization.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Infant Max / Child Min Age (Years)">
              <input type="number" min="0" className="gp-input" value={ageCfg.childMinAge} onChange={(e) => setAgeCfg({ ...ageCfg, childMinAge: Number(e.target.value) })} />
            </Field>
            <Field label="Adult Min Age (Years)">
              <input type="number" min="1" className="gp-input" value={ageCfg.adultMinAge} onChange={(e) => setAgeCfg({ ...ageCfg, adultMinAge: Number(e.target.value) })} />
            </Field>
          </div>
          <Field label="Policy Note">
            <input className="gp-input" value={ageCfg.agePolicyNote} onChange={(e) => setAgeCfg({ ...ageCfg, agePolicyNote: e.target.value })} />
          </Field>
          <button type="submit" className="gp-btn gp-btn-primary">Save Age Policy</button>
        </form>

        <div className="dash-panel space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-[#30251B] flex items-center gap-2"><Cpu className="h-4 w-4 text-[#C99536]" /> ZKTeco Device Integration Adapter</h2>
            <TravelStatusBadge status={zk?.configured ? "in_progress" : "pending"} label={zk?.hardwareSyncState || "Pending Hardware"} />
          </div>
          <p className="text-xs text-[#756F67]">
            {zk?.protocolNotes || "Isolated from HR & Payroll. Real device sync remains pending until hardware credentials and LAN reachability are verified."}
          </p>
          <div className="grid gap-2 sm:grid-cols-3">
            <Field label="Device IP / Host"><input className="gp-input" value={zkForm.host} onChange={(e) => setZkForm({ ...zkForm, host: e.target.value })} placeholder="192.168.1.201" /></Field>
            <Field label="TCP Port"><input className="gp-input" value={zkForm.port} onChange={(e) => setZkForm({ ...zkForm, port: e.target.value })} /></Field>
            <Field label="Device ID"><input className="gp-input" value={zkForm.deviceId} onChange={(e) => setZkForm({ ...zkForm, deviceId: e.target.value })} placeholder="ZK-01" /></Field>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={zkBusy} className="gp-btn gp-btn-ghost" onClick={() => void runZkAction("save")}>Save Config</button>
            <button type="button" disabled={zkBusy} className="gp-btn gp-btn-primary" onClick={() => void runZkAction("probe")}>Test TCP Connectivity</button>
          </div>
        </div>
      </div>

      <Modal open={open} title={form._id ? "Edit Work Purpose" : "Create Dynamic Work Purpose"} onClose={() => setOpen(false)} wide scrollBody>
        <form onSubmit={savePurpose} className="space-y-3">
          <div className="gp-form-grid">
            <Field label="Purpose Name *"><input className="gp-input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Bengali Name"><input className="gp-input" value={form.nameBn} onChange={(e) => setForm({ ...form, nameBn: e.target.value })} /></Field>
            <Field label="Category">
              <select className="gp-input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                <option value="travel">Travel</option>
                <option value="pilgrimage">Pilgrimage</option>
                <option value="processing">Processing</option>
                <option value="hospitality">Hospitality</option>
                <option value="other">Other</option>
              </select>
            </Field>
            <Field label="Description"><input className="gp-input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
          </div>

          <div className="rounded-xl border border-[#E9E1D5] bg-[#F8F7F4] p-3 space-y-2">
            <div className="flex items-center justify-between">
              <b className="text-xs uppercase text-[#30251B]">Dynamic Service Fields (No Code Change Needed)</b>
              <button
                type="button"
                className="gp-btn gp-btn-ghost text-xs"
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    formFields: [...prev.formFields, { key: `field_${prev.formFields.length + 1}`, label: "New Field", type: "text", required: false }],
                  }))
                }
              >
                <Plus className="h-3.5 w-3.5" /> Add Field
              </button>
            </div>
            {form.formFields.map((ff, idx) => (
              <div key={idx} className="grid gap-2 sm:grid-cols-4 items-center">
                <input
                  className="gp-input text-xs"
                  placeholder="Field key"
                  value={ff.key}
                  onChange={(e) => {
                    const next = [...form.formFields];
                    next[idx] = { ...next[idx], key: e.target.value.replace(/[^a-zA-Z0-9_]/g, "") };
                    setForm({ ...form, formFields: next });
                  }}
                />
                <input
                  className="gp-input text-xs"
                  placeholder="Field label"
                  value={ff.label}
                  onChange={(e) => {
                    const next = [...form.formFields];
                    next[idx] = { ...next[idx], label: e.target.value };
                    setForm({ ...form, formFields: next });
                  }}
                />
                <select
                  className="gp-input text-xs"
                  value={ff.type}
                  onChange={(e) => {
                    const next = [...form.formFields];
                    next[idx] = { ...next[idx], type: e.target.value as FormFieldDef["type"] };
                    setForm({ ...form, formFields: next });
                  }}
                >
                  <option value="text">Text</option>
                  <option value="number">Number</option>
                  <option value="date">Date</option>
                  <option value="textarea">Textarea</option>
                </select>
                <button
                  type="button"
                  className="gp-btn gp-btn-danger text-xs"
                  onClick={() => setForm({ ...form, formFields: form.formFields.filter((_, i) => i !== idx) })}
                >
                  Remove
                </button>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" disabled={saving} className="gp-btn gp-btn-primary">{saving ? "Saving..." : "Save Purpose"}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
