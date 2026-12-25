import "server-only";
import { getDb } from "@gns/db";
import { sql } from "drizzle-orm";
import { leadsSession } from "./leads-auth";
import { getLead, type Lead } from "./lead-store";
import { canSeeLead, DEFAULT_LEVEL, LEAD_LEVELS, type LeadAccess, type LeadLevel } from "./lead-access-rules";

/** Who sees which leads: lead-access-rules.ts explains the levels. Every leads API goes through here. */
let ready: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  ready ??= getDb().execute(sql.raw(`CREATE TABLE IF NOT EXISTS lead_access (
      user_id uuid PRIMARY KEY, level text NOT NULL, updated_by uuid, updated_at timestamptz NOT NULL DEFAULT now())`))
    .then(() => undefined).catch((e) => { ready = null; throw e; });
  return ready;
}
const asLevel = (v: unknown): LeadLevel => (LEAD_LEVELS as readonly unknown[]).includes(v) ? (v as LeadLevel) : DEFAULT_LEVEL;

export interface LeadsViewer extends LeadAccess { name: string | null }

/** The signed-in person and what they may see; null when they may not use leads. A failed read of the settings shows nothing extra. */
export async function leadsViewer(): Promise<LeadsViewer | null> {
  const session = await leadsSession();
  if (!session) return null;
  const who = { userId: session.userId, name: session.displayName ?? null };
  if (session.isAdmin) return { ...who, level: "all", manage: true };
  await ensureTable();
  const rows = (await getDb().execute(sql`SELECT level FROM lead_access WHERE user_id = ${session.userId}::uuid`)) as unknown as Array<{ level: string }>;
  return { ...who, level: asLevel(rows[0]?.level), manage: false };
}

/** One lead, only if this person may see it. "Not found" either way, so nobody learns a lead exists. */
export async function visibleLead(id: string): Promise<{ viewer: LeadsViewer; lead: Lead } | { status: 401 | 404 }> {
  const viewer = await leadsViewer();
  if (!viewer) return { status: 401 };
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { status: 404 };
  const lead = await getLead(id);
  return lead && canSeeLead(viewer, lead) ? { viewer, lead } : { status: 404 };
}

export interface LeadsPerson { id: string; name: string; email: string; roles: string[]; level: LeadLevel; locked: boolean }

/** Every active member of staff, with their level. Administrators are always "all". */
export async function leadsPeople(): Promise<LeadsPerson[]> {
  await ensureTable();
  const rows = (await getDb().execute(sql`
    SELECT u.id, coalesce(u.display_name, u.email) AS name, u.email, a.level,
           array_to_string(array_agg(DISTINCT r.name::text), ',') AS roles
    FROM users u
    JOIN user_roles ur ON ur.user_id = u.id
    JOIN roles r ON r.id = ur.role_id
    LEFT JOIN lead_access a ON a.user_id = u.id
    WHERE u.deleted_at IS NULL AND u.status = 'active' AND r.name::text NOT IN ('Client', 'System')
    GROUP BY u.id, u.display_name, u.email, a.level
    ORDER BY 2
  `)) as unknown as Array<{ id: string; name: string; email: string; level: string | null; roles: string }>;
  return rows.map((r) => {
    const roles = String(r.roles ?? "").split(",").filter(Boolean), locked = roles.includes("Admin");
    return { id: String(r.id), name: r.name, email: r.email, roles, locked, level: locked ? "all" : asLevel(r.level) };
  });
}

export async function setLeadLevel(userId: string, level: LeadLevel, by: string): Promise<void> {
  await ensureTable();
  await getDb().execute(sql`
    INSERT INTO lead_access (user_id, level, updated_by) VALUES (${userId}::uuid, ${level}, ${by}::uuid)
    ON CONFLICT (user_id) DO UPDATE SET level = EXCLUDED.level, updated_by = EXCLUDED.updated_by, updated_at = now()`);
}

export async function staffEmail(userId: string): Promise<string | null> {
  const rows = (await getDb().execute(sql`SELECT lower(email) AS email FROM users WHERE id = ${userId}::uuid`)) as unknown as Array<{ email: string }>;
  return rows[0]?.email ?? null;
}
