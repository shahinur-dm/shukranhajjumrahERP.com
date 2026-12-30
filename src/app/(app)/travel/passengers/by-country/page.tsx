"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ClipboardList,
  Download,
  ExternalLink,
  Globe,
  MapPin,
  Printer,
  RotateCcw,
  Search,
  Users,
} from "lucide-react";
import { AlertBanner, EmptyState, PageHeader, TableSkeleton } from "@/components/ui";
import { fmtDate, TravelPrintLetterhead, TravelStatusBadge } from "@/components/travel/TravelUI";

type CountryBucket = {
  countryKey: string;
  countryName: string;
  isoCode: string;
  isKnown: boolean;
  passengerCount: number;
  openTaskCount: number;
  expiredCount: number;
  expiringSoonCount: number;
};

type CountryPassengerRow = {
  passengerId: string;
  paxCode: string;
  fullName: string;
  passportNumber: string;
  passportExpiryDate: string;
  expiryState: "valid" | "expiring_soon" | "expired";
  daysRemaining: number | null;
  originalPassportStatus: string;
  nationality: string;
  mobile: string;
  clientType: string;
  agentId: string;
  agentName: string;
  destinationCountry: string;
  destinationCountryKey: string;
  destinationIsoCode: string;
  isDestinationKnown: boolean;
  destinations: { countryKey: string; countryName: string; isoCode: string; isKnown: boolean }[];
  services: string[];
  invoiceCount: number;
  latestTravelDate: string | null;
  openTaskCount: number;
  rejectedTaskCount: number;
  totalTaskCount: number;
  taskSummary: string[];
};

