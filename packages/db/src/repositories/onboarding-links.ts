import { and, desc, eq, lt, ne, sql } from "drizzle-orm";
import { onboardingLinks } from "../schema/onboarding-links";
import type { Tx } from "../client";

export type OnboardingLinkRow = typeof onboardingLinks.$inferSelect;

/**
 * Archived clients are never deleted (AML record-keeping) — they are simply
 * hidden from the working lists. Use listAllLinks/listLinksByFirmSlug with
 * includeArchived: true to see them.
 */
export const ARCHIVED_STATUS = "archived";

export async function createOnboardingLink(
  tx: Tx,
  data: typeof onboardingLinks.$inferInsert,
): Promise<OnboardingLinkRow> {
  const [row] = await tx.insert(onboardingLinks).values(data).returning();
  return row!;
}

/**
 * Insert or update an in-progress wizard draft, keyed by token. Drafts carry
 * status "draft" and never send email; the wizard state lives in letter_meta
 * (see letterMeta.wizardDraft). On the final "Generate & Send" the row is
 * promoted to status "sent" in-place, so progress is fully recoverable.
 */
export async function upsertDraftLink(
  tx: Tx,
  data: typeof onboardingLinks.$inferInsert,
): Promise<OnboardingLinkRow> {
  const [row] = await tx
    .insert(onboardingLinks)
    .values({ ...data, status: "draft" })
    .onConflictDoUpdate({
      target: onboardingLinks.token,
      set: {
        companyNumber: data.companyNumber,
        companyName: data.companyName,
        clientEmail: data.clientEmail,
        directorName: data.directorName,
        directorEmail: data.directorEmail,
        firmSlug: data.firmSlug,
        services: data.services,
        letterMeta: data.letterMeta,
        expiresAt: data.expiresAt,
        updatedAt: new Date(),
      },
      // Never write a draft over a letter that has been sent or signed.
      setWhere: eq(onboardingLinks.status, "draft"),
    })
    .returning();
  if (!row) throw new Error("This engagement has already been sent, so it is no longer a draft.");
  return row;
}

export async function listDraftsByFirmSlug(tx: Tx, firmSlug: string) {
  return tx
    .select()
    .from(onboardingLinks)
    .where(and(eq(onboardingLinks.firmSlug, firmSlug), eq(onboardingLinks.status, "draft")))
    .orderBy(desc(onboardingLinks.updatedAt));
}

export async function getOnboardingLinkByToken(tx: Tx, token: string) {
  const [row] = await tx
    .select()
    .from(onboardingLinks)
    .where(eq(onboardingLinks.token, token));
  return row ?? null;
}

/**
 * Look up a link by the GoCardless mandate id stashed in
 * acceptanceData.gocardless.mandateId at mandate-creation time — used by the
 * GoCardless webhook handler, which only receives a mandate id, to find which
 * client's "pending_dd" acceptance it confirms/fails.
 */
export async function getOnboardingLinkByMandateId(tx: Tx, mandateId: string) {
  const [row] = await tx
    .select()
    .from(onboardingLinks)
    .where(sql`${onboardingLinks.acceptanceData}->'gocardless'->>'mandateId' = ${mandateId}`);
  return row ?? null;
}

export async function getOnboardingLinkById(tx: Tx, id: string) {
  const [row] = await tx
    .select()
    .from(onboardingLinks)
    .where(eq(onboardingLinks.id, id));
  return row ?? null;
}

export async function listLinksByEntity(tx: Tx, entityId: string) {
  return tx
    .select()
    .from(onboardingLinks)
    .where(eq(onboardingLinks.entityId, entityId))
    .orderBy(onboardingLinks.createdAt);
}

export async function updateOnboardingLink(
  tx: Tx,
  id: string,
  data: Partial<typeof onboardingLinks.$inferInsert>,
) {
  const [row] = await tx
    .update(onboardingLinks)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(onboardingLinks.id, id))
    .returning();
  return row ?? null;
}

export async function getOnboardingStats(tx: Tx, entityId: string) {
  const allLinks = await tx
    .select()
    .from(onboardingLinks)
    .where(eq(onboardingLinks.entityId, entityId));

  const sent = allLinks.filter((l) => l.status === "sent").length;
  const accepted = allLinks.filter((l) => l.status === "accepted").length;
  const expired = allLinks.filter((l) => l.status === "expired").length;

  return { total: allLinks.length, sent, accepted, expired, links: allLinks };
}

export async function listLinksByFirmSlug(tx: Tx, firmSlug: string) {
  return tx
    .select()
    .from(onboardingLinks)
    .where(eq(onboardingLinks.firmSlug, firmSlug))
    .orderBy(desc(onboardingLinks.createdAt));
}

