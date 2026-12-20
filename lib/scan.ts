import type { SupabaseClient } from "@supabase/supabase-js";
import { classifyEmailWithRetry, type JobUpdate } from "./classify";
import { decrypt, encrypt } from "./crypto";
import { getMessage, listMessageIds, refreshAccessToken, type ParsedEmail } from "./google";
import { getSupabase } from "./supabase";

const INITIAL_LOOKBACK_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_MESSAGES_PER_RUN = 60;
// Stop taking new emails after this time, so the request finishes before the 60s limit.
const TIME_BUDGET_MS = 45_000;
const CONCURRENCY = 4;

type AccountRow = {
  id: number;
  email: string;
  refresh_token: string;
  access_token: string;
  access_token_expires_at: string;
  scan_cursor_ms: number | null;
  last_scan_at: string | null;
  last_scan_found: number;
};

export type ScanResult = {
  scanned: number;
  jobUpdates: number;
  newCompanies: number;
  skipped: number;
  emailsRemaining: boolean;
  lastScanAt: string;
};

export function normalizeCompanyName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ");
  const stripped = base
    .replace(
      /\b(inc|incorporated|llc|ltd|limited|corp|corporation|co|company|gmbh|plc|pvt|private|llp|sa|ag|srl)\b/g,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();
  return stripped || base.replace(/\s+/g, " ").trim() || "unknown";
}

export function describeScanError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (/invalid_grant|Token has been expired or revoked/i.test(message)) {
    return "Gmail access expired or was removed. Disconnect and connect Gmail again.";
  }
  if (/Gmail is not connected/i.test(message)) {
    return "Gmail is not connected yet.";
  }
  if (/rate limit|429/i.test(message)) {
    return "A service is busy right now. Try again in a minute.";
  }
  return "Scan failed. Try again in a minute.";
}

async function getValidAccessToken(supabase: SupabaseClient, account: AccountRow): Promise<string> {
  let refreshToken: string;
  try {
    refreshToken = decrypt(account.refresh_token);
  } catch {
    throw new Error("Stored Gmail token cannot be decrypted. Check APP_SECRET, then reconnect Gmail.");
  }

  if (new Date(account.access_token_expires_at).getTime() > Date.now() + 60_000) {
    try {
      return decrypt(account.access_token);
    } catch {
      // Fall through to a token refresh.
    }
  }

  const tokens = await refreshAccessToken(refreshToken);
  const patch: Record<string, unknown> = {
    access_token: encrypt(tokens.access_token),
    access_token_expires_at: new Date(Date.now() + tokens.expires_in * 1000).toISOString(),
    updated_at: new Date().toISOString(),
  };
  if (tokens.refresh_token) patch.refresh_token = encrypt(tokens.refresh_token);
  const { error } = await supabase.from("accounts").update(patch).eq("id", 1);
  if (error) console.error("[scan] could not save refreshed token:", error.message);
  return tokens.access_token;
}

async function saveJobUpdate(
  supabase: SupabaseClient,
  email: ParsedEmail,
  job: JobUpdate,
): Promise<{ newCompany: boolean }> {
  const normalized = normalizeCompanyName(job.company);
  let companyId: string | null = null;
  let newCompany = false;

  const { data: existing, error: findError } = await supabase
    .from("companies")
    .select("id")
    .eq("normalized_name", normalized)
    .maybeSingle();
  if (findError) throw new Error(findError.message);
  if (existing) companyId = existing.id as string;

  if (!companyId) {
    const { data: inserted, error: insertError } = await supabase
      .from("companies")
      .insert({ name: job.company, normalized_name: normalized })
      .select("id")
      .single();
    if (insertError && insertError.code === "23505") {
      const { data: again, error: againError } = await supabase
        .from("companies")
        .select("id")
        .eq("normalized_name", normalized)
        .maybeSingle();
      if (againError || !again) throw new Error(againError?.message ?? "Could not load company.");
      companyId = again.id as string;
    } else if (insertError || !inserted) {
      throw new Error(insertError?.message ?? "Could not save company.");
    } else {
      companyId = inserted.id as string;
      newCompany = true;
    }
  }

  const { error: updateError } = await supabase.from("updates").insert({
    company_id: companyId,
    gmail_message_id: email.id,
    gmail_thread_id: email.threadId,
    update_type: job.updateType,
    role: job.role,
    location: job.location,
    summary: job.summary,
    next_steps: job.nextSteps,
    subject: email.subject || null,
    from_name: email.fromName || null,
    from_email: email.fromEmail || null,
    received_at: email.receivedAt.toISOString(),
  });
  if (updateError && updateError.code !== "23505") throw new Error(updateError.message);
  return { newCompany: newCompany && !updateError };
}

