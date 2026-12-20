import { NextResponse } from "next/server";
import { CORE_ENV, missingEnv } from "@/lib/env";
import { describeScanError, runScan } from "@/lib/scan";
import { getSessionEmail } from "@/lib/session";
import { getSupabase } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST() {
  const missing = missingEnv(CORE_ENV);
  if (missing.length > 0) {
    return NextResponse.json({ error: `Missing environment variables: ${missing.join(", ")}` }, { status: 503 });
  }

  const email = await getSessionEmail();
  if (!email) {
    return NextResponse.json({ error: "Not signed in. Connect Gmail first." }, { status: 401 });
  }

  try {
    const supabase = getSupabase();
    const { data: accountData, error: accountError } = await supabase
      .from("accounts")
      .select("email")
      .eq("id", 1)
      .maybeSingle();
    if (accountError) throw new Error(accountError.message);
    const account = accountData as { email: string } | null;
    if (!account || account.email !== email) {
      return NextResponse.json({ error: "Gmail is not connected." }, { status: 401 });
    }

    const result = await runScan();
    return NextResponse.json(result);
  } catch (err) {
    console.error("[api/scan] scan failed:", err);
    return NextResponse.json({ error: describeScanError(err) }, { status: 500 });
  }
}
