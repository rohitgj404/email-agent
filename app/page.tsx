import { CORE_ENV, SCHEDULE_ENV, missingEnv } from "@/lib/env";
import { formatDate, formatRelative } from "@/lib/format";
import { getSessionEmail } from "@/lib/session";
import { getSupabase } from "@/lib/supabase";
import {
  TYPE_LABEL,
  UPDATE_TYPES,
  type CompanyView,
  type DashboardData,
  type UpdateType,
  type UpdateView,
} from "@/lib/types";
import Dashboard from "./dashboard";

export const dynamic = "force-dynamic";

type AccountRow = { email: string; last_scan_at: string | null; last_scan_found: number };

type UpdateRow = {
  id: string;
  company_id: string;
  update_type: string;
  role: string | null;
  location: string | null;
  summary: string;
  next_steps: string | null;
  subject: string | null;
  from_name: string | null;
  from_email: string | null;
  received_at: string;
  gmail_thread_id: string | null;
};

const ERROR_MESSAGES: Record<string, string> = {
  access_denied: "Gmail access was cancelled. Connect again to continue.",
  state: "The sign-in link expired. Try again.",
  no_refresh_token:
    "Google did not send a long-lived token. Remove access for this app at myaccount.google.com/permissions, then connect again.",
  connect_failed: "Could not connect Gmail. Try again.",
  not_configured: "The app is not configured yet.",
};

function toUpdateType(value: string): UpdateType {
  return (UPDATE_TYPES as readonly string[]).includes(value) ? (value as UpdateType) : "follow_up";
}

export default async function Home({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const params = await searchParams;
  const missing = missingEnv(CORE_ENV);
  if (missing.length > 0) return <SetupView missing={missing} />;

  const sessionEmail = await getSessionEmail();
  if (!sessionEmail) return <ConnectView error={params.error} />;

  let supabase;
  try {
    supabase = getSupabase();
  } catch (err) {
    return <ErrorView message={err instanceof Error ? err.message : "Database is not configured."} />;
  }

  const { data: accountData, error: accountError } = await supabase
    .from("accounts")
    .select("email, last_scan_at, last_scan_found")
    .eq("id", 1)
    .maybeSingle();
  if (accountError) return <ErrorView message="Could not load your account. Check the Supabase setup." />;
  const account = accountData as AccountRow | null;
  if (!account || account.email !== sessionEmail) return <ConnectView error={params.error} />;

  const [companiesRes, updatesRes] = await Promise.all([
    supabase.from("companies").select("id, name").order("created_at", { ascending: false }),
    supabase
      .from("updates")
      .select(
        "id, company_id, update_type, role, location, summary, next_steps, subject, from_name, from_email, received_at, gmail_thread_id",
      )
      .order("received_at", { ascending: false }),
  ]);
  if (companiesRes.error || updatesRes.error) {
    return <ErrorView message="Could not load job updates. Check the Supabase setup." />;
  }

  const updateRows = (updatesRes.data ?? []) as UpdateRow[];
  const byCompany = new Map<string, UpdateRow[]>();
  for (const row of updateRows) {
    const list = byCompany.get(row.company_id);
    if (list) list.push(row);
    else byCompany.set(row.company_id, [row]);
  }

  const items: { view: CompanyView; sortKey: number }[] = [];
  for (const company of (companiesRes.data ?? []) as { id: string; name: string }[]) {
    const rows = byCompany.get(company.id);
    if (!rows || rows.length === 0) continue;

    const updates: UpdateView[] = rows.map((row) => {
      const type = toUpdateType(row.update_type);
      return {
        id: row.id,
        type,
        typeLabel: TYPE_LABEL[type],
        summary: row.summary,
        nextSteps: row.next_steps || null,
        subject: row.subject ?? "",
        sender: row.from_name || row.from_email || "Unknown sender",
        receivedLabel: formatRelative(row.received_at),
        receivedFull: formatDate(row.received_at),
        gmailLink: row.gmail_thread_id
          ? `https://mail.google.com/mail/u/0/#all/${encodeURIComponent(row.gmail_thread_id)}`
          : null,
      };
    });

    const status = updates[0].type;
    items.push({
      sortKey: new Date(rows[0].received_at).getTime(),
      view: {
        id: company.id,
        name: company.name,
        role: rows.find((row) => row.role)?.role ?? null,
        location: rows.find((row) => row.location)?.location ?? null,
        status,
        statusLabel: TYPE_LABEL[status],
        updatesCount: updates.length,
        updates,
      },
    });
  }
  items.sort((a, b) => b.sortKey - a.sortKey);

  const data: DashboardData = {
    email: account.email,
    lastScanLabel: account.last_scan_at ? formatRelative(account.last_scan_at) : null,
    lastScanFound: account.last_scan_found ?? 0,
    cronReady: missingEnv(SCHEDULE_ENV).length === 0,
    companies: items.map((item) => item.view),
  };

  return <Dashboard data={data} />;
}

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

function CheckIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.7-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.2 0 5.9-1.1 7.9-2.9l-3.9-3c-1.1.7-2.4 1.2-4 1.2-3.1 0-5.7-2.1-6.6-4.9H1.4v3.1C3.4 21.3 7.4 24 12 24z"
      />
      <path fill="#FBBC05" d="M5.4 14.4c-.2-.7-.4-1.5-.4-2.4s.1-1.7.4-2.4V6.5H1.4C.5 8.2 0 10 0 12s.5 3.8 1.4 5.5l4-3.1z" />
      <path
        fill="#EA4335"
        d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4C17.9 1.2 15.2 0 12 0 7.4 0 3.4 2.7 1.4 6.5l4 3.1C6.3 6.9 8.9 4.8 12 4.8z"
      />
    </svg>
  );
}

