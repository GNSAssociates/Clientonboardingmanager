import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { SESSION_COOKIE } from "@/lib/auth/session";

export async function POST() {
  cookies().delete(SESSION_COOKIE);
  return NextResponse.json({ ok: true });
}

/** Sign out by link: the firms site sends partners here so one "Sign out" ends
 *  both sessions, then shows the main sign-in page. */
export async function GET() {
  // Relative Location: behind nginx the app only knows its internal address.
  const res = new NextResponse(null, { status: 307, headers: { Location: "/login" } });
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
