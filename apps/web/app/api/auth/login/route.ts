import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createHash } from "node:crypto";
import {
  findUserWithCredentials,
  getUserRoles,
  getUserEntityIds,
  createAuthSession,
} from "@gns/db";
import { verifyPassword, generateToken } from "@/lib/auth/passwords";
import { signSession } from "@/lib/auth/cookie";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { totpStatus } from "@/lib/auth/totp";
import { signPending, emailSignInCode } from "@/lib/auth/pending-login";
import type { AuthSession } from "@gns/core";

export async function POST(req: NextRequest) {
  try {
    const { email, password, remember } = await req.json();
    if (!email || !password) {
      return NextResponse.json({ message: "Email and password are required." }, { status: 400 });
    }

    const user = await findUserWithCredentials(email);
    if (!user || !user.passwordHash) {
      return NextResponse.json({ message: "Invalid email or password." }, { status: 401 });
    }
    if (user.status === "disabled") {
      return NextResponse.json({ message: "Your account has been disabled." }, { status: 403 });
    }
    if (!verifyPassword(password, user.passwordHash)) {
      return NextResponse.json({ message: "Invalid email or password." }, { status: 401 });
    }

    const userRoles = await getUserRoles(user.id);
    const entityIds = await getUserEntityIds(user.id);

    // Authenticator app set up → ask for its code (email stays available as a
    // fallback). Otherwise the 2FA code goes by email.
    const totp = await totpStatus(user.id);
    if (totp.enabled || user.twoFactorEnabled) {
      const pending = signPending(user.id);
      if (totp.enabled) {
        return NextResponse.json({ requires2FA: true, method: "totp", pending, message: "Enter the code from your authenticator app." });
      }
      await emailSignInCode(user.id, user.email);
      return NextResponse.json({ requires2FA: true, method: "email", pending, message: "Verification code sent to your email." });
    }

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
    console.error("Login error:", e);
    return NextResponse.json({ message: "An error occurred during sign-in." }, { status: 500 });
  }
}
