"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Printer } from "lucide-react";
import { AlertBanner, Field, PageHeader } from "@/components/ui";
import { fmtDate, moneyTk, TravelPrintLetterhead, TravelStatusBadge } from "@/components/travel/TravelUI";

type AgentStatementData = {
  agent: {
    _id: string;
    agentCode: string;
    name: string;
    agentType: string;
    country: string;
    phone: string;
    whatsapp?: string;
    email?: string;
    address?: string;
    openingBalance: number;
  };
  summary: {
    totalPassengers: number;
    totalBilling: number;
    totalCollected: number;
    outstandingBalance: number;
    advanceBalance: number;
  };
  statement: {
    _id: string;
    entryDate: string;
    entryType: string;
    referenceNo: string;
    note: string;
    debit: number;
    credit: number;
    runningBalance: number;
    passengerId?: { fullName: string; paxCode: string };
    invoiceId?: { invoiceNo: string; purposeName: string };
  }[];
  invoices: {
    _id: string;
    invoiceNo: string;
    purposeName: string;
    totalAmount: number;
    paidAmount: number;
    outstandingAmount: number;
    paymentStatus: string;
    passengerId?: { fullName: string };
  }[];
};

export default function AgentStatementPage() {
  const params = useParams<{ id: string }>();
  const [data, setData] = useState<AgentStatementData | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);
      const res = await fetch(`/api/travel/agents/${params.id}?${qs}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load");
      setData(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error");
    } finally {
      setLoading(false);
    }
  }, [params.id, from, to]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  if (loading) return <div className="gp-desk p-6 text-sm text-[#64748B]">Loading agent ledger...</div>;
  if (!data) return <AlertBanner tone="error" message={error || "Agent not found"} />;

  return (
    <div className="gp-desk">
      <TravelPrintLetterhead
        title={`Agent Statement — ${data.agent.name}`}
        subtitle={`${data.agent.agentCode} (${data.agent.agentType}) · ${data.agent.phone}`}
      />

      <div className="no-print">
        <PageHeader
          kicker={`Agent Ledger · ${data.agent.agentCode}`}
          title={data.agent.name}
          subtitle={`${data.agent.agentType.toUpperCase()} · ${data.agent.country} · ${data.agent.phone}`}
          actions={
            <>
              <Link href="/travel/agents" className="gp-btn gp-btn-ghost">
                <ArrowLeft className="h-4 w-4" /> Back
              </Link>
              <button type="button" className="gp-btn gp-btn-primary" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> Print A4 Statement
              </button>
            </>
          }
        />
      </div>

      <div className="gp-kpi-grid">
        <div className="gp-card p-3.5"><span className="text-xs font-bold uppercase text-[#64748B]">Passengers</span><p className="gp-money mt-1 text-xl">{data.summary.totalPassengers}</p></div>
        <div className="gp-card p-3.5"><span className="text-xs font-bold uppercase text-[#64748B]">Total Billing</span><p className="gp-money mt-1 text-xl">{moneyTk(data.summary.totalBilling)}</p></div>
        <div className="gp-card p-3.5"><span className="text-xs font-bold uppercase text-emerald-700">Total Collected</span><p className="gp-money mt-1 text-xl text-emerald-700">{moneyTk(data.summary.totalCollected)}</p></div>
        <div className="gp-card p-3.5 border-l-4 border-l-rose-600">
          <span className="text-xs font-bold uppercase text-rose-700">
            {data.summary.advanceBalance > 0 ? "Advance Balance" : "Outstanding Balance"}
          </span>
          <p className="gp-money mt-1 text-xl text-rose-700">
            {data.summary.advanceBalance > 0 ? moneyTk(data.summary.advanceBalance) : moneyTk(data.summary.outstandingBalance)}
          </p>
        </div>
      </div>

      <div className="dash-panel grid gap-2 p-3 sm:grid-cols-3 sm:items-end no-print">
        <Field label="From Date"><input type="date" className="gp-input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To Date"><input type="date" className="gp-input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <div className="flex gap-2">
          <button type="button" className="gp-btn gp-btn-primary flex-1" onClick={() => void load()}>Filter</button>
          <button type="button" className="gp-btn gp-btn-ghost" onClick={() => { setFrom(""); setTo(""); }}>Reset</button>
        </div>
      </div>

      <div className="dash-panel space-y-2">
        <h2 className="font-bold text-[#0F172A]">Transaction Ledger Statement</h2>
        <div className="gp-table-wrap">
          <table className="gp-table">
            <thead>
              <tr><th>Date</th><th>Type</th><th>Reference</th><th>Passenger</th><th>Notes</th><th>Debit (Bill)</th><th>Credit (Paid)</th><th>Balance</th></tr>
            </thead>
            <tbody>
              {data.statement.length === 0 ? (
                <tr><td colSpan={8} className="p-4 text-center text-xs text-[#64748B]">No ledger entries in this period.</td></tr>
              ) : (
                data.statement.map((row) => (
                  <tr key={row._id}>
                    <td>{fmtDate(row.entryDate)}</td>
                    <td className="uppercase text-xs font-bold">{row.entryType}</td>
                    <td className="font-mono text-xs">{row.referenceNo}</td>
                    <td>{row.passengerId?.fullName || "—"}</td>
                    <td>{row.note}</td>
                    <td className="gp-money">{row.debit > 0 ? moneyTk(row.debit) : "—"}</td>
                    <td className="gp-money text-emerald-700">{row.credit > 0 ? moneyTk(row.credit) : "—"}</td>
                    <td className="gp-money font-bold">{moneyTk(row.runningBalance)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="dash-panel space-y-2">
        <h2 className="font-bold text-[#0F172A]">Agent Invoices ({data.invoices.length})</h2>
        <div className="gp-table-wrap">
          <table className="gp-table">
            <thead>
              <tr><th>Invoice</th><th>Passenger</th><th>Purpose</th><th>Total</th><th>Paid</th><th>Due</th><th>Status</th></tr>
            </thead>
            <tbody>
              {data.invoices.map((inv) => (
                <tr key={inv._id}>
                  <td><Link href={`/travel/invoices/${inv._id}`} className="font-bold text-[#0284C7] hover:underline">{inv.invoiceNo}</Link></td>
                  <td>{inv.passengerId?.fullName || "—"}</td>
                  <td>{inv.purposeName}</td>
                  <td className="gp-money">{moneyTk(inv.totalAmount)}</td>
                  <td className="gp-money">{moneyTk(inv.paidAmount)}</td>
                  <td className="gp-money text-rose-700">{moneyTk(inv.outstandingAmount)}</td>
                  <td><TravelStatusBadge status={inv.paymentStatus} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