export async function runScan(): Promise<ScanResult> {
  const supabase = getSupabase();

  const { data: accountData, error: accountError } = await supabase
    .from("accounts")
    .select("*")
    .eq("id", 1)
    .maybeSingle();
  if (accountError) throw new Error(accountError.message);
  const account = accountData as AccountRow | null;
  if (!account) throw new Error("Gmail is not connected yet.");

  const token = await getValidAccessToken(supabase, account);

  const now = Date.now();
  const cursorMs = account.scan_cursor_ms ?? now - INITIAL_LOOKBACK_MS;
  const afterSeconds = Math.floor(cursorMs / 1000) - 120;
  // Search all mail folders and tabs (Primary, Updates, Promotions, and so on).
  // Only spam and trash are left out.
  const query = `after:${afterSeconds} -in:spam -in:trash`;

  const ids = await listMessageIds(token, query, 100);

  if (ids.length === 0) {
    const lastScanAt = new Date().toISOString();
    const { error } = await supabase
      .from("accounts")
      .update({ scan_cursor_ms: now, last_scan_at: lastScanAt, last_scan_found: 0, updated_at: lastScanAt })
      .eq("id", 1);
    if (error) throw new Error(error.message);
    return { scanned: 0, jobUpdates: 0, newCompanies: 0, skipped: 0, emailsRemaining: false, lastScanAt };
  }

  const processed = new Set<string>();
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const { data, error } = await supabase.from("processed_emails").select("gmail_message_id").in("gmail_message_id", chunk);
    if (error) throw new Error(error.message);
    for (const row of (data ?? []) as { gmail_message_id: string }[]) processed.add(row.gmail_message_id);
  }

  const pendingAll = ids.filter((id) => !processed.has(id));
  const remaining = pendingAll.length > MAX_MESSAGES_PER_RUN;
  // Gmail lists ids newest first, so new email is checked before the old backlog.
  const queue = pendingAll.slice(0, MAX_MESSAGES_PER_RUN);
  const deadline = Date.now() + TIME_BUDGET_MS;

  const progress = {
    scanned: 0,
    jobUpdates: 0,
    newCompanies: 0,
    skipped: 0,
    maxDate: cursorMs,
    failed: false,
  };

  const worker = async (): Promise<void> => {
    for (;;) {
      if (Date.now() > deadline) return;
      const id = queue.shift();
      if (!id) return;

      let email: ParsedEmail | null;
      try {
        email = await getMessage(token, id);
      } catch (err) {
        console.error(`[scan] could not fetch message ${id}`, err);
        progress.failed = true;
        continue;
      }
      if (!email) {
        // Message was deleted before we could read it. Do not retry it.
        const { error } = await supabase.from("processed_emails").insert({ gmail_message_id: id, outcome: "not_found" });
        if (error && error.code !== "23505") console.error(`[scan] could not record deleted message ${id}`, error.message);
        continue;
      }

      let job: JobUpdate | null;
      try {
        job = await classifyEmailWithRetry(email);
      } catch (err) {
        console.error(`[scan] could not classify message ${id}`, err);
        progress.failed = true;
        continue;
      }

      try {
        let savedNewCompany = false;
        if (job) {
          const saved = await saveJobUpdate(supabase, email, job);
          savedNewCompany = saved.newCompany;
        }
        const { error } = await supabase
          .from("processed_emails")
          .insert({ gmail_message_id: id, outcome: job ? "job_update" : "not_job" });
        if (error && error.code !== "23505") throw new Error(error.message);

        progress.scanned += 1;
        if (job) {
          progress.jobUpdates += 1;
          if (savedNewCompany) progress.newCompanies += 1;
        } else {
          progress.skipped += 1;
        }
        progress.maxDate = Math.max(progress.maxDate, email.receivedAt.getTime());
      } catch (err) {
        console.error(`[scan] could not save message ${id}`, err);
        progress.failed = true;
      }
    }
  };

  const workerCount = Math.min(CONCURRENCY, queue.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  const moreRemaining = remaining || queue.length > 0;
  const lastScanAt = new Date().toISOString();
  let cursorAfter: number | null = account.scan_cursor_ms;
  if (!progress.failed && !moreRemaining) {
    // Move the cursor only when the backlog is fully checked.
    // If any message failed, keep the old cursor so the failed one is retried on the next scan.
    cursorAfter = now;
  } else if (cursorAfter === null) {
    cursorAfter = cursorMs;
  }

  const { error: saveError } = await supabase
    .from("accounts")
    .update({
      last_scan_at: lastScanAt,
      last_scan_found: progress.jobUpdates,
      scan_cursor_ms: cursorAfter,
      updated_at: lastScanAt,
    })
    .eq("id", 1);
  if (saveError) throw new Error(saveError.message);

  return {
    scanned: progress.scanned,
    jobUpdates: progress.jobUpdates,
    newCompanies: progress.newCompanies,
    skipped: progress.skipped,
    emailsRemaining: moreRemaining,
    lastScanAt,
  };
}
