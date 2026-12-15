import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@gns/db";

/**
 * Authenticator-app two-factor sign-in (TOTP, RFC 6238): Microsoft
 * Authenticator, Google Authenticator, 1Password and the like.
 *
 * The shared secret is stored encrypted (AES-256-GCM, key from the session
 * secret), each 30-second code works once (replay guard), and the email code
 * stays as a fallback for a lost phone.
 */

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP = 30;

function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = "";
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(s: string): Buffer {
  const clean = s.replace(/[\s=-]/g, "").toUpperCase();
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error("bad base32");
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

function hotp(secret: Buffer, counter: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = createHmac("sha1", secret).update(msg).digest();
  const o = h[h.length - 1]! & 15;
  const n = ((h[o]! & 127) << 24) | (h[o + 1]! << 16) | (h[o + 2]! << 8) | h[o + 3]!;
  return String(n % 1_000_000).padStart(6, "0");
}

export function newTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

/** The time-step the code matches (±1 step for clock drift), or null. */
export function matchTotp(secretB32: string, code: string, now = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const key = base32Decode(secretB32);
  const step = Math.floor(now / 1000 / STEP);
  for (const s of [step, step - 1, step + 1]) {
    const c = hotp(key, s);
    if (timingSafeEqual(Buffer.from(c), Buffer.from(code))) return s;
  }
  return null;
}

export function otpauthUrl(secretB32: string, account: string): string {
  const issuer = "GNS Associates";
  return `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}?secret=${secretB32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP}`;
}

// ── Storage (encrypted at rest) ────────────────────────────────────────────

const encKey = () =>
  createHash("sha256")
    .update(`totp:${process.env.AUTH_SHIM_SECRET ?? process.env.WEBHOOK_SIGNING_SECRET ?? "dev-insecure-secret-change-me"}`)
    .digest();

function seal(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", encKey(), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${iv.toString("base64url")}.${c.getAuthTag().toString("base64url")}.${body.toString("base64url")}`;
}

function open(sealed: string): string | null {
  try {
    const [v, iv, tag, body] = sealed.split(".");
    if (v !== "v1" || !iv || !tag || !body) return null;
    const d = createDecipheriv("aes-256-gcm", encKey(), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(body, "base64url")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

let ensured = false;
async function ensureColumns() {
  if (ensured) return;
  await getDb().execute(sql`
    ALTER TABLE user_credentials
      ADD COLUMN IF NOT EXISTS totp_secret text,
      ADD COLUMN IF NOT EXISTS totp_pending_secret text,
      ADD COLUMN IF NOT EXISTS totp_enabled_at timestamptz,
      ADD COLUMN IF NOT EXISTS totp_last_step bigint`);
  ensured = true;
}

type Row = { totp_secret: string | null; totp_pending_secret: string | null; totp_enabled_at: string | null; totp_last_step: string | number | null };

async function row(userId: string): Promise<Row | null> {
  await ensureColumns();
  const r = (await getDb().execute(sql`
    SELECT totp_secret, totp_pending_secret, totp_enabled_at, totp_last_step
    FROM user_credentials WHERE user_id = ${userId}`)) as unknown as Row[];
  return r[0] ?? null;
}

export async function totpStatus(userId: string): Promise<{ enabled: boolean; since: string | null }> {
  const r = await row(userId);
  return { enabled: !!r?.totp_secret, since: r?.totp_enabled_at ? new Date(r.totp_enabled_at).toISOString() : null };
}

/** Start set-up: a fresh secret held as "pending" until the user proves it works. */
export async function beginTotp(userId: string): Promise<string> {
  await ensureColumns();
  const secret = newTotpSecret();
  await getDb().execute(sql`UPDATE user_credentials SET totp_pending_secret = ${seal(secret)}, updated_at = now() WHERE user_id = ${userId}`);
  return secret;
}

export async function confirmTotp(userId: string, code: string): Promise<boolean> {
  const r = await row(userId);
  const secret = r?.totp_pending_secret ? open(r.totp_pending_secret) : null;
  if (!secret) return false;
  const step = matchTotp(secret, code);
  if (step === null) return false;
  await getDb().execute(sql`
    UPDATE user_credentials
    SET totp_secret = totp_pending_secret, totp_pending_secret = NULL, totp_enabled_at = now(),
        totp_last_step = ${step}, two_factor_enabled = true, updated_at = now()
    WHERE user_id = ${userId}`);
  return true;
}

/** Checks an authenticator code at sign-in; each code is accepted once. */
export async function verifyTotp(userId: string, code: string): Promise<boolean> {
  const r = await row(userId);
  const secret = r?.totp_secret ? open(r.totp_secret) : null;
  if (!secret) return false;
  const step = matchTotp(secret, code);
  if (step === null) return false;
  // One statement, so two requests racing with the same code cannot both pass.
  const won = (await getDb().execute(sql`
    UPDATE user_credentials SET totp_last_step = ${step}
    WHERE user_id = ${userId} AND (totp_last_step IS NULL OR totp_last_step < ${step})
    RETURNING 1`)) as unknown as unknown[];
  return won.length > 0;
}

export async function disableTotp(userId: string): Promise<void> {
  await ensureColumns();
  await getDb().execute(sql`
    UPDATE user_credentials SET totp_secret = NULL, totp_pending_secret = NULL, totp_enabled_at = NULL,
           totp_last_step = NULL, updated_at = now()
    WHERE user_id = ${userId}`);
}

// ── Sign-in throttle: 5 wrong codes per account per 15 minutes ─────────────

const fails = new Map<string, number[]>();
export function tooManyAttempts(userId: string): boolean {
  const now = Date.now();
  const list = (fails.get(userId) ?? []).filter((t) => now - t < 15 * 60_000);
  fails.set(userId, list);
  return list.length >= 5;
}
export function noteFailure(userId: string) {
  fails.set(userId, [...(fails.get(userId) ?? []), Date.now()]);
}
export function clearFailures(userId: string) {
  fails.delete(userId);
}
