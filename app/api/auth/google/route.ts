import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { CORE_ENV, missingEnv } from "@/lib/env";
import { buildAuthUrl } from "@/lib/google";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const missing = missingEnv(CORE_ENV);
  if (missing.length > 0) {
    return NextResponse.json({ error: `Missing environment variables: ${missing.join(", ")}` }, { status: 503 });
  }

  const origin = req.nextUrl.origin;
  const state = randomBytes(16).toString("hex");
  const res = NextResponse.redirect(buildAuthUrl(origin, state));
  res.cookies.set("jma_oauth_state", state, {
    httpOnly: true,
    sameSite: "lax",
    secure: origin.startsWith("https://"),
    path: "/",
    maxAge: 600,
  });
  return res;
}
