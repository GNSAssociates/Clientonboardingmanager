import "server-only";
import type { AuthSession } from "@gns/core";
import { listStaffStates } from "@gns/db";
import { isDevAuthEnabled } from "./dev";

/**
 * Who is still a member of staff, and in which roles, right now.
 *
 * The login cookie is signed once and lasts up to 20 days, so on its own it kept
 * working after an account was disabled, removed or given fewer roles. Every
 * session is checked against this short-lived copy of the staff list instead of
 * asking the database on every request. If the list cannot be read, the cookie
 * alone decides, as before: a database hiccup must not sign everybody out.
 */
type Staff = Map<string, { disabled: boolean; roles: string[] }>;
const REFRESH_MS = 20_000;
// On globalThis because each route is bundled separately and must share one copy.
const g = globalThis as unknown as { __gnsStaff?: { at: number; busy: Promise<void> | null; staff: Staff | null } };
const state = (g.__gnsStaff ??= { at: 0, busy: null, staff: null });

/** Read the list again now; called straight after a change so it takes effect at once. */
export async function refreshStaffState(): Promise<void> {
  state.at = Date.now();
  try {
    const rows = await listStaffStates();
    state.staff = new Map(rows.map((r) => [r.id, { disabled: r.disabled, roles: r.roles }]));
  } catch (e) {
    console.error("staff list not refreshed, using the last one:", e);
  }
}

export function withCurrentStaff(session: AuthSession): AuthSession | null {
  if (Date.now() - state.at > REFRESH_MS && !state.busy) {
    state.busy = refreshStaffState().finally(() => { state.busy = null; });
  }
  if (!state.staff) return session;
  const now = state.staff.get(session.userId);
  if (!now) return isDevAuthEnabled() && session.userId.startsWith("00000000-0000-4000-8000-") ? session : null;
  if (now.disabled) return null;
  return { ...session, roles: now.roles as AuthSession["roles"], isAdmin: now.roles.includes("Admin") };
}
