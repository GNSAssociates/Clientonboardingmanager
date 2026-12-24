import { eq, and, gt, sql, isNull } from "drizzle-orm";
import { getDb } from "../client";
import { users } from "../schema/tenancy";
import { userCredentials, authSessions, twoFactorCodes } from "../schema/auth";
import { userRoles } from "../schema/tenancy";
import { roles } from "../schema/tenancy";

const db = () => getDb();

// ── Module access (Partner permissions panel) ─────────────────────────────────
// A per-role toggle for which modules (Onboarding / Invoice Summarizer) a role
// can reach. Stored in the `module_access` table. The app always falls back to
// hard-coded role rules if this table is empty or unreadable, so it can never
// lock anyone out.

export async function getModuleAccessMap(): Promise<
  Record<string, { onboarding: boolean; invoice: boolean }>
> {
  const rows = (await db().execute(sql`
    SELECT role_name, can_onboarding, can_invoice FROM module_access
  `)) as unknown as Array<{
    role_name: string;
    can_onboarding: boolean;
    can_invoice: boolean;
  }>;
  const map: Record<string, { onboarding: boolean; invoice: boolean }> = {};
  for (const r of rows) {
    map[r.role_name] = { onboarding: !!r.can_onboarding, invoice: !!r.can_invoice };
  }
  return map;
}

export async function upsertModuleAccess(
  entries: Array<{ role: string; onboarding: boolean; invoice: boolean }>,
): Promise<void> {
  for (const e of entries) {
    await db().execute(sql`
      INSERT INTO module_access (role_name, can_onboarding, can_invoice, updated_at)
      VALUES (${e.role}, ${e.onboarding}, ${e.invoice}, now())
      ON CONFLICT (role_name) DO UPDATE SET
        can_onboarding = EXCLUDED.can_onboarding,
        can_invoice = EXCLUDED.can_invoice,
        updated_at = now()
    `);
  }
}

// ── User + credential operations ──────────────────────────────────────────────

/** Look up just the email for a user id (used to build the invoice-app SSO token). */
export async function getUserEmailById(userId: string): Promise<string | null> {
  const rows = await db()
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return rows[0]?.email ?? null;
}

export async function findUserByEmail(email: string) {
  const rows = await db()
    .select({
      id: users.id,
      email: users.email,
      displayName: users.displayName,
      status: users.status,
      entityId: users.entityId,
    })
    .from(users)
    .where(eq(users.email, email.toLowerCase().trim()))
    .limit(1);
  return rows[0] ?? null;
}

export async function findUserWithCredentials(email: string) {
  const rows = await db()
    .select({
      id: users.id,
      email: users.email,
      displayName: users.displayName,
      status: users.status,
      entityId: users.entityId,
      passwordHash: userCredentials.passwordHash,
      twoFactorEnabled: userCredentials.twoFactorEnabled,
    })
    .from(users)
    .leftJoin(userCredentials, eq(users.id, userCredentials.userId))
    .where(eq(users.email, email.toLowerCase().trim()))
    .limit(1);
  return rows[0] ?? null;
}

export async function getUserRoles(userId: string): Promise<string[]> {
  const rows = await db()
    .select({ roleName: roles.name })
    .from(userRoles)
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .where(eq(userRoles.userId, userId));
  return rows.map((r) => r.roleName);
}

/** Every account with its status and roles, for checking logins that are already signed in. */
export async function listStaffStates(): Promise<Array<{ id: string; disabled: boolean; roles: string[] }>> {
  const rows = await db()
    .select({ id: users.id, status: users.status, roleName: roles.name })
    .from(users)
    .leftJoin(userRoles, eq(userRoles.userId, users.id))
    .leftJoin(roles, eq(userRoles.roleId, roles.id))
    .where(isNull(users.deletedAt));
  const byId = new Map<string, { id: string; disabled: boolean; roles: string[] }>();
  for (const r of rows) {
    const u = byId.get(r.id) ?? { id: r.id, disabled: r.status === "disabled", roles: [] };
    if (r.roleName && !u.roles.includes(r.roleName)) u.roles.push(r.roleName);
    byId.set(r.id, u);
  }
  return [...byId.values()];
}

export async function getUserEntityIds(userId: string): Promise<string[]> {
  const rows = await db()
    .select({ entityId: userRoles.entityId })
    .from(userRoles)
    .where(eq(userRoles.userId, userId));
  return rows.map((r) => r.entityId).filter((id): id is string => id !== null);
}

export async function createUserWithCredentials(data: {
  email: string;
  displayName: string;
  passwordHash: string;
  entityId?: string;
}) {
  const [user] = await db()
    .insert(users)
    .values({
      email: data.email.toLowerCase().trim(),
      displayName: data.displayName,
      authProvider: "local",
      entityId: data.entityId,
      status: "active",
    })
    .returning();
  if (!user) throw new Error("Failed to create user");
  await db().insert(userCredentials).values({
    userId: user.id,
    passwordHash: data.passwordHash,
  });
  return user;
}

export async function updatePasswordHash(userId: string, passwordHash: string) {
  await db()
    .update(userCredentials)
    .set({ passwordHash, updatedAt: new Date() })
    .where(eq(userCredentials.userId, userId));
}

// ── Password reset tokens ─────────────────────────────────────────────────────

