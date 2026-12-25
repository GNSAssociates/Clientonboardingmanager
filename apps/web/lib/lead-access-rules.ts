/**
 * Who sees which leads. Set per person by an administrator (Leads → Who can see leads).
 *
 *   all       every lead
 *   assigned  only the leads given to them
 *   none      no leads at all
 *
 * Administrators always see everything and are the only ones who can change this.
 * Anyone not set yet is "assigned", so nobody new sees every enquiry by accident.
 */
export const LEAD_LEVELS = ["all", "assigned", "none"] as const;
export type LeadLevel = (typeof LEAD_LEVELS)[number];
export const DEFAULT_LEVEL: LeadLevel = "assigned";

export interface LeadAccess {
  userId: string;
  level: LeadLevel;
  /** May change who sees leads. */
  manage: boolean;
}

/**
 * Which mailboxes' emails this person may read on a lead: null = all of them.
 * Somebody limited to their own leads could otherwise type any address into a
 * new lead and read that person's emails with every colleague. On a lead they
 * added themselves they see only what their own mailbox and info@ hold.
 */
export const readableMailboxes = (a: LeadAccess, lead: { createdBy: string | null }, own: string | null, shared: string): string[] | null =>
  a.level === "all" || lead.createdBy !== a.userId ? null : [shared, ...(own ? [own.toLowerCase()] : [])];

export const canSeeLead = (a: LeadAccess, lead: { ownerId: string | null }): boolean =>
  a.level === "all" || (a.level === "assigned" && lead.ownerId === a.userId);
