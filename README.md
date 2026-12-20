# Job Mail Agent

Scans Gmail for updates on job applications you already sent, drops job alerts and promotions, and shows a simple dashboard by company. It runs on Vercel with Supabase, and scans every 30 minutes even when your PC is off.

## What it does

- Connects Gmail with read-only OAuth (`gmail.readonly`). It cannot send, delete, or change email.
- Checks new inbox email every 30 minutes (Promotions, Social, Forums, Spam, Trash, and your sent mail are skipped).
- Uses OpenAI to keep only real application updates: Applied, Interview, Assessment, Offer, Rejected, and Reply.
  Job alerts, "multiple openings" emails, newsletters, courses, ads, and cold recruiter outreach are dropped.
- Dashboard shows companies, role, location, stage, a short summary, the next step, the full history, and a link to the original email.
- Gmail tokens are encrypted with `APP_SECRET`. The dashboard is protected by a signed cookie set after you connect Gmail.
- Supabase tables have Row Level Security on with no public policies, so only the server service-role key can read or write them.

## Stack

Next.js (App Router) · Supabase Postgres · Gmail API · OpenAI · Vercel

## 1. Set up Supabase

1. Create a project at supabase.com (free plan is enough). Wait until the project is ready.
2. In the left sidebar, open **SQL Editor**, press **New query**, paste the content of `supabase/schema.sql`, and press **Run**. The result should say "Success".
3. Open **Project Settings → API Keys**. Copy the **Project URL** and the **secret key** (`sb_secret_…`). On older projects this key is under the **Legacy API keys** tab and is called **service_role**.
   Keep this key on the server only. Never put it in client code.

## 2. Set up Google OAuth (Gmail, read-only)

1. Open console.cloud.google.com and create a project.
2. **APIs & Services → Library**: enable **Gmail API**.
3. **OAuth consent screen**: choose **External**, add your Gmail as a test user, and add scopes `openid`, `email`, `https://www.googleapis.com/auth/gmail.readonly`.
4. **Credentials → Create credentials → OAuth client ID → Web application**.
5. Add these **Authorized redirect URIs**:
   - `http://localhost:3000/api/auth/google/callback`
   - `https://YOUR-APP.vercel.app/api/auth/google/callback` (your real Vercel domain)
6. Copy the **Client ID** and **Client secret**.

Note: while the consent screen stays in **Testing**, Google expires refresh tokens after 7 days, so you must reconnect every week. To avoid that, press **Publish app** on the consent screen. For personal use you can keep the app unverified and click **Advanced → Go to … (unsafe)** at sign-in.

## 3. Fill environment variables

Copy `.env.example` to `.env.local` (local) or add the same names in Vercel (live).

| Variable | Where to get it |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase secret key (`sb_secret_…`) or legacy service_role key |
| `GOOGLE_CLIENT_ID` | Google OAuth client |
| `GOOGLE_CLIENT_SECRET` | Google OAuth client |
| `OPENAI_API_KEY` | Your OpenAI API key |
| `OPENAI_MODEL` | Optional. Default `gpt-4o-mini` |
| `APP_SECRET` | Random secret. Run `openssl rand -hex 32` (or `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) |
| `CRON_SECRET` | Random secret. Use a different value from `APP_SECRET` |

## 4. Run locally

```bash
npm install
npm run dev
```

Open http://localhost:3000, press **Connect Gmail**, and approve read-only access. The first scan looks back 90 days. Press **Scan now** to run a scan at once.

## 5. Deploy to Vercel

1. Push this folder to a GitHub repository.
2. On vercel.com, **Add New → Project** and import the repository.
3. Add every variable from step 3 to **Production** (and Preview if you want).
4. Deploy.
5. Add `https://YOUR-APP.vercel.app/api/auth/google/callback` to the Google OAuth client redirect URIs.
6. Open the site, connect Gmail, and press **Scan now** once.

## 6. Schedule a scan every 30 minutes

Vercel Cron on the Hobby plan runs only once per day. Use Supabase Cron (free) or Vercel Pro.

**Option A: Supabase Cron (free, recommended)**

1. In Supabase: **Database → Extensions**, search for `pg_cron` and `pg_net`, and enable both.
2. In **SQL Editor**, run this with your Vercel domain and the same value as `CRON_SECRET`:

```sql
select cron.schedule('scan-job-emails', '*/30 * * * *', $$
  select net.http_get(
    url := 'https://YOUR-APP.vercel.app/api/cron/scan',
    headers := jsonb_build_object('Authorization', 'Bearer YOUR_CRON_SECRET'),
    timeout_milliseconds := 55000
  );
$$);
```

Check the job with `select * from cron.job;`. Remove it with `select cron.unschedule('scan-job-emails');`.

**Option B: Vercel Cron (Pro plan)**

Add a file named `vercel.json`:

```json
{
  "crons": [{ "path": "/api/cron/scan", "schedule": "*/30 * * * *" }]
}
```

Vercel sends `Authorization: Bearer $CRON_SECRET` automatically.

## How scanning works

- First scan looks back 90 days. Later scans only read email newer than the last saved point.
- Each scan handles up to 20 new emails to stay inside one serverless call. If more are waiting, the next scan continues.
- Already-read emails are remembered in `processed_emails`, so nothing is analyzed twice.
- A message that fails is retried on the next scan. Messages deleted before reading are skipped.
- The dashboard **Scan now** button runs the same scan on demand (60 second limit).

## Troubleshooting

- **"Gmail access expired" or `invalid_grant`**: remove access at myaccount.google.com/permissions, press **Disconnect** on the dashboard, then **Connect Gmail** again. Also check that the consent screen is published (see step 2).
- **"Google did not send a long-lived token"**: remove access at myaccount.google.com/permissions, then connect again.
- **Redirect URI mismatch**: the exact origin plus `/api/auth/google/callback` must be listed in the Google OAuth client.
- **"Auto-scan is not armed yet"**: add `CRON_SECRET` in Vercel and use the same value in the Supabase cron SQL.
- **Setup screen lists missing variables**: add them to `.env.local` (or Vercel) and restart or redeploy.

## Main files

- `app/page.tsx` — connect screen and dashboard data
- `app/dashboard.tsx` — dashboard UI
- `app/api/auth/google/` — Gmail OAuth start and callback
- `app/api/auth/disconnect/route.ts` — disconnect and delete stored data
- `app/api/scan/route.ts` — manual scan for the dashboard
- `app/api/cron/scan/route.ts` — scheduled scan
- `lib/google.ts` — Gmail API calls and email parsing
- `lib/classify.ts` — OpenAI prompt and structured output
- `lib/scan.ts` — scan loop, company matching, saving
- `supabase/schema.sql` — tables, RLS, cron example
