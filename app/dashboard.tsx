"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { CompanyView, DashboardData, UpdateType } from "@/lib/types";

const ACTIVE_TYPES: UpdateType[] = ["applied", "assessment", "follow_up"];

type FilterKey = "all" | "active" | "interview" | "offer" | "rejected";

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "all", label: "All" },
  { key: "active", label: "In progress" },
  { key: "interview", label: "Interview" },
  { key: "offer", label: "Offer" },
  { key: "rejected", label: "Rejected" },
];

function matches(filter: FilterKey, status: UpdateType): boolean {
  if (filter === "all") return true;
  if (filter === "active") return ACTIVE_TYPES.includes(status);
  return status === filter;
}

const STATUS_STYLE: Record<UpdateType, string> = {
  applied: "bg-slate-800 text-slate-300",
  follow_up: "bg-sky-500/15 text-sky-300",
  assessment: "bg-violet-500/15 text-violet-300",
  interview: "bg-amber-500/15 text-amber-300",
  offer: "bg-emerald-500/15 text-emerald-300",
  rejected: "bg-rose-500/15 text-rose-300",
};

function MailIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3 7 9 6 9-6" />
    </svg>
  );
}

function RefreshIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 12a9 9 0 1 1-2.6-6.4" />
      <path d="M21 3v6h-6" />
    </svg>
  );
}

function ClockIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

function ChevronIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function ArrowIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M7 17 17 7" />
      <path d="M8 7h9v9" />
    </svg>
  );
}

function Spinner() {
  return <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true" />;
}

function StatusBadge({ type, label }: { type: UpdateType; label: string }) {
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLE[type]}`}>
      {label}
    </span>
  );
}

export default function Dashboard({ data }: { data: DashboardData }) {
  const router = useRouter();
  const [filter, setFilter] = useState<FilterKey>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const counts = useMemo(() => {
    const base: Record<FilterKey, number> = { all: 0, active: 0, interview: 0, offer: 0, rejected: 0 };
    for (const company of data.companies) {
      for (const f of FILTERS) {
        if (matches(f.key, company.status)) base[f.key] += 1;
      }
    }
    return base;
  }, [data.companies]);

  const visible = useMemo(
    () => data.companies.filter((company) => matches(filter, company.status)),
    [data.companies, filter],
  );

  async function scanNow() {
    setScanning(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/scan", { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        scanned?: number;
        jobUpdates?: number;
        emailsRemaining?: boolean;
      };
      if (!res.ok) throw new Error(body.error || "Scan failed. Try again.");
      const found = body.jobUpdates ?? 0;
      setNotice(
        `Checked ${body.scanned ?? 0} email${body.scanned === 1 ? "" : "s"}. Found ${found} new job update${
          found === 1 ? "" : "s"
        }.${body.emailsRemaining ? " More emails are waiting for the next scan." : ""}`,
      );
      startTransition(() => router.refresh());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Scan failed. Try again.");
    } finally {
      setScanning(false);
    }
  }

  async function disconnect() {
    if (!window.confirm("Disconnect Gmail and delete all stored job updates?")) return;
    setDisconnecting(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/disconnect", { method: "POST" });
      if (!res.ok) throw new Error("Could not disconnect. Try again.");
      window.location.href = "/";
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not disconnect.");
      setDisconnecting(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#0b1020] text-slate-100">
      <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-10">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500 text-white shadow-sm">
              <MailIcon className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-semibold tracking-tight text-slate-50">Job Mail Agent</h1>
              <p className="truncate text-xs text-slate-400">{data.email}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={scanNow}
              disabled={scanning || disconnecting}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-70"
            >
              {scanning ? <Spinner /> : <RefreshIcon className="h-4 w-4" />}
              {scanning ? "Scanning…" : "Scan now"}
            </button>
            <button
              type="button"
              onClick={disconnect}
              disabled={scanning || disconnecting}
              className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-medium text-slate-300 transition hover:border-slate-600 hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-70"
            >
              {disconnecting ? "Disconnecting…" : "Disconnect"}
            </button>
          </div>
        </header>

        <section className="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-800 bg-slate-900 px-4 py-3 text-sm shadow-sm">
          <div className="flex items-center gap-2 text-slate-300">
            <ClockIcon className="h-4 w-4 shrink-0 text-slate-500" />
            <span>
              {data.lastScanLabel ? (
                <>
                  Last scanned <span className="font-medium text-slate-100">{data.lastScanLabel}</span>
                </>
              ) : (
                "Not scanned yet"
              )}
            </span>
            {data.lastScanFound > 0 && (
              <span className="rounded-full bg-indigo-500/15 px-2 py-0.5 text-xs font-medium text-indigo-300">
                {data.lastScanFound} new update{data.lastScanFound === 1 ? "" : "s"}
              </span>
            )}
          </div>
          <span className="text-xs text-slate-500">Auto-checks every 30 min · read-only Gmail</span>
        </section>

        {!data.cronReady && (
          <p className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-300">
            Auto-scan is not armed yet. Add <code className="font-medium">CRON_SECRET</code> to Vercel, then set the same
            value in the Supabase cron job. Scan now still works.
          </p>
        )}
        {notice && <p className="mt-3 rounded-xl bg-indigo-500/15 px-4 py-2.5 text-sm text-indigo-200">{notice}</p>}
        {error && (
          <p className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-300">{error}</p>
        )}

        <section className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatCard label="Companies" value={data.companies.length} />
          <StatCard label="In progress" value={counts.active} />
          <StatCard label="Interviews" value={counts.interview} />
          <StatCard label="Offers" value={counts.offer} />
        </section>

        <nav className="mt-6 flex flex-wrap items-center gap-1.5" aria-label="Filter companies by stage">
          {FILTERS.map((f) => {
            const active = filter === f.key;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                aria-pressed={active}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition ${
                  active
                    ? "bg-indigo-500 text-white shadow-sm"
                    : "border border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600 hover:text-slate-100"
                }`}
              >
                {f.label}
                <span
                  className={`rounded-full px-1.5 text-xs tabular-nums ${
                    active ? "bg-white/20 text-white" : "bg-slate-800 text-slate-400"
                  }`}
                >
                  {counts[f.key]}
                </span>
              </button>
            );
          })}
        </nav>

        <section className="mt-4 space-y-3">
          {data.companies.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-900/60 px-6 py-12 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-300">
                <MailIcon className="h-6 w-6" />
              </div>
              <h2 className="mt-4 text-base font-semibold text-slate-100">No job updates found yet</h2>
              <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-400">
                The agent checked your Gmail and found no real application updates. New email is scanned every 30
                minutes. Press <span className="font-medium text-slate-200">Scan now</span> to check again.
              </p>
            </div>
          ) : visible.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/60 px-6 py-10 text-center text-sm text-slate-400">
              No companies in this view.
            </div>
          ) : (
            visible.map((company) => (
              <CompanyCard
                key={company.id}
                company={company}
                open={openId === company.id}
                onToggle={() => setOpenId((current) => (current === company.id ? null : company.id))}
              />
            ))
          )}
        </section>

        <footer className="mt-10 pb-4 text-center text-xs text-slate-500">
          Read-only Gmail access. The agent never sends, deletes, or changes your email.
        </footer>
      </div>
    </main>
  );
}

