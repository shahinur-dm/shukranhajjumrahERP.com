"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Banknote,
  CheckCircle2,
  MessageCircle,
  Phone,
  Printer,
  Sparkles,
  Wallet,
} from "lucide-react";
import { EmptyState, Field } from "@/components/ui";
import { ClientAvatar, ClientPhotoPicker } from "@/components/crm/ClientAvatar";
import { EmployeeDocsFields, type EmployeeDocsValue } from "@/components/EmployeeDocsFields";
import { HrNavRibbon } from "@/components/hr/HrNavRibbon";
import { buildTelUrl, buildWhatsAppUrl } from "@/lib/crm-contact-links";
import { docsCount, EMPLOYEE_WORK_TYPES, workSpecialistLabel } from "@/lib/employee-profile";
import { computePayrollTotals, formatTk, snapshotFromEmployee } from "@/lib/payroll";
import { cn, formatBDT, formatDateBD } from "@/lib/utils";

type Employee = {
  _id: string;
  name: string;
  nameBn?: string;
  mobile?: string;
  whatsapp?: string;
  email?: string;
  address?: string;
  designation?: string;
  department?: string;
  basicSalary?: number;
  houseRent?: number;
  medical?: number;
  conveyance?: number;
  incentive?: number;
  campaign?: number;
  yearlyCollection?: number;
  joinDate?: string;
  nid?: string;
  fatherName?: string;
  motherName?: string;
  dateOfBirth?: string;
  gender?: string;
  bloodGroup?: string;
  presentAddress?: string;
  permanentAddress?: string;
  emergencyName?: string;
  emergencyPhone?: string;
  bankName?: string;
  bankAccount?: string;
  workType?: string;
  speciality?: string;
  avatarUrl?: string;
  nidFrontUrl?: string;
  nidBackUrl?: string;
  certificates?: { title?: string; url: string; at?: string }[];
};

type Slip = {
  _id: string;
  slipNo: string;
  periodKey?: string;
  periodLabel?: string;
  netPay: number;
  status: string;
  paidAt?: string;
  createdAt?: string;
};

