/** Who can see leads. Administrators only: GET lists staff and their level, PUT changes one person. */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { leadsPeople, leadsViewer, setLeadLevel } from "@/lib/lead-access";
import { LEAD_LEVELS } from "@/lib/lead-access-rules";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const viewer = await leadsViewer();
  if (!viewer?.manage) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return NextResponse.json({ people: await leadsPeople() });
}

const schema = z.object({ userId: z.string().uuid(), level: z.enum(LEAD_LEVELS) });
export async function PUT(req: NextRequest) {
  const viewer = await leadsViewer();
  if (!viewer?.manage) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const b = schema.safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const person = (await leadsPeople()).find((p) => p.id === b.data.userId);
  if (!person) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (person.locked) return NextResponse.json({ error: "Administrators always see every lead." }, { status: 400 });
  await setLeadLevel(person.id, b.data.level, viewer.userId);
  return NextResponse.json({ ok: true });
}