type ByCountryApiResponse = {
  summary: {
    totalPassengers: number;
    knownCountryCount: number;
    assignedPassengers: number;
    unassignedPassengers: number;
    filteredPassengers: number;
  };
  countryBreakdown: CountryBucket[];
  filterOptions: {
    nationalities: string[];
    agents: { id: string; name: string; code: string }[];
  };
  rows: CountryPassengerRow[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
};

function ByCountryInner() {
  const searchParams = useSearchParams();
  const [country, setCountry] = useState(() => searchParams.get("country") || "all");
  const [q, setQ] = useState(() => searchParams.get("q") || "");
  const [nationality, setNationality] = useState("all");
  const [expiryStatus, setExpiryStatus] = useState("all");
  const [taskStage, setTaskStage] = useState("all");
  const [clientType, setClientType] = useState("all");
  const [agentId, setAgentId] = useState("all");
  const [taskStatus, setTaskStatus] = useState("all");
  const [serviceType, setServiceType] = useState("all");
  const [sortBy, setSortBy] = useState("createdAt");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);

  const [data, setData] = useState<ByCountryApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const buildQueryString = useCallback(
    (extra?: Record<string, string>) => {
      const sp = new URLSearchParams();
      if (country !== "all") sp.set("country", country);
      if (q.trim()) sp.set("q", q.trim());
      if (nationality !== "all") sp.set("nationality", nationality);
      if (expiryStatus !== "all") sp.set("expiryStatus", expiryStatus);
      if (taskStage !== "all") sp.set("taskStage", taskStage);
      if (clientType !== "all") sp.set("clientType", clientType);
      if (agentId !== "all") sp.set("agentId", agentId);
      if (taskStatus !== "all") sp.set("taskStatus", taskStatus);
      if (serviceType !== "all") sp.set("serviceType", serviceType);
      sp.set("sortBy", sortBy);
      sp.set("sortDir", sortDir);
      sp.set("page", String(page));
      sp.set("limit", "25");
      if (extra) {
        for (const [k, v] of Object.entries(extra)) {
          sp.set(k, v);
        }
      }
      return sp.toString();
    },
    [country, q, nationality, expiryStatus, taskStage, clientType, agentId, taskStatus, serviceType, sortBy, sortDir, page],
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/travel/passengers/by-country?${buildQueryString()}`, { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load country-wise passenger records.");
      const json = (await res.json()) as ByCountryApiResponse;
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load country data.");
    } finally {
      setLoading(false);
    }
  }, [buildQueryString]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadData]);

  function resetFilters() {
    setCountry("all");
    setQ("");
    setNationality("all");
    setExpiryStatus("all");
    setTaskStage("all");
    setClientType("all");
    setAgentId("all");
    setTaskStatus("all");
    setServiceType("all");
    setSortBy("createdAt");
    setSortDir("desc");
    setPage(1);
  }

  const summary = data?.summary;
  const breakdown = data?.countryBreakdown || [];
  const rows = data?.rows || [];
  const meta = data?.meta;

  return (
    <div className="gp-desk space-y-4">
      <TravelPrintLetterhead
        title="Passenger Search by Destination Country"
        subtitle={`Known Countries: ${summary?.knownCountryCount ?? 0} · Total Passengers: ${summary?.totalPassengers ?? 0}`}
      />

      <PageHeader
        kicker="SHUKRAN AIR INTERNATIONAL · DESTINATION INTELLIGENCE"
        title="Passenger Search by Country"
        subtitle="Filter passengers by normalized travel destination country (authoritative from visas, air tickets, Umrah, and Hajj records), separate from passport nationality."
        stats={[
          { value: summary?.knownCountryCount ?? 0, label: "destination countries" },
          { value: summary?.assignedPassengers ?? 0, label: "assigned pax" },
          { value: summary?.totalPassengers ?? 0, label: "total pax" },
        ]}
        actions={
          <>
            {country !== "all" && country !== "unknown" ? (
              <Link
                href={`/travel/pending-work?country=${encodeURIComponent(country)}`}
                className="gp-btn gp-btn-primary"
              >
                <ClipboardList className="h-4 w-4" />
                View Pending Work
              </Link>
            ) : null}
            <a
              href={`/api/travel/passengers/by-country?${buildQueryString({ export: "csv" })}`}
              className="gp-btn"
            >
              <Download className="h-4 w-4" />
              Export CSV
            </a>
            <button type="button" className="gp-btn" onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Print / PDF
            </button>
          </>
        }
      />

      {error ? <AlertBanner tone="error" message={error} onClose={() => setError("")} /> : null}

      {/* Summary KPI Row */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => {
            setCountry("all");
            setPage(1);
          }}
          className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-left transition hover:border-sky-400 cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-sky-900">
              Destination Countries
            </span>
            <Globe className="h-4 w-4 text-sky-700" />
          </div>
          <p className="mt-1.5 text-2xl font-extrabold text-[#0B0F19]">{summary?.knownCountryCount ?? 0}</p>
          <p className="mt-0.5 text-xs text-sky-900/80">Normalized active destination countries</p>
        </button>

        <div className="rounded-xl border border-blue-200 bg-blue-50 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-900">Assigned Passengers</span>
            <MapPin className="h-4 w-4 text-blue-700" />
          </div>
          <p className="mt-1.5 text-2xl font-extrabold text-[#0B0F19]">{summary?.assignedPassengers ?? 0}</p>
          <p className="mt-0.5 text-xs text-blue-900/80">Distinct passengers with known destination</p>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-900">Total Active Pax</span>
            <Users className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="mt-1.5 text-2xl font-extrabold text-[#0B0F19]">{summary?.totalPassengers ?? 0}</p>
          <p className="mt-0.5 text-xs text-emerald-900/80">Filtered results: {summary?.filteredPassengers ?? 0}</p>
        </div>

        <button
          type="button"
          onClick={() => {
            setCountry(country === "unknown" ? "all" : "unknown");
            setPage(1);
          }}
          className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-left transition hover:border-slate-400 cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
              Unassigned Destination
            </span>
            <Users className="h-4 w-4 text-slate-600" />
          </div>
          <p className="mt-1.5 text-2xl font-extrabold text-[#0B0F19]">{summary?.unassignedPassengers ?? 0}</p>
          <p className="mt-0.5 text-xs text-slate-600">No invoice / group destination yet</p>
        </button>
      </div>

      {/* Country Breakdown Cards (Clickable Filters) */}
      {breakdown.length > 0 ? (
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-xs">
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#0F172A]">
              Country Directory Breakdown
            </h2>
            {country !== "all" ? (
              <button
                type="button"
                className="text-xs font-semibold text-[#0284C7] hover:underline cursor-pointer"
                onClick={() => {
                  setCountry("all");
                  setPage(1);
                }}
              >
                Show All Countries
              </button>
            ) : null}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {breakdown.map((item) => {
              const selected = country === item.countryKey;
              return (
                <button
                  key={item.countryKey}
                  type="button"
                  onClick={() => {
                    setCountry(selected ? "all" : item.countryKey);
                    setPage(1);
                  }}
                  className={`rounded-xl border p-2.5 text-left transition cursor-pointer ${
                    selected
                      ? "border-[#0EA5E9] bg-[#E0F2FE] ring-1 ring-[#0EA5E9]"
                      : item.isKnown
                        ? "border-[#E2E8F0] bg-[#F8FAFC] hover:border-[#38BDF8]"
                        : "border-dashed border-slate-300 bg-slate-50/70 hover:border-slate-400"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="inline-flex h-5 items-center rounded bg-[#0B0F19] px-1.5 font-mono text-[10px] font-bold text-[#38BDF8]">
                      {item.isoCode}
                    </span>
                    <span className="text-base font-extrabold text-[#0B0F19]">{item.passengerCount}</span>
                  </div>
                  <p className="mt-1 truncate text-xs font-bold text-[#0F172A]" title={item.countryName}>
                    {item.countryName}
                  </p>
                  <p className="mt-0.5 text-[10px] text-slate-500">
                    {item.openTaskCount} pending · {item.expiredCount + item.expiringSoonCount} alerts
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Filter Bar */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-xs space-y-3 print:hidden">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <label className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              className="gp-input pl-9"
              placeholder="Search name, passport no, PAX code, mobile..."
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
            />
          </label>

          <select
            className="gp-input"
            value={country}
            aria-label="Filter by destination country"
            onChange={(e) => {
              setCountry(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">All Destination Countries</option>
            {breakdown.map((c) => (
              <option key={c.countryKey} value={c.countryKey}>
                {c.countryName} ({c.passengerCount})
              </option>
            ))}
          </select>

          <select
            className="gp-input"
            value={nationality}
            aria-label="Filter by passport nationality"
            onChange={(e) => {
              setNationality(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">All Nationalities (Citizenship)</option>
            {(data?.filterOptions.nationalities || []).map((nat) => (
              <option key={nat} value={nat}>
                {nat}
              </option>
            ))}
          </select>

          <select
            className="gp-input"
            value={serviceType}
            aria-label="Filter by service type"
            onChange={(e) => {
              setServiceType(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">All Service Types</option>
            <option value="umrah">Umrah</option>
            <option value="hajj">Hajj</option>
            <option value="visa">Visa Processing</option>
            <option value="manpower">Manpower / BMET</option>
            <option value="air_ticket">Air Ticket</option>
          </select>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          <select
            className="gp-input"
            value={expiryStatus !== "all" ? expiryStatus : taskStage !== "all" ? `stage:${taskStage}` : "all"}
            aria-label="Filter by passport validity or processing stage"
            onChange={(e) => {
              const value = e.target.value;
              setPage(1);
              if (value.startsWith("stage:")) {
                setTaskStage(value.slice(6));
                setExpiryStatus("all");
                return;
              }
              setExpiryStatus(value);
              setTaskStage("all");
            }}
          >
            <option value="all">All Passport Validity</option>
            <option value="valid">Valid (&gt;6m)</option>
            <option value="expiring_soon">Expiring Soon (&lt;6m)</option>
            <option value="expired">Expired</option>
            <option value="stage:medical">Medical</option>
            <option value="stage:ttc">TTC</option>
            <option value="stage:finger">Finger</option>
            <option value="stage:clearance">Clearance</option>
            <option value="stage:ticket">Ticket</option>
          </select>

          <select
            className="gp-input"
            value={taskStatus}
            aria-label="Filter by pending task status"
            onChange={(e) => {
              setTaskStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">All Processing Status</option>
            <option value="has_open">Has Open Pending Tasks</option>
            <option value="all_done">No Open Tasks</option>
            <option value="has_rejected">Has Rejected Tasks</option>
          </select>

          <select
            className="gp-input"
            value={clientType}
            aria-label="Filter by client source"
            onChange={(e) => {
              setClientType(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">All Client Types</option>
            <option value="direct">Direct Client</option>
            <option value="agent">B2B Agent</option>
            <option value="walk_in">Walk-In</option>
          </select>

          <select
            className="gp-input"
            value={agentId}
            aria-label="Filter by agent"
            onChange={(e) => {
              setAgentId(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">All Agents</option>
            {(data?.filterOptions.agents || []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.code})
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1.5">
            <select
              className="gp-input"
              value={sortBy}
              aria-label="Sort field"
              onChange={(e) => setSortBy(e.target.value)}
            >
              <option value="createdAt">Sort: Registered Date</option>
              <option value="countryName">Sort: Destination</option>
              <option value="fullName">Sort: Name</option>
              <option value="passportExpiryDate">Sort: Expiry</option>
              <option value="pendingCount">Sort: Open Tasks</option>
            </select>
            <button
              type="button"
              className="gp-btn gp-btn-ghost shrink-0 px-2.5"
              onClick={resetFilters}
              title="Clear all filters"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Results Table */}
      {loading && !data ? (
        <TableSkeleton rows={6} />
      ) : rows.length === 0 ? (
        <div className="space-y-3">
          <EmptyState
            title="No passengers found for these filters"
            message="Adjust the selected destination country, nationality, or search criteria."
          />
          <div className="flex justify-center">
            <button type="button" className="gp-btn gp-btn-primary" onClick={resetFilters}>
              Clear All Filters
            </button>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-bold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-3.5 py-3">Passenger / PAX</th>
                  <th className="px-3.5 py-3">Passport &amp; Validity</th>
                  <th className="px-3.5 py-3">Destination Country</th>
                  <th className="px-3.5 py-3">Nationality</th>
                  <th className="px-3.5 py-3">Services</th>
                  <th className="px-3.5 py-3">Pending Work</th>
                  <th className="px-3.5 py-3">Client / Agent</th>
                  <th className="px-3.5 py-3 text-right print:hidden">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {rows.map((row) => (
                  <tr key={row.passengerId} className="hover:bg-[#F8FAFC] transition-colors">
                    <td className="px-3.5 py-3 align-top">
                      <Link
                        href={`/travel/passengers/${row.passengerId}`}
                        className="font-bold text-[#0F172A] hover:text-[#0284C7]"
                      >
                        {row.fullName}
                      </Link>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {row.paxCode} · {row.mobile}
                      </div>
                    </td>

                    <td className="px-3.5 py-3 align-top">
                      <div className="font-mono text-xs font-bold text-[#0F172A]">{row.passportNumber}</div>
                      <div className="mt-1 flex items-center gap-1.5">
                        <span className="text-xs text-slate-500">{fmtDate(row.passportExpiryDate)}</span>
                        <TravelStatusBadge status={row.expiryState} />
                      </div>
                    </td>

                    <td className="px-3.5 py-3 align-top">
                      <div className="flex flex-wrap gap-1">
                        {row.destinations.map((d) => (
                          <span
                            key={d.countryKey}
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-bold ${
                              d.isKnown
                                ? "border-sky-200 bg-sky-50 text-sky-900"
                                : "border-slate-200 bg-slate-100 text-slate-600"
                            }`}
                          >
                            <span className="font-mono text-[10px] opacity-75">{d.isoCode}</span>
                            {d.countryName}
                          </span>
                        ))}
                      </div>
                    </td>

                    <td className="px-3.5 py-3 align-top text-xs font-medium text-slate-700">
                      {row.nationality}
                    </td>

                    <td className="px-3.5 py-3 align-top">
                      <div className="flex flex-wrap gap-1">
                        {row.services.length > 0 ? (
                          row.services.map((s) => (
                            <span
                              key={s}
                              className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-700"
                            >
                              {s.replace("_", " ")}
                            </span>
                          ))
                        ) : (
                          <span className="text-xs text-slate-400">No services</span>
                        )}
                      </div>
                    </td>

                    <td className="px-3.5 py-3 align-top">
                      {row.openTaskCount > 0 ? (
                        <div>
                          <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">
                            {row.openTaskCount} open
                          </span>
                          <p className="mt-1 text-[11px] text-slate-500">{row.taskSummary.join(", ")}</p>
                        </div>
                      ) : (
                        <span className="text-xs font-semibold text-emerald-700">Clear</span>
                      )}
                    </td>

                    <td className="px-3.5 py-3 align-top text-xs font-medium text-slate-700">{row.agentName}</td>

                    <td className="px-3.5 py-3 align-top text-right print:hidden">
                      <div className="flex items-center justify-end gap-1.5">
                        <Link
                          href={`/travel/pending-work?q=${encodeURIComponent(row.paxCode)}`}
                          className="gp-btn px-2.5 py-1 text-xs"
                          title="View Pending Work for this passenger"
                        >
                          <ClipboardList className="h-3.5 w-3.5" />
                          Pending Work
                        </Link>
                        <Link
                          href={`/travel/passengers/${row.passengerId}`}
                          className="gp-icon-btn"
                          title="Open passenger profile"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {meta && meta.totalPages > 1 ? (
            <div className="flex items-center justify-between border-t border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 text-xs print:hidden">
              <span className="text-slate-600">
                Page <b>{meta.page}</b> of <b>{meta.totalPages}</b> ({meta.total} total)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="gp-btn px-3 py-1 text-xs"
                  disabled={meta.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="gp-btn px-3 py-1 text-xs"
                  disabled={meta.page >= meta.totalPages}
                  onClick={() => setPage((p) => Math.min(meta.totalPages, p + 1))}
                >
                  Next
                </button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

export default function PassengersByCountryPage() {
  return (
    <Suspense fallback={<TableSkeleton rows={6} />}>
      <ByCountryInner />
    </Suspense>
  );
}