export default function EmployeeSalaryPage() {
  const { id } = useParams<{ id: string }>();
  const [emp, setEmp] = useState<Employee | null>(null);
  const [slips, setSlips] = useState<Slip[]>([]);
  const [leaveUsed, setLeaveUsed] = useState<Record<string, number>>({});
  const [leaveQuotas, setLeaveQuotas] = useState<Record<string, number>>({ casual: 10, sick: 14, annual: 15 });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [grossSplitTarget, setGrossSplitTarget] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [form, setForm] = useState({
    name: "",
    mobile: "",
    whatsapp: "",
    email: "",
    address: "",
    designation: "",
    department: "",
    basicSalary: "0",
    houseRent: "0",
    medical: "0",
    conveyance: "0",
    incentive: "0",
    campaign: "0",
    yearlyCollection: "0",
    nid: "",
    fatherName: "",
    motherName: "",
    dateOfBirth: "",
    gender: "male",
    bloodGroup: "",
    presentAddress: "",
    permanentAddress: "",
    emergencyName: "",
    emergencyPhone: "",
    bankName: "",
    bankAccount: "",
    joinDate: "",
    workType: "office",
    speciality: "",
  });
  const [docs, setDocs] = useState<EmployeeDocsValue>({ nidFrontUrl: "", nidBackUrl: "", certificates: [] });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [c, p, l] = await Promise.all([
        fetch(`/api/contacts/${id}`).then((r) => r.json()),
        fetch(`/api/payslips?employeeId=${id}&limit=200`).then((r) => r.json()),
        fetch(`/api/hr/leaves?employeeId=${id}`).then((r) => r.json()).catch(() => ({})),
      ]);
      if (c.error) throw new Error(c.error);
      setEmp(c.data);
      setAvatarUrl(c.data?.avatarUrl || "");
      setForm({
        name: c.data?.name || "",
        mobile: c.data?.mobile || "",
        whatsapp: c.data?.whatsapp || c.data?.mobile || "",
        email: c.data?.email || "",
        address: c.data?.address || "",
        designation: c.data?.designation || "",
        department: c.data?.department || "",
        basicSalary: String(c.data?.basicSalary ?? 0),
        houseRent: String(c.data?.houseRent ?? 0),
        medical: String(c.data?.medical ?? 0),
        conveyance: String(c.data?.conveyance ?? 0),
        incentive: String(c.data?.incentive ?? 0),
        campaign: String(c.data?.campaign ?? 0),
        yearlyCollection: String(c.data?.yearlyCollection ?? 0),
        nid: c.data?.nid || "",
        fatherName: c.data?.fatherName || "",
        motherName: c.data?.motherName || "",
        dateOfBirth: c.data?.dateOfBirth ? String(c.data.dateOfBirth).slice(0, 10) : "",
        gender: c.data?.gender || "male",
        bloodGroup: c.data?.bloodGroup || "",
        presentAddress: c.data?.presentAddress || "",
        permanentAddress: c.data?.permanentAddress || "",
        emergencyName: c.data?.emergencyName || "",
        emergencyPhone: c.data?.emergencyPhone || "",
        bankName: c.data?.bankName || "",
        bankAccount: c.data?.bankAccount || "",
        joinDate: c.data?.joinDate ? String(c.data.joinDate).slice(0, 10) : "",
        workType: c.data?.workType || "office",
        speciality: c.data?.speciality || "",
      });
      setDocs({
        nidFrontUrl: c.data?.nidFrontUrl || "",
        nidBackUrl: c.data?.nidBackUrl || "",
        certificates: c.data?.certificates || [],
      });
      setSlips(p.data || []);
      setLeaveUsed(l.usedByEmp?.[id] || {});
      if (l.quotas) setLeaveQuotas(l.quotas);
    } catch {
      setMsg("Could not load employee profile.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const totals = useMemo(
    () =>
      computePayrollTotals(
        snapshotFromEmployee({
          basicSalary: Number(form.basicSalary || 0),
          houseRent: Number(form.houseRent || 0),
          medical: Number(form.medical || 0),
          conveyance: Number(form.conveyance || 0),
          incentive: Number(form.incentive || 0),
          campaign: Number(form.campaign || 0),
          yearlyCollection: Number(form.yearlyCollection || 0),
        }),
      ),
    [form.basicSalary, form.houseRent, form.medical, form.conveyance, form.incentive, form.campaign, form.yearlyCollection],
  );

  const paid = slips.filter((s) => s.status === "paid");
  const paidSum = paid.reduce((a, s) => a + Number(s.netPay || 0), 0);

  function autoSplitSalary() {
    const gross = Number(grossSplitTarget || 0);
    if (!Number.isFinite(gross) || gross <= 0) return;
    const basic = Math.round(gross * 0.6);
    const house = Math.round(gross * 0.25);
    const medical = Math.round(gross * 0.1);
    const conveyance = Math.max(0, gross - basic - house - medical);
    setForm((f) => ({
      ...f,
      basicSalary: String(basic),
      houseRent: String(house),
      medical: String(medical),
      conveyance: String(conveyance),
    }));
    setMsg(`Auto-split ৳${gross.toLocaleString()} into 60% Basic / 25% House / 10% Medical / 5% Conveyance (click Save to persist).`);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg("");
    try {
      const res = await fetch(`/api/contacts/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "employee",
          name: form.name.trim(),
          mobile: form.mobile.trim(),
          whatsapp: (form.whatsapp || form.mobile).trim(),
          email: form.email.trim(),
          address: form.address.trim(),
          designation: form.designation.trim(),
          department: form.department.trim(),
          basicSalary: Number(form.basicSalary || 0),
          houseRent: Number(form.houseRent || 0),
          medical: Number(form.medical || 0),
          conveyance: Number(form.conveyance || 0),
          incentive: Number(form.incentive || 0),
          campaign: Number(form.campaign || 0),
          yearlyCollection: Number(form.yearlyCollection || 0),
          nid: form.nid.trim(),
          fatherName: form.fatherName.trim(),
          motherName: form.motherName.trim(),
          dateOfBirth: form.dateOfBirth || undefined,
          gender: form.gender,
          bloodGroup: form.bloodGroup.trim(),
          presentAddress: form.presentAddress.trim(),
          permanentAddress: form.permanentAddress.trim(),
          emergencyName: form.emergencyName.trim(),
          emergencyPhone: form.emergencyPhone.trim(),
          bankName: form.bankName.trim(),
          bankAccount: form.bankAccount.trim(),
          joinDate: form.joinDate || undefined,
          workType: form.workType,
          speciality: form.speciality.trim(),
          avatarUrl,
          nidFrontUrl: docs.nidFrontUrl,
          nidBackUrl: docs.nidBackUrl,
          certificates: docs.certificates,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "fail");
      setEmp(json.data);
      setMsg("Salary master and employee profile saved cleanly.");
    } catch {
      setMsg("Could not save employee changes.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <EmptyState message="Loading employee profile..." />;
  if (!emp) return <EmptyState message="Employee not found." />;

  const telHref = buildTelUrl(emp.mobile);
  const waHref = buildWhatsAppUrl(
    emp.whatsapp || emp.mobile,
    `Assalamu Alaikum ${emp.name}, message from Shukran Air International HR.`,
  );

  return (
    <div className="gp-desk space-y-4">
      <section
        className="relative shrink-0 overflow-hidden rounded-2xl border border-[#1E293B] px-5 py-5 text-white shadow-[0_18px_40px_rgba(11,17,32,0.28)]"
        style={{ background: "linear-gradient(125deg, #0B1120 0%, #111D38 52%, #1E293B 100%)" }}
      >
        <div
          className="pointer-events-none absolute -right-20 -top-20 h-60 w-60 rounded-full opacity-35 blur-3xl"
          style={{ background: "radial-gradient(circle, #0EA5E9 0%, transparent 70%)" }}
        />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <ClientAvatar
              name={emp.name}
              avatarUrl={avatarUrl}
              size="lg"
            />
            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-[#38BDF8]">
                EMPLOYEE SALARY MASTER & PROFILE
              </p>
              <h1 className="mt-0.5 text-2xl font-extrabold !text-white">{emp.name}</h1>
              <p className="text-xs text-slate-300">
                {emp.designation || "Role"} {emp.department ? `· ${emp.department}` : ""}{" "}
                {emp.joinDate ? `· Joined ${formatDateBD(emp.joinDate, "en")}` : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link href="/contacts/employees" className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 text-xs font-bold text-white hover:bg-white/20">
              <ArrowLeft className="h-3.5 w-3.5" /> Directory
            </Link>
            {telHref ? (
              <a href={telHref} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-sky-400/30 bg-sky-500/20 px-3 text-xs font-bold text-sky-200 hover:bg-sky-500/30">
                <Phone className="h-3.5 w-3.5" /> Call
              </a>
            ) : null}
            {waHref ? (
              <a href={waHref} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-500 px-3 text-xs font-bold text-white hover:bg-emerald-400">
                <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
              </a>
            ) : null}
            <Link href="/hr/payroll" className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] px-3.5 text-xs font-bold text-white shadow-md">
              <Wallet className="h-3.5 w-3.5" /> Run Payroll
            </Link>
          </div>
        </div>
      </section>

      <HrNavRibbon />

      {msg ? (
        <p className="rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs font-bold text-sky-900">
          {msg}
        </p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50 to-white p-4 shadow-sm">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-sky-700">Monthly Gross</p>
          <p className="mt-1 gp-money text-2xl font-extrabold text-slate-900">{formatBDT(totals.grossPay, "en")}</p>
          <p className="text-xs text-slate-500">{workSpecialistLabel(emp.workType, emp.speciality, false) || "Office staff"}</p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-4 shadow-sm">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700">Payslips Issued</p>
          <p className="mt-1 text-2xl font-extrabold text-emerald-700">{slips.length}</p>
          <p className="text-xs text-slate-500">{paid.length} paid · {slips.length - paid.length} draft</p>
        </div>
        <div className="rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50 to-white p-4 shadow-sm">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-violet-700">Paid To Date</p>
          <p className="mt-1 gp-money text-2xl font-extrabold text-violet-700">{formatBDT(paidSum, "en")}</p>
          <p className="text-xs text-slate-500">{docsCount(docs)} documents uploaded</p>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white p-4 shadow-sm">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-amber-700">Annual Leave Balance</p>
          <div className="mt-1.5 space-y-1 text-xs font-bold">
            {(["casual", "sick", "annual"] as const).map((type) => {
              const quota = leaveQuotas[type] || 10;
              const used = leaveUsed[type] || 0;
              const rem = Math.max(0, quota - used);
              return (
                <div key={type} className="flex items-center justify-between text-slate-700">
                  <span className="capitalize">{type}</span>
                  <span>
                    {rem}/{quota}d left
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Smart Salary Auto-Splitter + Profile Form */}
      <form onSubmit={save} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200 bg-gradient-to-r from-sky-50 to-indigo-50 p-3.5">
          <div>
            <p className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-sky-900">
              <Sparkles className="h-3.5 w-3.5 text-sky-600" /> Smart Salary Structure Generator
            </p>
            <p className="text-xs text-slate-600">
              Enter a target Gross Salary to auto-split Basic (60%), House Rent (25%), Medical (10%), and Conveyance (5%).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={0}
              className="gp-input !h-9 !w-40 bg-white"
              placeholder="Gross Target ৳"
              value={grossSplitTarget}
              onChange={(e) => setGrossSplitTarget(e.target.value)}
            />
            <button
              type="button"
              onClick={autoSplitSalary}
              className="h-9 rounded-xl bg-sky-600 px-3.5 text-xs font-bold text-white hover:bg-sky-700 cursor-pointer"
            >
              Auto-Split
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
          <ClientPhotoPicker
            value={avatarUrl}
            onChange={(url) => setAvatarUrl(url)}
            nameForPreview={emp.name}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Full Name *">
            <input className="gp-input" required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
          </Field>
          <Field label="Phone *">
            <input className="gp-input" required value={form.mobile} onChange={(e) => setForm((f) => ({ ...f, mobile: e.target.value }))} />
          </Field>
          <Field label="WhatsApp">
            <input className="gp-input" value={form.whatsapp} onChange={(e) => setForm((f) => ({ ...f, whatsapp: e.target.value }))} />
          </Field>
          <Field label="NID *">
            <input className="gp-input" required value={form.nid} onChange={(e) => setForm((f) => ({ ...f, nid: e.target.value }))} />
          </Field>
          <Field label="Designation / Role">
            <input className="gp-input" value={form.designation} onChange={(e) => setForm((f) => ({ ...f, designation: e.target.value }))} />
          </Field>
          <Field label="Department">
            <input className="gp-input" value={form.department} onChange={(e) => setForm((f) => ({ ...f, department: e.target.value }))} />
          </Field>
          <Field label="Work Type">
            <select className="gp-input" value={form.workType} onChange={(e) => setForm((f) => ({ ...f, workType: e.target.value }))}>
              {EMPLOYEE_WORK_TYPES.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.en}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Joining Date">
            <input type="date" className="gp-input" value={form.joinDate} onChange={(e) => setForm({ ...form, joinDate: e.target.value })} />
          </Field>
          <Field label="Basic Salary">
            <input type="number" min={0} className="gp-input" value={form.basicSalary} onChange={(e) => setForm((f) => ({ ...f, basicSalary: e.target.value }))} />
          </Field>
          <Field label="House Rent">
            <input type="number" min={0} className="gp-input" value={form.houseRent} onChange={(e) => setForm((f) => ({ ...f, houseRent: e.target.value }))} />
          </Field>
          <Field label="Medical Allowance">
            <input type="number" min={0} className="gp-input" value={form.medical} onChange={(e) => setForm((f) => ({ ...f, medical: e.target.value }))} />
          </Field>
          <Field label="Conveyance">
            <input type="number" min={0} className="gp-input" value={form.conveyance} onChange={(e) => setForm((f) => ({ ...f, conveyance: e.target.value }))} />
          </Field>
          <Field label="Incentive">
            <input type="number" min={0} className="gp-input" value={form.incentive} onChange={(e) => setForm((f) => ({ ...f, incentive: e.target.value }))} />
          </Field>
          <Field label="Campaign Bonus">
            <input type="number" min={0} className="gp-input" value={form.campaign} onChange={(e) => setForm((f) => ({ ...f, campaign: e.target.value }))} />
          </Field>
          <Field label="Yearly Collection">
            <input type="number" min={0} className="gp-input" value={form.yearlyCollection} onChange={(e) => setForm((f) => ({ ...f, yearlyCollection: e.target.value }))} />
          </Field>
          <Field label="Speciality">
            <input className="gp-input" value={form.speciality} onChange={(e) => setForm((f) => ({ ...f, speciality: e.target.value }))} />
          </Field>
          <Field label="Bank Name">
            <input className="gp-input" value={form.bankName} onChange={(e) => setForm((f) => ({ ...f, bankName: e.target.value }))} />
          </Field>
          <Field label="Bank Account No">
            <input className="gp-input" value={form.bankAccount} onChange={(e) => setForm((f) => ({ ...f, bankAccount: e.target.value }))} />
          </Field>
          <Field label="Email">
            <input className="gp-input" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
          </Field>
          <Field label="Blood Group">
            <input className="gp-input" value={form.bloodGroup} onChange={(e) => setForm((f) => ({ ...f, bloodGroup: e.target.value }))} />
          </Field>
          <Field label="Father's Name">
            <input className="gp-input" value={form.fatherName} onChange={(e) => setForm((f) => ({ ...f, fatherName: e.target.value }))} />
          </Field>
          <Field label="Mother's Name">
            <input className="gp-input" value={form.motherName} onChange={(e) => setForm((f) => ({ ...f, motherName: e.target.value }))} />
          </Field>
          <Field label="Emergency Contact">
            <input className="gp-input" value={form.emergencyName} onChange={(e) => setForm((f) => ({ ...f, emergencyName: e.target.value }))} />
          </Field>
          <Field label="Emergency Phone">
            <input className="gp-input" value={form.emergencyPhone} onChange={(e) => setForm((f) => ({ ...f, emergencyPhone: e.target.value }))} />
          </Field>
          <Field label="Present Address" className="sm:col-span-2">
            <input className="gp-input" value={form.presentAddress} onChange={(e) => setForm((f) => ({ ...f, presentAddress: e.target.value }))} />
          </Field>
          <Field label="Permanent Address" className="sm:col-span-2">
            <input className="gp-input" value={form.permanentAddress} onChange={(e) => setForm((f) => ({ ...f, permanentAddress: e.target.value }))} />
          </Field>
          <div className="sm:col-span-2 lg:col-span-4">
            <EmployeeDocsFields employeeId={id} value={docs} onChange={setDocs} bn={false} disabled={saving} />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <div className="flex items-center gap-3 text-sm font-bold text-slate-700">
            <span>Gross: <strong className="text-sky-700">{formatTk(totals.grossPay)}</strong></span>
            <span>·</span>
            <span>Net Master: <strong className="text-emerald-700">{formatTk(totals.netPay)}</strong></span>
          </div>
          <button type="submit" className="gp-btn gp-btn-primary" disabled={saving}>
            <CheckCircle2 className="h-4 w-4" />
            {saving ? "Saving..." : "Save Profile & Salary Master"}
          </button>
        </div>
      </form>

      {/* Payslip History */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
            <Banknote className="h-4 w-4 text-sky-600" /> Payslip History
          </h2>
          <Link href="/contacts/payslips" className="text-xs font-bold text-sky-600 hover:underline">
            All Payslips →
          </Link>
        </div>
        {slips.length === 0 ? (
          <EmptyState message="No payslips generated for this employee yet." />
        ) : (
          <div className="overflow-x-auto">
            <table className="gp-table gp-table-compact">
              <thead>
                <tr>
                  <th>Slip No</th>
                  <th>Period</th>
                  <th className="text-right">Net Pay</th>
                  <th>Status</th>
                  <th>Paid Date</th>
                  <th className="text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {slips.map((s) => (
                  <tr key={s._id}>
                    <td className="font-bold">
                      <Link href={`/contacts/payslips/${s._id}`} className="text-sky-600 hover:underline">
                        {s.slipNo}
                      </Link>
                    </td>
                    <td>{s.periodLabel || s.periodKey || "—"}</td>
                    <td className="gp-money text-right font-bold">{formatBDT(s.netPay, "en")}</td>
                    <td>
                      <span
                        className={cn(
                          "rounded-full px-2.5 py-0.5 text-xs font-bold",
                          s.status === "paid" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700",
                        )}
                      >
                        {s.status === "paid" ? "Paid" : "Draft"}
                      </span>
                    </td>
                    <td>{s.paidAt ? formatDateBD(s.paidAt, "en") : "Pending"}</td>
                    <td className="text-right">
                      <Link
                        href={`/contacts/payslips/${s._id}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100"
                      >
                        <Printer className="h-3 w-3" /> Smart Slip
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
