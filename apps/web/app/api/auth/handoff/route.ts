import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { AuthSession } from "@gns/core";
import { getSession, SESSION_COOKIE } from "@/lib/auth/session";
import { signSession } from "@/lib/auth/cookie";

/**
 * One click from the main dashboard into firms.practiceagents.co.uk, or with
 * ?to=hub into engagementhub.practiceagents.co.uk, without signing in again.
 * The sites keep separate cookies (the invoice app uses
 * the same cookie name, so a domain-wide cookie would clash):
 *
 *   practiceagents.co.uk/api/auth/handoff        (signed in) → single-use 60 s pass
 *   firms.practiceagents.co.uk/api/auth/handoff?t → checks it, signs in there
 *
 * A pass names the site it is for and works only there. Partners only, since
 * both sites are partners only.
 */
export const dynamic = "force-dynamic";

const SITES = {
  firms: { origin: "https://firms.practiceagents.co.uk", home: "/staff/firms" },
  engagementhub: { origin: "https://engagementhub.practiceagents.co.uk", home: "/staff/engagement-hub" },
};
type Site = keyof typeof SITES;
const secret = () => process.env.AUTH_SHIM_SECRET ?? process.env.WEBHOOK_SIGNING_SECRET ?? "dev-insecure-secret-change-me";
const mac = (b: string) => createHmac("sha256", `handoff:${secret()}`).update(b).digest("base64url");
const used = new Map<string, number>(); // nonce → expiry (both hosts are served by this one process)

const isPartner = (s: AuthSession) => s.isAdmin || s.roles.some((r) => r === "Partner" || r === "Admin");

export async function GET(req: NextRequest) {
  const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "").toLowerCase();
  const t = req.nextUrl.searchParams.get("t");

  // Step 2, on the partner site: redeem the pass.
  const here = (Object.keys(SITES) as Site[]).find((k) => host.startsWith(`${k}.`));
  if (here && t) {
    const [body, sig] = t.split(".");
    const ok = body && sig && Buffer.from(mac(body)).length === Buffer.from(sig).length && timingSafeEqual(Buffer.from(mac(body)), Buffer.from(sig));
    let session: AuthSession | null = null;
    if (ok) {
      try {
        const p = JSON.parse(Buffer.from(body!, "base64url").toString("utf8")) as { s: AuthSession; e: number; n: string; to: Site };
        const now = Date.now();
        for (const [k, e] of used) if (e < now) used.delete(k);
        if (p.to === here && p.e > now && !used.has(p.n) && isPartner(p.s)) { used.set(p.n, p.e); session = p.s; }
      } catch { /* invalid pass */ }
    }
    if (!session) return NextResponse.redirect(new URL("/login", SITES[here].origin));
    cookies().set(SESSION_COOKIE, signSession(session, 24 * 60 * 60), {
      httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 24 * 60 * 60,
    });
    return NextResponse.redirect(new URL(SITES[here].home, SITES[here].origin));
  }

  // Step 1, on the main site: issue the pass.
  const to: Site = req.nextUrl.searchParams.get("to") === "hub" ? "engagementhub" : "firms";
  const s = getSession();
  if (!s || !isPartner(s)) return NextResponse.redirect(new URL(SITES[to].home, SITES[to].origin));
  const body = Buffer.from(JSON.stringify({ s, to, e: Date.now() + 60_000, n: randomBytes(12).toString("base64url") })).toString("base64url");
  return NextResponse.redirect(new URL(`/api/auth/handoff?t=${body}.${mac(body)}`, SITES[to].origin));
}
