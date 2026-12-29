// Client-side helpers for autosaving and resuming the onboarding wizard.
// A draft is a real onboarding_links row (status "draft"); the token is carried
// in the URL (?draft=<token>) so a refresh or a dashboard "Resume" click picks
// up exactly where the staff member left off — including the fee section.

import type { Form648Taxes } from "./form-648-shared";

export interface WizardDraftState {
  token?: string | null;
  firmSlug: string;
  step?: string;
  companyNumber?: string;
  companyName?: string;
  directorName?: string;
  directorEmail?: string;
  services?: Array<{ id: string; name: string; price: number; oneoff?: boolean }>;
  prices?: Record<string, number>;
  selectedOneoff?: string[];
  customFees?: Array<{ title?: string; description: string; price: number; frequency?: string }>;
  scopeRows?: Array<{ service: string; threshold: string; excess: string }> | null;
  partnerName?: string | null;
  sendMode?: string | null;
  regBody?: string | null;
  ch?: Record<string, unknown> | null;
  frequencies?: Record<string, string>;
  chFees?: Record<string, number>;
  paymentMethod?: string;
  includeInLetter?: Record<string, boolean>;
  includeAnnexA?: boolean;
  /** HMRC form 64-8: whether to append it, and which taxes it authorises. */
  include648?: boolean;
  taxes648?: Partial<Form648Taxes>;
  /** Terms agreed with this client that the standard letter does not cover. */
  specialTerms?: string;
  workDescription?: string;
  adviceMode?: boolean;
  adviceSummary?: string;
  /** Run professional clearance for this client (prev-accountant details are
   *  collected, the outgoing firm is emailed, the authority letter is sent). */
  includeClearance?: boolean;
  clearanceMode?: 'client' | 'firm' | 'none';
  /** Ask the client for ID documents, not ask, or we already have them. */
  idDocsMode?: string;
  /** Outgoing accountant known up front, so the client only confirms it. */
  prevFirmName?: string;
  prevFirmEmail?: string;
  /** Opt-in Direct Debit clause in the engagement letter (default off). */
  includeDdClause?: boolean;
  /** Optional note printed inside that clause. */
  ddClauseNote?: string;
  softwareItems?: Array<{ name: string; price: number }>;
  clientType?: string;
  clientName?: string;
  businessAddress?: string;
  oneoffScopes?: Record<string, string>;
  utr?: string;
}

export interface LoadedWizardDraft extends WizardDraftState {
  token: string;
  status: string;
  savedAt: string | null;
  /** Set when professional clearance has already gone to the outgoing
   *  accountant for this client, so the wizard does not offer to send it again. */
  clearanceSentAt?: string | null;
}

/** Fired when a save is refused because the login has run out. */
export const SIGNED_OUT_EVENT = "gns-signed-out";

/** Upsert the wizard draft. Returns the server-assigned token (or null on failure). */
export async function saveWizardDraft(state: WizardDraftState): Promise<string | null> {
  try {
    const res = await fetch("/api/onboarding/drafts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(state),
    });
    if (res.status === 401) window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
    if (!res.ok) return null;
    const data = (await res.json()) as { token?: string };
    return data.token ?? null;
  } catch {
    return null;
  }
}

/** Load a saved draft for resume. Returns null if not found / not a draft. */
export async function loadWizardDraft(token: string): Promise<LoadedWizardDraft | null> {
  try {
    const res = await fetch(`/api/onboarding/drafts/${token}`);
    if (!res.ok) return null;
    return (await res.json()) as LoadedWizardDraft;
  } catch {
    return null;
  }
}
