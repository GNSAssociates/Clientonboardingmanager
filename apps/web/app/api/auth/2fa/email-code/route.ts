import { NextRequest, NextResponse } from "next/server";
import { getDb, tables } from "@gns/db";
import { eq } from "drizzle-orm";
import { readPending, emailSignInCode } from "@/lib/auth/pending-login";

/** "Email me a code instead": the fallback when the authenticator phone is not to hand. */
export async function POST(req: NextRequest) {
  const { pending } = await req.json().catch(() => ({}));
  const userId = readPending(pending);
  if (!userId) return NextResponse.json({ message: "Your sign-in has expired. Please enter your password again." }, { status: 401 });
  const [user] = await getDb().select().from(tables.users).where(eq(tables.users.id, userId)).limit(1);
  if (!user) return NextResponse.json({ message: "Account not found." }, { status: 404 });
  const r = await emailSignInCode(userId, user.email);
  if (r.wait) return NextResponse.json({ message: `A code was just sent. You can ask again in ${r.wait} seconds.` }, { status: 429 });
  if (!r.ok) return NextResponse.json({ message: "The email could not be sent. Please try again." }, { status: 502 });
  return NextResponse.json({ ok: true, message: "A code has been sent to your email." });
}
