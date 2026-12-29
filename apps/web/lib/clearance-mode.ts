/**
 * Who deals with a client's previous accountant. Pure, so the wizard, the
 * client page and the letter all read the choice the same way.
 *
 *   client  the client gives the details when signing, and we email the
 *           accountant as soon as they sign
 *   firm    the client is not asked; staff enter the details and send
 *   none    no previous accountant to deal with
 */
export type ClearanceMode = "client" | "firm" | "none";

export const isClearanceMode = (v: unknown): v is ClearanceMode => v === "client" || v === "firm" || v === "none";

export function readClearanceMode(meta: unknown, staffHasDetails = false): ClearanceMode {
  const m = (meta ?? {}) as { includeClearance?: unknown; clearanceMode?: unknown };
  // includeClearance is what signing obeys, so it wins if the two ever differ.
  if (m.includeClearance !== false) return "client";
  if (m.clearanceMode === "firm" || m.clearanceMode === "none") return m.clearanceMode;
  // Letters sent before the choice was kept only recorded that the client is not asked.
  return staffHasDetails ? "firm" : "none";
}

/**
 * A draft keeps its choices under wizardDraft until it is sent. Lay them over
 * the rest, so a draft reads like the letter it will become.
 */
export function readableMeta(status: string | null | undefined, letterMeta: unknown): Record<string, unknown> {
  const meta = (letterMeta ?? {}) as Record<string, unknown>;
  if (status !== "draft") return meta;
  const { businessAddress, ...draft } = (meta.wizardDraft ?? {}) as Record<string, unknown>;
  const set = Object.fromEntries(Object.entries(draft).filter(([, v]) => v !== undefined && v !== null));
  if (isClearanceMode(set.clearanceMode)) set.includeClearance = set.clearanceMode === "client";
  return { ...meta, ...set, ...(businessAddress ? { clientAddress: businessAddress } : {}) };
}

export const CLEARANCE_MODE_OPTIONS = [
  { value: "client", label: "Ask the client", on: "bg-amber-100 border-amber-300 text-amber-900",
    hint: "The client gives the details when they sign. We then email the accountant and follow up every 5 days." },
  { value: "firm", label: "We handle it", on: "bg-blue-100 border-blue-300 text-blue-900",
    hint: "The client is not asked, and nothing is sent on its own. Fill in the details below and send when you are ready." },
  { value: "none", label: "Not needed", on: "bg-gray-200 border-gray-300 text-gray-700",
    hint: "No previous accountant to contact. The client is not asked and nothing is sent." },
] as const satisfies ReadonlyArray<{ value: ClearanceMode; label: string; on: string; hint: string }>;
