import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { SESSION_COOKIE } from "@/lib/auth/session";

export async function POST() {
  cookies().delete(SESSION_COOKIE);
  return NextResponse.json({ ok: true });
}

/** Sign out by link: the firms site sends partners here so one "Sign out" ends
 *  both sessions, then shows the main sign-in page. */
export async function GET(req: NextRequest) {
  const res = NextResponse.redirect(new URL("/login", req.nextUrl.origin.replace(/^http:\/\/(?!localhost|127\.)/, "https://")));
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
