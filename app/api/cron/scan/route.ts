import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getEnv } from "@/lib/env";
import { describeScanError, runScan } from "@/lib/scan";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const env = getEnv();
  if (!env.cronSecret) {
    return NextResponse.json({ error: "CRON_SECRET is not set." }, { status: 503 });
  }

  const provided = Buffer.from(req.headers.get("authorization") ?? "", "utf8");
  const expected = Buffer.from(`Bearer ${env.cronSecret}`, "utf8");
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    const result = await runScan();
    return NextResponse.json(result);
  } catch (err) {
    console.error("[api/cron/scan] scan failed:", err);
    return NextResponse.json({ error: describeScanError(err) }, { status: 500 });
  }
}