/**
 * A SIGNED ENGAGEMENT SILENCES THE ONES IT REPLACED.
 *
 * A client accumulates several links: a first attempt, a corrected fee, a
 * re-send. Only one of them gets signed — but every OTHER row stays at status
 * "sent" forever, and both chase paths only ever asked whether THAT row was
 * accepted. So a client who signed on the 5th kept receiving "Reminder 3:
 * please sign your engagement letter" for the drafts they had already replaced.
 *
 * An unsigned link raised BEFORE a signed one was superseded by it: the client
 * did sign, just not that copy. One raised AFTER is a genuinely new engagement
 * and is still live. Matching is by company number where there is one, and by
 * email otherwise, within the same firm — the same identity the clients list
 * groups on.
 */
export async function findSupersedingSignedLink(
  tx: Tx,
  link: OnboardingLinkRow,
): Promise<OnboardingLinkRow | null> {
  const sameFirm = eq(onboardingLinks.firmSlug, link.firmSlug ?? "gns");
  const identity = link.companyNumber
    ? eq(onboardingLinks.companyNumber, link.companyNumber)
    : eq(onboardingLinks.clientEmail, link.clientEmail);

  const siblings = await tx
    .select()
    .from(onboardingLinks)
    .where(and(sameFirm, identity, eq(onboardingLinks.status, "accepted")));

  const mine = new Date(link.sentAt).getTime();
  // Only a signature that came AFTER this link was raised supersedes it.
  const after = siblings
    .filter((s) => s.id !== link.id && s.acceptedAt && new Date(s.acceptedAt).getTime() >= mine)
    .sort((a, b) => new Date(a.acceptedAt!).getTime() - new Date(b.acceptedAt!).getTime());

  return after[0] ?? null;
}

export async function listAllLinks(tx: Tx) {
  return tx
    .select()
    .from(onboardingLinks)
    .orderBy(desc(onboardingLinks.createdAt));
}

/** What one engagement brings in a month. Passed in by the app, which holds the one
 *  definition of a fee (apps/web/lib/fees.ts): adding prices up here ignored their frequency. */
type MonthlyFee = (link: { services: unknown; letterMeta: unknown }) => number;

export async function getStatsByFirmSlug(tx: Tx, firmSlug: string, monthlyFee: MonthlyFee) {
  const links = await listLinksByFirmSlug(tx, firmSlug);
  const sent = links.filter((l) => l.status === "sent").length;
  const accepted = links.filter((l) => l.status === "accepted").length;
  const expired = links.filter((l) => l.status === "expired").length;
  const expiringWithin7Days = links.filter((l) => {
    if (l.status !== "sent") return false;
    const diff = new Date(l.expiresAt).getTime() - Date.now();
    return diff > 0 && diff < 7 * 24 * 60 * 60 * 1000;
  }).length;
  const monthlyRevenue = links
    .filter((l) => l.status === "accepted")
    .reduce((sum, l) => sum + monthlyFee(l), 0);
  const pendingClearance = links.filter(
    (l) => l.status === "accepted" && l.prevAccountantEmail && !l.prevAccountantFollowUpSentAt
  ).length;
  return { total: links.length, sent, accepted, expired, expiringWithin7Days, monthlyRevenue, pendingClearance, links };
}

export async function getAllFirmsStats(tx: Tx, monthlyFee: MonthlyFee) {
  const links = await listAllLinks(tx);
  const slugs = [...new Set(links.map((l) => l.firmSlug ?? "gns"))];
  return slugs.map((slug) => {
    const firmLinks = links.filter((l) => (l.firmSlug ?? "gns") === slug);
    const accepted = firmLinks.filter((l) => l.status === "accepted").length;
    const sent = firmLinks.filter((l) => l.status === "sent").length;
    const expired = firmLinks.filter((l) => l.status === "expired").length;
    const monthlyRevenue = firmLinks
      .filter((l) => l.status === "accepted")
      .reduce((sum, l) => sum + monthlyFee(l), 0);
    return { slug, total: firmLinks.length, sent, accepted, expired, monthlyRevenue };
  });
}

export async function incrementFollowUp(
  tx: Tx,
  id: string,
  type: "client" | "prevAccountant",
) {
  const link = await getOnboardingLinkById(tx, id);
  if (!link) return null;
  if (type === "client") {
    return updateOnboardingLink(tx, id, {
      clientFollowUpCount: (link.clientFollowUpCount ?? 0) + 1,
      clientFollowUpSentAt: new Date(),
    });
  } else {
    return updateOnboardingLink(tx, id, {
      prevAccountantFollowUpCount: (link.prevAccountantFollowUpCount ?? 0) + 1,
      prevAccountantFollowUpSentAt: new Date(),
    });
  }
}

export async function markExpiredLinks(tx: Tx, entityId: string) {
  const now = new Date();
  const expiredLinks = await tx
    .select()
    .from(onboardingLinks)
    .where(
      and(
        eq(onboardingLinks.entityId, entityId),
        eq(onboardingLinks.status, "sent"),
        lt(onboardingLinks.expiresAt, now),
      ),
    );

  for (const link of expiredLinks) {
    await tx
      .update(onboardingLinks)
      .set({ status: "expired", updatedAt: new Date() })
      .where(eq(onboardingLinks.id, link.id));
  }
}
