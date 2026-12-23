import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createHash } from "node:crypto";
import {
  verify2FACode,
  increment2FAAttempts,
  getUserRoles,
  getUserEntityIds,
  createAuthSession,
} from "@gns/db";
import { generateToken } from "@/lib/auth/passwords";
import { readPending } from "@/lib/auth/pending-login";
import { totpStatus, verifyTotp, tooManyAttempts, noteFailure, clearFailures } from "@/lib/auth/totp";
import { signSession } from "@/lib/auth/cookie";
import { SESSION_COOKIE } from "@/lib/auth/session";
import type { AuthSession } from "@gns/core";
import { getDb, tables } from "@gns/db";
import { eq } from "drizzle-orm";

const { users } = tables;

export async function POST(req: NextRequest) {
  try {
    const { pending, code, remember } = await req.json();
    const userId = readPending(pending);
    if (!userId) {
      return NextResponse.json({ message: "Your sign-in has expired. Please enter your password again." }, { status: 401 });
    }
    const clean = String(code ?? "").replace(/\D/g, "");
    if (clean.length !== 6) {
      return NextResponse.json({ message: "Enter the 6-digit code." }, { status: 400 });
    }
    if (tooManyAttempts(userId)) {
      return NextResponse.json({ message: "Too many wrong codes. Wait 15 minutes, then sign in again." }, { status: 429 });
    }

    // Authenticator code first (if set up), then an emailed code.
    const viaApp = (await totpStatus(userId)).enabled && (await verifyTotp(userId, clean));
    const valid = viaApp || (await verify2FACode(userId, clean));
    if (!valid) {
      noteFailure(userId);
      await increment2FAAttempts(userId);
      return NextResponse.json({ message: "Invalid or expired verification code." }, { status: 401 });
    }
    clearFailures(userId);

    const db = getDb();
    const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) {
      return NextResponse.json({ message: "User not found." }, { status: 404 });
    }

    const userRoles = await getUserRoles(userId);
    const entityIds = await getUserEntityIds(userId);

    const session: AuthSession = {
      userId: user.id,
      displayName: user.displayName ?? user.email,
      roles: userRoles as any[],
      entityIds,
      isAdmin: userRoles.includes("Admin"),
    };

    const token = generateToken();
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const maxAge = remember ? 20 * 24 * 60 * 60 : 24 * 60 * 60;
    await createAuthSession({
      userId: user.id,
      tokenHash,
      expiresAt: new Date(Date.now() + maxAge * 1000),
      rememberMe: !!remember,
    });

    cookies().set(SESSION_COOKIE, signSession(session, maxAge), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge,
    });

    return NextResponse.json({ ok: true, redirect: "/dashboard" });
  } catch (e) {
    console.error("2FA verify error:", e);
    return NextResponse.json({ message: "Verification failed." }, { status: 500 });
  }
}
