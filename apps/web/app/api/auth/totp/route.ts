import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { getDb, tables } from "@gns/db";
import { eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { totpStatus, beginTotp, confirmTotp, verifyTotp, disableTotp, otpauthUrl } from "@/lib/auth/totp";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** The signed-in user's own authenticator-app set-up. */
export async function GET() {
  const s = getSession();
  if (!s) return NextResponse.json({ message: "Not signed in." }, { status: 401 });
  return NextResponse.json(await totpStatus(s.userId));
}

export async function POST(req: NextRequest) {
  const s = getSession();
  if (!s) return NextResponse.json({ message: "Not signed in." }, { status: 401 });
  const { action, code } = await req.json().catch(() => ({}));
  const clean = String(code ?? "").replace(/\D/g, "");

  if (action === "begin") {
    const [user] = await getDb().select().from(tables.users).where(eq(tables.users.id, s.userId)).limit(1);
    const secret = await beginTotp(s.userId);
    const url = otpauthUrl(secret, user?.email ?? s.displayName ?? "account");
    const qr = await QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
    return NextResponse.json({ secret: secret.replace(/(.{4})/g, "$1 ").trim(), qr });
  }
  if (action === "confirm") {
    if (!(await confirmTotp(s.userId, clean))) {
      return NextResponse.json({ message: "That code did not match. Check the phone's clock is automatic and try the newest code." }, { status: 400 });
    }
    return NextResponse.json({ ok: true, ...(await totpStatus(s.userId)) });
  }
  if (action === "disable") {
    if (!(await verifyTotp(s.userId, clean))) {
      return NextResponse.json({ message: "Enter a current code from your authenticator app to turn it off." }, { status: 400 });
    }
    await disableTotp(s.userId);
    return NextResponse.json({ ok: true, enabled: false, since: null });
  }
  return NextResponse.json({ message: "Unknown action." }, { status: 400 });
}
