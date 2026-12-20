import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { getEnv } from "./env";

function appSecret(): string {
  const secret = getEnv().appSecret;
  if (!secret) throw new Error("APP_SECRET is not set.");
  return secret;
}

function encryptionKey(): Buffer {
  return createHash("sha256").update(`enc:${appSecret()}`).digest();
}

function signingKey(): Buffer {
  return createHash("sha256").update(`sig:${appSecret()}`).digest();
}

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decrypt(payload: string): string {
  const parts = payload.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") throw new Error("Unsupported encrypted value.");
  const [, iv, tag, data] = parts;
  if (!iv || !tag || !data) throw new Error("Unsupported encrypted value.");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]);
  return decrypted.toString("utf8");
}

export function sign(value: string): string {
  return createHmac("sha256", signingKey()).update(value).digest("hex");
}

export function verifySignature(value: string, signature: string): boolean {
  const expected = Buffer.from(sign(value), "utf8");
  const actual = Buffer.from(signature, "utf8");
  if (expected.length !== actual.length) return false;
  return timingSafeEqual(expected, actual);
}
