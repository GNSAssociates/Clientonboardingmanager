/**
 * The full history of one lead: every email with any GNS mailbox, contact
 * logged by hand (WhatsApp, calls, meetings), and every change made on it.
 *
 * GET  ?fresh=1 skips the two-minute mailbox cache (the "Refresh" button).
 * POST logs a WhatsApp message, call, meeting or text.
 * DELETE ?eventId=… removes a contact note logged in error.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { updateLead } from "@/lib/lead-store";
import { staffEmail, visibleLead } from "@/lib/lead-access";
import { readableMailboxes } from "@/lib/lead-access-rules";
import { pickLink } from "@/lib/lead-scan-rules";
import {
  listLeadEvents, leadEmailHistory, applyEmailFacts, logLeadEvent, deleteContactEvent,
  ensureLeadEventsTable, sharedMailbox, CONTACT_CHANNELS,
} from "@/lib/lead-history";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const isUuid = (s: string) => /^[0-9a-f-]{36}$/i.test(s);

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const v = await visibleLead(params.id);
  if ("status" in v) return NextResponse.json({ error: v.status === 401 ? "Unauthorized" : "Not found" }, { status: v.status });
  const { viewer, lead } = v;

  try {
    await ensureLeadEventsTable();

    const fresh = req.nextUrl.searchParams.get("fresh") === "1";
    const [events, mail] = await Promise.all([
      listLeadEvents(lead.id),
      leadEmailHistory(lead.email, { fresh, leadId: lead.id }).catch((e) => {
        console.error("lead email history failed:", e);
        return { emails: [], access: "error" as const, mailboxesSearched: 0, skipped: [], searchedFor: lead.email };
      }),
    ]);
    const me = await staffEmail(viewer.userId);
    const only = readableMailboxes(viewer, lead, me, sharedMailbox());
    const emails = only ? mail.emails.filter((e) => e.source === "app" || e.mailboxes.some((mb) => only.includes(mb))) : mail.emails;
    const { autoContacted } = await applyEmailFacts(lead, mail.emails);

    return NextResponse.json({
      events: autoContacted ? await listLeadEvents(lead.id) : events,
      // Each email opens in the reader's own Outlook when they have a copy.
      mail: { ...mail, emails: emails.map(({ copies, ...e }) => ({ ...e, open: pickLink(Object.fromEntries(Object.entries(copies).flatMap(([mb, c]) => (c.link ? [[mb, c.link]] : []))), me, sharedMailbox()) })) },
      statusChanged: Boolean(autoContacted),
    });
  } catch (e) {
    console.error("lead history failed:", e);
    return NextResponse.json({ error: "could_not_load" }, { status: 500 });
  }
}

const contactSchema = z.object({
  channel: z.enum(CONTACT_CHANNELS),
  direction: z.enum(["in", "out"]),
  /** When it happened; defaults to now. Not in the future. */
  at: z.string().datetime({ offset: true }).optional(),
  text: z.string().trim().min(1).max(5000),
});

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const v = await visibleLead(params.id);
  if ("status" in v) return NextResponse.json({ error: v.status === 401 ? "Unauthorized" : "Not found" }, { status: v.status });
  const { viewer: session, lead } = v;

  const parsed = contactSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Say what was said, and how." }, { status: 400 });
  const b = parsed.data;
  const at = b.at && Date.parse(b.at) <= Date.now() + 60_000 ? new Date(b.at).toISOString() : new Date().toISOString();

  try {
    await logLeadEvent({
      leadId: lead.id, kind: "contact", channel: b.channel, direction: b.direction, at, text: b.text,
      actorId: session.userId, actorName: session.name,
    });
    // Speaking to them counts as contact: a New lead moves on, as it does for an email reply.
    if (b.direction === "out" && lead.status === "new") {
      await updateLead(lead.id, { status: "contacted" }, session.userId);
      await logLeadEvent({ leadId: lead.id, kind: "auto", text: "Moved to Contacted after logged contact." });
    }
    return NextResponse.json({ ok: true, events: await listLeadEvents(lead.id) }, { status: 201 });
  } catch (e) {
    console.error("log contact failed:", e);
    return NextResponse.json({ error: "could_not_save" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const v = await visibleLead(params.id);
  if ("status" in v) return NextResponse.json({ error: v.status === 401 ? "Unauthorized" : "Not found" }, { status: v.status });
  const eventId = req.nextUrl.searchParams.get("eventId") ?? "";
  if (!isUuid(params.id) || !isUuid(eventId)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const ok = await deleteContactEvent(params.id, eventId);
  return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Not found" }, { status: 404 });
}
