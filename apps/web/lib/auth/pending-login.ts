import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { create2FACode } from "@gns/db";
import { generate2FACode } from "@/lib/auth/passwords";
import { sendMail } from "@/lib/mailer";

/**
 * Between "password correct" and "second factor correct" the browser holds a
 * short-lived signed ticket naming the user, so the second step cannot be
 * started for an arbitrary account (e.g. to spam code emails).
 */
const secret = () => process.env.AUTH_SHIM_SECRET ?? process.env.WEBHOOK_SIGNING_SECRET ?? "dev-insecure-secret-change-me";
const mac = (body: string) => createHmac("sha256", `pending:${secret()}`).update(body).digest("base64url");

export function signPending(userId: string, minutes = 10): string {
  const body = Buffer.from(JSON.stringify({ u: userId, e: Date.now() + minutes * 60_000 })).toString("base64url");
  return `${body}.${mac(body)}`;
}

export function readPending(ticket: unknown): string | null {
  if (typeof ticket !== "string") return null;
  const [body, sig] = ticket.split(".");
  if (!body || !sig) return null;
  const want = Buffer.from(mac(body));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const { u, e } = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    return typeof u === "string" && typeof e === "number" && e > Date.now() ? u : null;
  } catch {
    return null;
  }
}

const lastEmailed = new Map<string, number>();

/** Emails a 10-minute code. At most one email per account per 60 seconds. */
export async function emailSignInCode(userId: string, email: string): Promise<{ ok: boolean; wait?: number }> {
  const last = lastEmailed.get(userId) ?? 0;
  const wait = Math.ceil((last + 60_000 - Date.now()) / 1000);
  if (wait > 0) return { ok: false, wait };
  lastEmailed.set(userId, Date.now());

  const code = generate2FACode();
  await create2FACode(userId, code, new Date(Date.now() + 10 * 60 * 1000));
  try {
    await sendMail({
      to: email,
      subject: "GNS Platform — Your verification code",
      html: `
        <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:32px">
          <div style="text-align:center;margin-bottom:24px">
            <h2 style="color:#272260;margin:0">GNS Associates</h2>
            <p style="color:#7a7296;font-size:14px;margin:4px 0 0">Verification Code</p>
          </div>
          <div style="background:#f8f6ff;border:1px solid #e8e4f0;border-radius:12px;padding:24px;text-align:center">
            <p style="color:#2a2342;font-size:14px;margin:0 0 16px">Your one-time verification code is:</p>
            <div style="font-size:36px;font-weight:800;letter-spacing:8px;color:#6d5be0;margin:8px 0">${code}</div>
            <p style="color:#7a7296;font-size:13px;margin:16px 0 0">This code expires in 10 minutes.</p>
          </div>
          <p style="color:#999;font-size:12px;text-align:center;margin-top:24px">
            If you did not request this code, please ignore this email and tell the office: someone may know your password.
          </p>
        </div>
      `,
      noGlobalCc: true,
    });
    return { ok: true };
  } catch (e) {
    console.error("Failed to send 2FA email:", e);
    return { ok: false };
  }
}
