import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { sign, verifySignature } from "./crypto";

const COOKIE_NAME = "jma_session";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

function isSecure(): boolean {
  return process.env.NODE_ENV === "production";
}

export async function getSessionEmail(): Promise<string | null> {
  const store = await cookies();
  const raw = store.get(COOKIE_NAME)?.value;
  if (!raw) return null;
  const splitAt = raw.lastIndexOf(".");
  if (splitAt <= 0) return null;
  const encodedEmail = raw.slice(0, splitAt);
  const signature = raw.slice(splitAt + 1);
  let email: string;
  try {
    email = decodeURIComponent(encodedEmail);
  } catch {
    return null;
  }
  return verifySignature(email, signature) ? email : null;
}

export function setSessionCookie(res: NextResponse, email: string): void {
  res.cookies.set(COOKIE_NAME, `${encodeURIComponent(email)}.${sign(email)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecure(),
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecure(),
    path: "/",
    maxAge: 0,
  });
}