function ConnectView({ error }: { error?: string }) {
  const message = error ? (ERROR_MESSAGES[error] ?? "Could not connect Gmail. Try again.") : null;
  const points = [
    "Read-only Gmail access. The agent cannot send, delete, or change email.",
    "AI keeps only real updates on jobs you applied to. Job alerts and ads are dropped.",
    "Scans every 30 minutes and updates the dashboard by itself.",
    "Shows companies, roles, stages, summaries, and next steps.",
  ];

  return (
    <main className="flex min-h-screen items-center justify-center bg-[radial-gradient(ellipse_at_top,#1e1b4b_0%,#020617_50%,#020617_100%)] px-4 py-12">
      <div className="w-full max-w-lg rounded-3xl border border-slate-800 bg-slate-900/80 p-7 shadow-2xl shadow-black/40 sm:p-9">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-500 text-white shadow-sm">
            <MailIcon className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-50">Job Mail Agent</h1>
            <p className="text-sm text-slate-400">Your job applications, sorted from Gmail.</p>
          </div>
        </div>

        <p className="mt-6 text-[15px] leading-6 text-slate-300">
          Connect your Gmail account. The agent reads your emails, keeps only real updates about jobs you applied to,
          and builds a simple dashboard of companies and stages.
        </p>

        <ul className="mt-5 space-y-3 text-sm text-slate-300">
          {points.map((point) => (
            <li key={point} className="flex gap-2.5">
              <CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-indigo-400" />
              <span>{point}</span>
            </li>
          ))}
        </ul>

        {message && (
          <p className="mt-5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">{message}</p>
        )}

        <a
          href="/api/auth/google"
          className="mt-7 flex w-full items-center justify-center gap-2.5 rounded-xl bg-indigo-500 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-400"
        >
          <GoogleIcon className="h-4 w-4" />
          Connect Gmail
        </a>
        <p className="mt-4 text-center text-xs text-slate-500">
          You can disconnect and delete all stored data at any time.
        </p>
      </div>
    </main>
  );
}

function SetupView({ missing }: { missing: string[] }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-12">
      <div className="w-full max-w-xl rounded-3xl border border-slate-800 bg-slate-900 p-7 shadow-sm sm:p-9">
        <h1 className="text-xl font-semibold text-slate-50">Finish setup first</h1>
        <p className="mt-2 text-sm text-slate-300">
          The app needs these environment variables. Add them to{" "}
          <code className="rounded bg-slate-800 px-1.5 py-0.5 text-xs">.env.local</code> for local use, or to your
          Vercel project for the live site.
        </p>
        <ul className="mt-4 grid gap-2 sm:grid-cols-2">
          {missing.map((name) => (
            <li key={name}>
              <code className="block rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-300">
                {name}
              </code>
            </li>
          ))}
        </ul>
        <ol className="mt-6 list-decimal space-y-2 pl-5 text-sm text-slate-300">
          <li>
            Run the SQL in <code className="rounded bg-slate-800 px-1.5 py-0.5 text-xs">supabase/schema.sql</code> in
            your Supabase project.
          </li>
          <li>Create a Google OAuth client and enable the Gmail API.</li>
          <li>
            Fill in the values. The <code className="rounded bg-slate-800 px-1.5 py-0.5 text-xs">README.md</code> has
            every step.
          </li>
          <li>Restart the dev server, or redeploy on Vercel.</li>
        </ol>
      </div>
    </main>
  );
}

function ErrorView({ message }: { message: string }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-12">
      <div className="w-full max-w-md rounded-3xl border border-rose-500/30 bg-slate-900 p-7 text-center shadow-sm">
        <h1 className="text-lg font-semibold text-slate-50">Something went wrong</h1>
        <p className="mt-2 text-sm text-slate-300">{message}</p>
      </div>
    </main>
  );
}
