/**
 * Whether a client is asked for their ID documents. Pure, so the wizard, the
 * signing page and the emails all read the choice the same way.
 *
 *   ask       the client is asked at signing and reminded until they upload
 *   received  we already hold them (email, in person, an existing client)
 *   none      nobody has decided to ask: no email, but still outstanding
 *
 * Kept in letterMeta.idDocsMode. Clients from before the choice existed have
 * none: they were asked, unless someone stopped their reminders.
 */
export type IdDocsMode = "ask" | "received" | "none";

export const isIdDocsMode = (v: unknown): v is IdDocsMode => v === "ask" || v === "received" || v === "none";

export function readIdDocsMode(letterMeta: unknown, acceptanceData?: unknown): IdDocsMode {
  const m = (letterMeta as { idDocsMode?: unknown } | null | undefined)?.idDocsMode;
  if (isIdDocsMode(m)) return m;
  return (acceptanceData as { stopClientChase?: unknown } | null | undefined)?.stopClientChase === true ? "none" : "ask";
}

/** A document we hold, whether the client uploaded it or staff marked it as received another way. */
export const isDocHeld = (status: string | null | undefined): boolean => status === "uploaded" || status === "received";

/** Who marked a document as received, and when. Keyed by document type in letterMeta.idDocsLog. */
export type IdDocsLog = Record<string, { by: string; at: string }>;
export const readIdDocsLog = (letterMeta: unknown): IdDocsLog =>
  ((letterMeta as { idDocsLog?: IdDocsLog } | null | undefined)?.idDocsLog) ?? {};

export const ID_DOCS_OPTIONS = [
  { value: "ask", label: "Ask the client", on: "bg-amber-100 border-amber-300 text-amber-900",
    hint: "They are asked when they sign, then reminded every 2 days until they upload." },
  { value: "received", label: "Already received", on: "bg-green-100 border-green-300 text-green-900",
    hint: "You have them another way, such as email or in person. The client is not asked." },
  { value: "none", label: "Don't ask", on: "bg-gray-200 border-gray-300 text-gray-700",
    hint: "No request and no reminders. The documents still show as outstanding here." },
] as const satisfies ReadonlyArray<{ value: IdDocsMode; label: string; on: string; hint: string }>;