export async function setResetToken(userId: string, token: string, expiresAt: Date) {
  const existing = await db()
    .select({ id: userCredentials.id })
    .from(userCredentials)
    .where(eq(userCredentials.userId, userId))
    .limit(1);
  if (existing.length === 0) return;
  await db()
    .update(userCredentials)
    .set({ resetToken: token, resetTokenExpiresAt: expiresAt, updatedAt: new Date() })
    .where(eq(userCredentials.userId, userId));
}

export async function findUserByResetToken(token: string) {
  const rows = await db()
    .select({
      userId: userCredentials.userId,
      resetTokenExpiresAt: userCredentials.resetTokenExpiresAt,
    })
    .from(userCredentials)
    .where(eq(userCredentials.resetToken, token))
    .limit(1);
  return rows[0] ?? null;
}

export async function clearResetToken(userId: string) {
  await db()
    .update(userCredentials)
    .set({ resetToken: null, resetTokenExpiresAt: null, updatedAt: new Date() })
    .where(eq(userCredentials.userId, userId));
}

// ── Session management ────────────────────────────────────────────────────────

export async function createAuthSession(data: {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  rememberMe: boolean;
}) {
  const [row] = await db().insert(authSessions).values(data).returning();
  return row;
}

export async function findAuthSession(tokenHash: string) {
  const rows = await db()
    .select()
    .from(authSessions)
    .where(
      and(
        eq(authSessions.tokenHash, tokenHash),
        gt(authSessions.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function deleteAuthSession(tokenHash: string) {
  await db().delete(authSessions).where(eq(authSessions.tokenHash, tokenHash));
}

export async function deleteUserSessions(userId: string) {
  await db().delete(authSessions).where(eq(authSessions.userId, userId));
}

// ── 2FA codes ─────────────────────────────────────────────────────────────────

export async function create2FACode(userId: string, code: string, expiresAt: Date) {
  await db().delete(twoFactorCodes).where(eq(twoFactorCodes.userId, userId));
  const [row] = await db()
    .insert(twoFactorCodes)
    .values({ userId, code, expiresAt })
    .returning();
  return row;
}

export async function verify2FACode(userId: string, code: string) {
  const rows = await db()
    .select()
    .from(twoFactorCodes)
    .where(
      and(
        eq(twoFactorCodes.userId, userId),
        eq(twoFactorCodes.code, code),
        eq(twoFactorCodes.used, false),
        gt(twoFactorCodes.expiresAt, new Date()),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row) return false;
  await db()
    .update(twoFactorCodes)
    .set({ used: true, updatedAt: new Date() })
    .where(eq(twoFactorCodes.id, row.id));
  return true;
}

export async function increment2FAAttempts(userId: string) {
  await db()
    .update(twoFactorCodes)
    .set({ attempts: sql`${twoFactorCodes.attempts} + 1` })
    .where(and(eq(twoFactorCodes.userId, userId), eq(twoFactorCodes.used, false)));
}

// ── Staff management ──────────────────────────────────────────────────────────

export async function listAllStaff() {
  const staffRows = await db()
    .select({
      id: users.id,
      email: users.email,
      displayName: users.displayName,
      status: users.status,
      entityId: users.entityId,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(sql`${users.deletedAt} IS NULL`)
    .orderBy(users.createdAt);

  const allRoles = await db()
    .select({
      userId: userRoles.userId,
      roleName: roles.name,
    })
    .from(userRoles)
    .innerJoin(roles, eq(userRoles.roleId, roles.id));

  const roleMap = new Map<string, string[]>();
  for (const r of allRoles) {
    const arr = roleMap.get(r.userId) ?? [];
    arr.push(r.roleName);
    roleMap.set(r.userId, arr);
  }

  return staffRows.map((s) => ({
    ...s,
    roles: roleMap.get(s.id) ?? [],
  }));
}

export async function assignRole(userId: string, roleName: string, entityId?: string) {
  const [role] = await db()
    .select({ id: roles.id })
    .from(roles)
    .where(eq(roles.name, roleName as any))
    .limit(1);
  if (!role) throw new Error(`Role "${roleName}" not found`);
  await db()
    .insert(userRoles)
    .values({ userId, roleId: role.id, entityId })
    .onConflictDoNothing();
}

export async function removeUserRoles(userId: string) {
  await db().delete(userRoles).where(eq(userRoles.userId, userId));
}

export async function updateUserStatus(userId: string, status: "active" | "disabled") {
  await db()
    .update(users)
    .set({ status, updatedAt: new Date() })
    .where(eq(users.id, userId));
}

export async function deleteUser(userId: string) {
  // Remove all access (roles, credentials, sessions, 2FA codes) and FREE THE
  // EMAIL by renaming the row to a unique tombstone. The row is kept (not hard
  // deleted) so any historical references stay valid, but the original email
  // becomes immediately reusable — a re-added staff member with the same email
  // no longer hits "already exists".
  await db().delete(userRoles).where(eq(userRoles.userId, userId));
  await db().delete(twoFactorCodes).where(eq(twoFactorCodes.userId, userId));
  await db().delete(userCredentials).where(eq(userCredentials.userId, userId));
  await deleteUserSessions(userId);
  await db()
    .update(users)
    .set({
      deletedAt: new Date(),
      status: "disabled",
      email: `deleted+${userId}@deleted.local`,
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId));
}