function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900 px-4 py-3.5 shadow-sm">
      <p className="text-[11px] font-medium tracking-wide text-slate-500 uppercase">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-50 tabular-nums">{value}</p>
    </div>
  );
}

function CompanyCard({
  company,
  open,
  onToggle,
}: {
  company: CompanyView;
  open: boolean;
  onToggle: () => void;
}) {
  const latest = company.updates[0];
  const initial = company.name.trim().charAt(0).toUpperCase() || "?";
  const subtitle = [company.role, company.location].filter(Boolean).join(" · ");

  return (
    <article className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-sm transition hover:border-slate-700">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-start gap-3 px-4 py-4 text-left sm:px-5">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-sm font-semibold text-slate-300">
          {initial}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate font-semibold text-slate-100">{company.name}</h3>
            <StatusBadge type={company.status} label={company.statusLabel} />
          </div>
          {subtitle && <p className="mt-0.5 truncate text-sm text-slate-400">{subtitle}</p>}
          <p className="mt-1.5 text-sm leading-5 text-slate-300">{latest.summary}</p>
          {latest.nextSteps && <p className="mt-1 text-xs text-amber-300">Next step: {latest.nextSteps}</p>}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1 text-right">
          <span className="text-xs whitespace-nowrap text-slate-400">{latest.receivedLabel}</span>
          <span className="text-xs whitespace-nowrap text-slate-500">
            {company.updatesCount} update{company.updatesCount === 1 ? "" : "s"}
          </span>
          <ChevronIcon className={`h-4 w-4 text-slate-500 transition-transform ${open ? "rotate-180" : ""}`} />
        </div>
      </button>

      {open && (
        <div className="border-t border-slate-800 bg-slate-950/50 px-4 py-4 sm:px-5">
          <ol className="space-y-4">
            {company.updates.map((update) => (
              <li key={update.id} className="flex gap-3">
                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-indigo-400" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <StatusBadge type={update.type} label={update.typeLabel} />
                    <span>{update.receivedFull}</span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{update.sender}</span>
                  </div>
                  <p className="mt-1 text-sm leading-5 text-slate-200">{update.summary}</p>
                  {update.nextSteps && <p className="mt-1 text-sm text-amber-300">Next step: {update.nextSteps}</p>}
                  {update.subject && <p className="mt-1 truncate text-xs text-slate-500">“{update.subject}”</p>}
                  {update.gmailLink && (
                    <a
                      href={update.gmailLink}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-indigo-400 hover:text-indigo-300"
                    >
                      Open in Gmail
                      <ArrowIcon className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}
    </article>
  );
}
