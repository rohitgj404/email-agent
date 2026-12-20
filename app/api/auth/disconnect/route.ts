import { NextResponse } from "next/server";
import { decrypt } from "@/lib/crypto";
import { CORE_ENV, missingEnv } from "@/lib/env";
import { revokeToken } from "@/lib/google";
import { clearSessionCookie, getSessionEmail } from "@/lib/session";
import { getSupabase } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  const email = await getSessionEmail();
  if (!email) {
    const res = NextResponse.json({ ok: true });
    clearSessionCookie(res);
    return res;
  }
  if (missingEnv(CORE_ENV).length > 0) {
    return NextResponse.json({ error: "App is not configured." }, { status: 503 });
  }

  try {
    const supabase = getSupabase();
    const { data: accountData, error: loadError } = await supabase
      .from("accounts")
      .select("email, refresh_token")
      .eq("id", 1)
      .maybeSingle();
    if (loadError) throw new Error(loadError.message);
    const account = accountData as { email: string; refresh_token: string } | null;

    if (account && account.email === email) {
      try {
        await revokeToken(decrypt(account.refresh_token));
      } catch {
        // The Google token may already be revoked. Continue with local cleanup.
      }
      const results = [
        await supabase.from("updates").delete().not("id", "is", null),
        await supabase.from("companies").delete().not("id", "is", null),
        await supabase.from("processed_emails").delete().neq("gmail_message_id", ""),
        await supabase.from("accounts").delete().eq("id", 1),
      ];
      const failed = results.find((result) => result.error);
      if (failed?.error) throw new Error(failed.error.message);
    }

    const res = NextResponse.json({ ok: true });
    clearSessionCookie(res);
    return res;
  } catch (err) {
    console.error("[auth] disconnect failed:", err);
    return NextResponse.json({ error: "Could not delete saved data. Try again." }, { status: 500 });
  }
}
