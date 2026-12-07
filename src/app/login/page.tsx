"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations, useLocale } from "next-intl";
import {
  ShoppingCart,
  Wrench,
  Briefcase,
  Package,
  Users,
  BarChart3,
  Mail,
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  Languages,
  ShieldCheck,
  ClipboardCheck,
  MapPin,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { BRAND } from "@/lib/brand";

export default function LoginPage() {
  const t = useTranslations();
  const locale = useLocale();
  const bn = locale === "bn";
  const router = useRouter();
  const showDemoCreds =
    process.env.NODE_ENV !== "production" ||
    process.env.NEXT_PUBLIC_DEMO_MODE === "1";
  const [email, setEmail] = useState(showDemoCreds ? BRAND.demoEmail : "");
  const [password, setPassword] = useState(showDemoCreds ? BRAND.demoPassword : "");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function signIn(nextEmail: string, nextPassword: string) {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: nextEmail, password: nextPassword }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data.error === "invalid" || res.status === 401) {
          setError(t("auth.invalid"));
        } else if (data.error === "db" || res.status === 503) {
          setError(t("auth.dbError"));
        } else {
          setError(t("common.error"));
        }
        return;
      }
      await fetch("/api/travel/demo-seed", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ autoIfEmpty: true }),
      }).catch(() => {});
      router.push("/dashboard");
      router.refresh();
    } catch {
      setError(t("common.error"));
    } finally {
      setLoading(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void signIn(email, password);
  }

  function fillDemo() {
    void signIn(BRAND.demoEmail, BRAND.demoPassword);
  }

  async function switchLocale() {
    const next = locale === "bn" ? "en" : "bn";
    await fetch("/api/locale", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ locale: next }),
    });
    router.refresh();
  }

  const modules = [
    {
      icon: ShoppingCart,
      title: bn ? "সেলস ও সিআরএম" : "Sales & CRM",
      text: bn
        ? "কাস্টমার, লিড, কোটেশন, প্রস্তাবনা, অর্ডার ও ইনভয়েস এক ফ্লোতে।"
        : "Customers, leads, quotations, proposals, orders and invoices in one flow.",
    },
    {
      icon: Wrench,
      title: bn ? "সার্ভিস ডেস্ক ও অপারেশন" : "Service Desk & Ops",
      text: bn
        ? "সার্ভিস টিকেট, ওয়ার্ক অর্ডার, শিডিউল ও SLA ট্র্যাকিং।"
        : "Service tickets, work orders, schedules and SLA tracking.",
    },
    {
      icon: Briefcase,
      title: bn ? "হিসাব ও জার্নাল" : "Accounts & Finance",
      text: bn
        ? "চার্ট অব অ্যাকাউন্টস, কাস্টমার/সাপ্লায়ার পেমেন্ট ও খরচ।"
        : "Chart of accounts, customer & supplier payments and expenses.",
    },
    {
      icon: Package,
      title: bn ? "ইনভেন্টরি ও ক্রয়" : "Inventory & Purchases",
      text: bn
        ? "পণ্য ক্যাটালগ, সাপ্লায়ার, ক্রয়, স্টক সমন্বয় ও অ্যালার্ট।"
        : "Catalog, suppliers, purchasing, stock adjustments and alerts.",
    },
    {
      icon: Users,
      title: bn ? "এইচআর ও পে-রোল" : "HR & Payroll",
      text: bn
        ? "কর্মচারী, হাজিরা, ছুটি, স্যালারি ও পেস্লিপ।"
        : "Staff, attendance, leave, salary and payslips.",
    },
    {
      icon: BarChart3,
      title: bn ? "রিপোর্ট ও বিশ্লেষণ" : "Reports & Analytics",
      text: bn
        ? "বিক্রি, সার্ভিস, খরচ, স্টক ও লাভ-ক্ষতি বিশ্লেষণ।"
        : "Sales, service, expense, stock and P&L drill-down.",
    },
  ];

  const stats = [
    { value: bn ? "অফিস + ফিল্ড" : "Office + Field", label: bn ? "সমন্বিত ডেস্ক" : "Unified operations desk" },
    { value: "বাংলা + EN", label: bn ? "দ্বিভাষিক ওয়ার্কস্পেস" : "Bilingual workspace" },
    { value: bn ? "রোল ভিত্তিক" : "Role-Based", label: bn ? "নিরাপদ অ্যাক্সেস" : "Controlled permissions" },
  ];

  const chips = bn
    ? ["লিড → কোটেশন → চালান → বিল", "কাস্টমার ও ক্লায়েন্ট পোর্টাল", "অপারেশন ডিসপ্যাচ", "এইচআর ও পে-রোল"]
    : ["Lead → Quote → Challan → Bill", "Customer & Client Register", "Operations Dispatch", "HR & Payroll"];

  return (
    <div className="erp-login-grid">
      <aside className="erp-login-panel">
        <div className="erp-login-brand">
          <BrandLogo
            variant="full"
            className="h-12 w-44 rounded-xl border border-[#38BDF8]/40 bg-white px-3 py-1.5 shadow-md"
          />
          <div>
            <p className="text-[1rem] font-extrabold leading-tight">{bn ? BRAND.appNameBn : BRAND.appName}</p>
            <p className="erp-login-soft mt-0.5 text-[0.8125rem]">
              {bn ? BRAND.taglineBn : BRAND.tagline}
            </p>
          </div>
        </div>

        <div className="erp-login-hero">
          <p className="erp-login-kicker">{bn ? "শুকরান হজ্ব ওমরাহ ইআরপি ডেস্ক" : "Shukran Hajj Umrah Operations Desk"}</p>
          <h1>
            {bn ? (
              <>
                ক্লায়েন্ট সেবা থেকে হিসাব, <span className="erp-login-accent">এক প্রিমিয়াম সিস্টেমে</span>
              </>
            ) : (
              <>
                From client operations to finance, <span className="erp-login-accent">one unified system</span>
              </>
            )}
          </h1>
          <p>
            {bn
              ? "কাস্টমার, লিড, কোটেশন, সার্ভিস অপারেশন, স্টক, হিসাব ও পে-রোল — পুরো প্রতিষ্ঠান এক স্ক্রিনে।"
              : "Customers, leads, quotations, service operations, inventory, accounts and payroll — your entire organization on one screen."}
          </p>
        </div>

        <div className="erp-login-stats">
          {stats.map((row) => (
            <div key={row.value} className="erp-login-stat">
              <b>{row.value}</b>
              <span>{row.label}</span>
            </div>
          ))}
        </div>

        <div className="erp-login-modules">
          {modules.map(({ icon: Icon, title, text }) => (
            <article key={title} className="erp-login-mod">
              <span className="erp-login-mod__icon">
                <Icon />
              </span>
              <div>
                <b>{title}</b>
                <p>{text}</p>
              </div>
            </article>
          ))}
        </div>

        <div className="erp-login-flow">
          {chips.map((chip) => (
            <span key={chip} className="erp-login-chip">
              {chip}
            </span>
          ))}
        </div>

        <p className="erp-login-panel-foot">
          {bn
            ? `${BRAND.companyBn} · শুধু অনুমোদিত স্টাফ প্রবেশ করবেন।`
            : `${BRAND.company} · Authorized personnel only.`}
        </p>
      </aside>

      <div className="erp-login-form">
        <form onSubmit={onSubmit} className="erp-login-card">
          <div className="erp-login-card-top">
            <div className="erp-login-card-brand">
              <BrandLogo
                variant="mark"
                className="h-10 w-10 rounded-xl border border-[var(--gp-line-strong)] shadow-xs"
              />
              <div>
                <p className="erp-login-card-name">{bn ? BRAND.appNameBn : BRAND.appName}</p>
                <p className="erp-login-hint text-xs">{bn ? "অনুমোদিত স্টাফ পোর্টাল" : "Authorized staff portal"}</p>
              </div>
            </div>
            <button
              type="button"
              className="gp-icon-btn shrink-0"
              onClick={() => void switchLocale()}
              title={bn ? "English" : "বাংলা"}
              aria-label={bn ? "Switch to English" : "বাংলায় যান"}
            >
              <Languages className="h-4 w-4" />
            </button>
          </div>

          <h2 className="erp-login-card-title">{bn ? "অফিসে প্রবেশ করুন" : "Sign in to your account"}</h2>
          <p className="erp-login-hint erp-login-card-lead">
            {bn
              ? "সেলস, সার্ভিস, স্টক, হিসাব ও পে-রোল — আপনার রোল অনুযায়ী মেনু খুলবে।"
              : "Sales, service, inventory, accounts and payroll open by your role."}
          </p>

          <div className="erp-login-fields">
            <label className="erp-login-field">
              <span className="erp-login-label">{bn ? "অফিস ইমেইল" : "Office email"}</span>
              <span className="relative block">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--gp-secondary-brown)]" />
                <input
                  className="gp-input gp-input-icon-left"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="username"
                  placeholder={showDemoCreds ? BRAND.demoEmail : "email@company.com"}
                  required
                />
              </span>
            </label>
            <label className="erp-login-field">
              <span className="erp-login-label">{bn ? "পাসওয়ার্ড" : "Password"}</span>
              <span className="relative block">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--gp-secondary-brown)]" />
                <input
                  type={showPassword ? "text" : "password"}
                  className="gp-input gp-input-icon-both"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  placeholder="••••••••"
                  required
                />
                <button
                  type="button"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-[var(--gp-text-muted)] hover:text-[var(--gp-ink)] cursor-pointer"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? t("auth.hidePassword") : t("auth.showPassword")}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </span>
            </label>
            {error ? (
              <p className="erp-login-error">{error}</p>
            ) : null}
            <button type="submit" disabled={loading} className="gp-btn gp-btn-primary erp-login-submit">
              {loading ? t("auth.loggingIn") : t("auth.login")}
              {!loading ? <ArrowRight className="h-4 w-4" /> : null}
            </button>
          </div>

          {showDemoCreds ? (
            <button type="button" onClick={fillDemo} className="erp-login-demo">
              <div className="erp-login-demo-head">
                <span>{bn ? "ডেমো অ্যাডমিন" : "Demo admin"}</span>
                <strong>{bn ? "এক ক্লিকে লগইন" : "Sign in instantly"}</strong>
              </div>
              <div className="erp-login-creds">
                <span>
                  <small>{bn ? "ইমেইল" : "Email"}</small>
                  {BRAND.demoEmail}
                </span>
                <span>
                  <small>{bn ? "পাসওয়ার্ড" : "Password"}</small>
                  {BRAND.demoPassword}
                </span>
              </div>
            </button>
          ) : null}

          <div className="erp-login-access">
            <p className="erp-login-access-title">{bn ? "লগইনের পর যা পাবেন" : "After you sign in"}</p>
            <ul>
              <li>
                <ClipboardCheck className="h-3.5 w-3.5 text-[var(--gp-primary-ink)]" />
                <span>
                  <b>{bn ? "অফিস ড্যাশবোর্ড" : "Office dashboard"}</b>
                  {bn ? "আজকের সেলস, ডিউ বিল, স্টক অ্যালার্ট।" : "Today’s sales, dues and stock alerts."}
                </span>
              </li>
              <li>
                <MapPin className="h-3.5 w-3.5 text-[var(--gp-primary-ink)]" />
                <span>
                  <b>{bn ? "ফিল্ড অপারেশন" : "Field operations"}</b>
                  {bn ? "টিম মেম্বাররা /m এ আজকের জব দেখতে পারবেন।" : "Team members see today’s assigned jobs on /m."}
                </span>
              </li>
              <li>
                <ShieldCheck className="h-3.5 w-3.5 text-[var(--gp-primary-ink)]" />
                <span>
                  <b>{bn ? "রোল গার্ড" : "Role guard"}</b>
                  {bn ? "অ্যাডমিন, ম্যানেজার, অ্যাকাউন্টস — আলাদা মেনু।" : "Admin, manager, accounts — separate menus."}
                </span>
              </li>
            </ul>
          </div>
        </form>
      </div>
    </div>
  );
}
