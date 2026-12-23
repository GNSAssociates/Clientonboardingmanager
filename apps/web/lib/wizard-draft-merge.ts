/**
 * Lay one step's save over what the draft already holds.
 *
 * Each wizard step sends only what it knows. Writing that as the whole draft
 * dropped the other step's choices (special terms, the 64-8, the Direct Debit
 * clause), so a field that is not sent is kept; a field sent empty is cleared.
 */
export function mergeWizardDraft(
  saved: Record<string, unknown> | undefined,
  sent: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(saved ?? {}) };
  for (const [k, v] of Object.entries(sent)) if (v !== undefined) out[k] = v;
  return out;
}
