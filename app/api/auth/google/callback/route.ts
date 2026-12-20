import { NextResponse, type NextRequest } from "next/server";
import { encrypt } from "@/lib/crypto";
import { CORE_ENV, missingEnv } from "@/lib/env";
import { exchangeCode, getUserInfo } from "@/lib/google";
import { setSessionCookie } from "@/lib/session";
import { getSupabase } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin;

  const fail = (code: string) => {
    const res = NextResponse.redirect(new URL(`/?error=${encodeURIComponent(code)}`, origin));
    res.cookies.set("jma_oauth_state", "", { path: "/", maxAge: 0 });
    return res;
  };

  if (missingEnv(CORE_ENV).length > 0) return fail("not_configured");
  if (req.nextUrl.searchParams.get("error")) return fail("access_denied");

  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const savedState = req.cookies.get("jma_oauth_state")?.value;
  if (!code || !state || !savedState || state !== savedState) return fail("state");

  try {
    const tokens = await exchangeCode(code, origin);
    const user = await getUserInfo(tokens.access_token);
    if (!tokens.refresh_token) return fail("no_refresh_token");

    const supabase = getSupabase();
    const { data: existingData, error: existingError } = await supabase
      .from("accounts")
      .select("id, email, scan_cursor_ms")
      .eq("id", 1)
      .maybeSingle();
    if (existingError) throw new Error(existingError.message);
    const existing = existingData as { id: number; email: string; scan_cursor_ms: number | null } | null;

    const sameEmail = existing?.email === user.email;
    if (existing && !sameEmail) {
      // A different Gmail account was connected. Remove the old account's data.
      await supabase.from("updates").delete().not("id", "is", null);
      await supabase.from("companies").delete().not("id", "is", null);
      await supabase.from("processed_emails").delete().neq("gmail_message_id", "");
      await supabase.from("accounts").delete().eq("id", 1);
    }

    const nowIso = new Date().toISOString();
    const { error: saveError } = await supabase.from("accounts").upsert(
      {
        id: 1,
        email: user.email,
        refresh_token: encrypt(tokens.refresh_token),
        access_token: encrypt(tokens.access_token),
        access_token_expires_at: new Date(Date.now() + tokens.expires_in * 1000).toISOString(),
        scan_cursor_ms: sameEmail ? (existing?.scan_cursor_ms ?? null) : null,
        updated_at: nowIso,
      },
      { onConflict: "id" },
    );
    if (saveError) throw new Error(saveError.message);

    const res = NextResponse.redirect(new URL("/", origin));
    res.cookies.set("jma_oauth_state", "", { path: "/", maxAge: 0 });
    setSessionCookie(res, user.email);
    return res;
  } catch (err) {
    console.error("[auth] Gmail connect failed:", err);
    return fail("connect_failed");
  }
}
