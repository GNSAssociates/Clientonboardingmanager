/**
 * One lead: read it in full (GET) or move it along (PATCH).
 *
 * "Take it" sets the owner to whoever pressed it; the name is copied onto the
 * lead so the list can show it without anyone needing staff-admin rights to
 * look names up.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { LEAD_STATUSES, LEAD_STATUS_LABELS } from "@/lib/lead-parse";
import { getLead, updateLead, type Lead } from "@/lib/lead-store";
import { logLeadEvent } from "@/lib/lead-history";
import { leadsPeople, visibleLead } from "@/lib/lead-access";
import { FIRMS } from "@/lib/firms";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** One line in the lead's history for each thing that actually changed. Never fails the save. */
async function logChanges(a: Lead, b: Lead, actorId: string, actorName: string | null): Promise<void> {
  const log = (kind: Parameters<typeof logLeadEvent>[0]["kind"], text: string) =>
    logLeadEvent({ leadId: b.id, kind, text, actorId, actorName });
  const ukDate = (d: string | null) => (d ? new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "none");
  try {
    if (a.status !== b.status) await log("status", `Stage: ${LEAD_STATUS_LABELS[a.status]} → ${LEAD_STATUS_LABELS[b.status]}${b.status === "lost" && b.lostReason ? ` (${b.lostReason})` : ""}`);
    if (a.ownerId !== b.ownerId) await log("owner", b.ownerName ? actorId === b.ownerId ? `${b.ownerName} took the lead` : `Lead given to ${b.ownerName}` : `${a.ownerName ?? "Owner"} released the lead`);
    if (a.nextActionOn !== b.nextActionOn) await log("next_action", `Follow-up date: ${ukDate(b.nextActionOn)}`);
    if ((a.notes ?? "") !== (b.notes ?? "")) await log("notes", b.notes ? `Notes: ${b.notes}` : "Notes cleared");
    if (a.firmSlug !== b.firmSlug) await log("firm", `Firm: ${b.firmSlug ? (FIRMS[b.firmSlug]?.name ?? b.firmSlug) : "not decided"}`);
    if (a.checkReason && !b.checkReason && b.status !== "spam") await log("status", "Confirmed as a lead");
    if (a.intakeToken !== b.intakeToken && b.intakeToken) await log("intake", "Partner intake started from this lead");
    if (a.status === b.status && (a.lostReason ?? "") !== (b.lostReason ?? "") && b.lostReason) await log("status", `Lost because: ${b.lostReason}`);
  } catch (e) {
    console.error("lead history log failed (change saved):", e);
  }
}

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const v = await visibleLead(params.id);
  if ("status" in v) return NextResponse.json({ error: v.status === 401 ? "Unauthorized" : "Not found" }, { status: v.status });
  return NextResponse.json({ lead: v.lead });
}

const str = (max: number) => z.string().max(max).nullable().optional();

const patchSchema = z.object({
  status: z.enum(LEAD_STATUSES).optional(),
  notes: str(5000),
  nextActionOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  lostReason: str(500),
  /** true = "I'll take it", false = release it. */
  takeOwnership: z.boolean().optional(),
  /** Give the lead to somebody. Only for people who see every lead. */
  assignTo: z.string().uuid().optional(),
  /** "Yes, this is a lead": clears the note asking someone to check. */
  confirmed: z.literal(true).optional(),
  firmSlug: z.string().nullable().optional(),
  intakeToken: z.string().regex(/^[0-9a-f]{64}$/).nullable().optional(),
  name: str(200),
  email: str(200),
  phone: str(50),
  companyName: str(300),
  companyNumber: str(20),
  services: str(1000),
});

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const v = await visibleLead(params.id);
  if ("status" in v) return NextResponse.json({ error: v.status === 401 ? "Unauthorized" : "Not found" }, { status: v.status });
  const { viewer: session, lead: before } = v;

  const parsed = patchSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "bad_request", details: parsed.error.format() }, { status: 400 });
  }
  if (parsed.data.email !== undefined && session.level !== "all") return NextResponse.json({ error: "Only someone who sees every lead can change the email address." }, { status: 403 });
  const { takeOwnership, assignTo, confirmed, firmSlug, ...rest } = parsed.data;

  try {
    const to = assignTo && session.level === "all" ? (await leadsPeople()).find((p) => p.id === assignTo && p.level !== "none") : undefined;
    if (assignTo && !to) return NextResponse.json({ error: "This lead cannot be given to that person." }, { status: 400 });
    await updateLead(
      params.id,
      {
        ...rest,
        ...(firmSlug !== undefined ? { firmSlug: firmSlug && firmSlug in FIRMS ? firmSlug : null } : {}),
        ...(takeOwnership === true ? { ownerId: session.userId, ownerName: session.name ?? "Staff member" } : {}),
        ...(to ? { ownerId: to.id, ownerName: to.name } : {}),
        ...(confirmed || rest.status ? { checkReason: null } : {}),
        ...(takeOwnership === false ? { ownerId: null, ownerName: null } : {}),
      },
      session.userId,
    );
    const lead = await getLead(params.id);
    if (lead) await logChanges(before, lead, session.userId, session.name);
    return NextResponse.json({ ok: true, lead });
  } catch (e) {
    console.error("lead update failed:", e);
    return NextResponse.json({ error: "could_not_save" }, { status: 500 });
  }
}
