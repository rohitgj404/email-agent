import { getEnv } from "./env";

const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me";

export const GOOGLE_SCOPES = ["openid", "email", "https://www.googleapis.com/auth/gmail.readonly"];

export class GmailApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "GmailApiError";
    this.status = status;
  }
}

export type TokenResponse = {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  scope?: string;
  token_type?: string;
};

export type ParsedEmail = {
  id: string;
  threadId: string;
  subject: string;
  fromName: string;
  fromEmail: string;
  receivedAt: Date;
  snippet: string;
  bodyText: string;
};

type GmailHeader = { name?: string; value?: string };
type GmailPart = {
  mimeType?: string;
  headers?: GmailHeader[];
  body?: { data?: string; size?: number };
  parts?: GmailPart[];
};
type RawGmailMessage = {
  id: string;
  threadId?: string;
  snippet?: string;
  internalDate?: string;
  payload?: GmailPart;
};

export function buildAuthUrl(origin: string, state: string): string {
  const env = getEnv();
  const params = new URLSearchParams({
    client_id: env.googleClientId,
    redirect_uri: `${origin}/api/auth/google/callback`,
    response_type: "code",
    scope: GOOGLE_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeCode(code: string, origin: string): Promise<TokenResponse> {
  const env = getEnv();
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.googleClientId,
      client_secret: env.googleClientSecret,
      redirect_uri: `${origin}/api/auth/google/callback`,
      grant_type: "authorization_code",
    }),
  });
  if (!res.ok) throw new Error(`Google token exchange failed (${res.status}): ${await res.text()}`);
  return (await res.json()) as TokenResponse;
}

export async function refreshAccessToken(refreshToken: string): Promise<TokenResponse> {
  const env = getEnv();
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: env.googleClientId,
      client_secret: env.googleClientSecret,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) throw new Error(`Google token refresh failed (${res.status}): ${await res.text()}`);
  return (await res.json()) as TokenResponse;
}

export async function revokeToken(token: string): Promise<void> {
  await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: "POST" });
}

export async function getUserInfo(accessToken: string): Promise<{ email: string }> {
  const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error(`Google user info failed (${res.status}): ${await res.text()}`);
  const data = (await res.json()) as { email?: string };
  if (!data.email) throw new Error("Google account has no email address.");
  return { email: data.email };
}

export async function listMessageIds(accessToken: string, query: string, maxResults = 100): Promise<string[]> {
  const params = new URLSearchParams({ q: query, maxResults: String(maxResults) });
  const res = await fetch(`${GMAIL_API}/messages?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new GmailApiError(res.status, `Gmail message list failed (${res.status}): ${await res.text()}`);
  const data = (await res.json()) as { messages?: { id: string }[] };
  return (data.messages ?? []).map((message) => message.id);
}

export async function getMessage(accessToken: string, id: string): Promise<ParsedEmail | null> {
  const res = await fetch(`${GMAIL_API}/messages/${encodeURIComponent(id)}?format=full`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new GmailApiError(res.status, `Gmail message fetch failed (${res.status}): ${await res.text()}`);
  return parseGmailMessage((await res.json()) as RawGmailMessage);
}

function stripHtml(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
}

function headerValue(headers: GmailHeader[] | undefined, name: string): string {
  const lower = name.toLowerCase();
  return headers?.find((header) => (header.name ?? "").toLowerCase() === lower)?.value ?? "";
}

function parseAddress(value: string): { name: string; email: string } {
  const trimmed = value.trim();
  const match = trimmed.match(/^(.*?)<([^>]+)>/);
  if (match) {
    return {
      name: (match[1] ?? "").trim().replace(/^"|"$/g, ""),
      email: (match[2] ?? "").trim(),
    };
  }
  return { name: "", email: trimmed };
}

function collectBodies(part: GmailPart | undefined, out: { plain: string[]; html: string[] }): void {
  if (!part) return;
  const mime = (part.mimeType ?? "").toLowerCase();
  const data = part.body?.data;
  if (data) {
    const text = Buffer.from(data, "base64url").toString("utf8");
    if (mime === "text/plain") out.plain.push(text);
    else if (mime === "text/html") out.html.push(text);
  }
  for (const child of part.parts ?? []) collectBodies(child, out);
}

export function parseGmailMessage(raw: RawGmailMessage): ParsedEmail {
  const headers = raw.payload?.headers ?? [];
  const subject = headerValue(headers, "subject");
  const from = parseAddress(headerValue(headers, "from"));

  const bodies = { plain: [] as string[], html: [] as string[] };
  collectBodies(raw.payload, bodies);
  let body = bodies.plain.join("\n").trim();
  if (!body && bodies.html.length > 0) body = stripHtml(bodies.html.join("\n"));
  if (!body) body = raw.snippet ?? "";

  const internalMs = raw.internalDate ? Number(raw.internalDate) : NaN;
  const dateHeaderMs = Date.parse(headerValue(headers, "date"));
  const receivedMs = Number.isFinite(internalMs) ? internalMs : Number.isFinite(dateHeaderMs) ? dateHeaderMs : Date.now();

  const bodyText = body
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 8000);

  return {
    id: raw.id,
    threadId: raw.threadId ?? raw.id,
    subject,
    fromName: from.name,
    fromEmail: from.email,
    receivedAt: new Date(receivedMs),
    snippet: raw.snippet ?? "",
    bodyText,
  };
}
