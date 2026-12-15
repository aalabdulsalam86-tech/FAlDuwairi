import "server-only";
import type { Tx } from "@/server/db";
import { isUuid, withSystem } from "@/server/db";
import { AppError } from "@/server/errors";
import { can, tenantTx, type BusinessContext, type Role } from "@/server/context";
import type { SessionUser } from "@/server/auth";
import { fieldErrors } from "@/lib/validation/common";
import { INVITE_TTL_DAYS, inviteSchema, isInvitableRole, isInviteToken, sameEmail, type InvitableRole } from "@/lib/validation/team";
import { audit, hashToken, newPublicToken } from "./common";

export type MemberStatus = "active" | "suspended" | "removed";

export interface TeamMember {
  id: string;
  userId: string;
  name: string | null;
  email: string;
  role: Role;
  status: MemberStatus;
  createdAt: Date;
  isOwner: boolean;
  isSelf: boolean;
}

export interface TeamInvitation {
  id: string;
  email: string;
  role: InvitableRole;
  createdAt: Date;
  expiresAt: Date;
  invitedByName: string | null;
  expired: boolean;
}

export interface TeamOverview {
  members: TeamMember[];
  invitations: TeamInvitation[];
  /** Active members + pending (unexpired) invitations against the plan's user limit (null = unlimited). */
  seats: { used: number; limit: number | null; available: boolean };
}

function assertManage(ctx: BusinessContext) {
  if (!can(ctx, "team.manage")) throw new AppError("forbidden");
}

/** Demo businesses are sample data: no seat limit. */
function seatLimit(ctx: BusinessContext): number | null {
  return ctx.business.isDemo ? null : ctx.entitlements.limits.users;
}

async function usedSeats(tx: Tx, businessId: string, exceptInvitation?: string): Promise<number> {
  const [row] = await tx<{ used: number }[]>`
    select (select count(*) from app.business_members where business_id = ${businessId} and status = 'active')::int
         + (select count(*) from app.invitations where business_id = ${businessId} and accepted_at is null and revoked_at is null
              and expires_at > now() ${exceptInvitation ? tx`and id <> ${exceptInvitation}` : tx``})::int as used`;
  return row?.used ?? 0;
}

/** Serialises seat-changing operations per business so two invites cannot both take the last seat. */
async function lockSeats(tx: Tx, businessId: string) {
  await tx`select pg_advisory_xact_lock(hashtextextended(${"team:" + businessId}, 0))`;
}

async function assertSeat(tx: Tx, ctx: BusinessContext, exceptInvitation?: string) {
  const limit = seatLimit(ctx);
  if (limit === null) return;
  if ((await usedSeats(tx, ctx.business.id, exceptInvitation)) >= limit) {
    throw new AppError("plan_limit", "users", { metric: "users", limit });
  }
}

export async function getTeam(ctx: BusinessContext): Promise<TeamOverview> {
  assertManage(ctx);
  return tenantTx(ctx, async (tx) => {
    const bid = ctx.business.id;
    const members = await tx<Omit<TeamMember, "isOwner" | "isSelf">[]>`
      select m.id, m.user_id, p.full_name as name, p.email, m.role, m.status, m.created_at
      from app.business_members m
      join app.profiles p on p.id = m.user_id
      join app.roles r on r.key = m.role
      where m.business_id = ${bid} and m.status <> 'removed'
      order by r.sort, m.created_at`;
    const invitations = await tx<TeamInvitation[]>`
      select i.id, i.email, i.role, i.created_at, i.expires_at, coalesce(p.full_name, p.email) as invited_by_name,
             i.expires_at <= now() as expired
      from app.invitations i left join app.profiles p on p.id = i.invited_by
      where i.business_id = ${bid} and i.accepted_at is null and i.revoked_at is null
      order by i.created_at desc`;
    const used = await usedSeats(tx, bid);
    const limit = seatLimit(ctx);
    return {
      members: members.map((m) => ({ ...m, isOwner: m.role === "owner" || m.userId === ctx.business.ownerId, isSelf: m.userId === ctx.userId })),
      invitations,
      seats: { used, limit, available: limit === null || used < limit },
    };
  });
}

export interface CreatedInvitation {
  id: string;
  email: string;
  role: InvitableRole;
  token: string;
  expiresAt: Date;
}

/** Creates an invitation. Only the SHA-256 hash of the token is stored; the token goes out by email and link. */
export async function inviteMember(ctx: BusinessContext, raw: unknown): Promise<CreatedInvitation> {
  assertManage(ctx);
  const parsed = inviteSchema.safeParse(raw);
  if (!parsed.success) throw new AppError("validation", "invite", { fieldErrors: fieldErrors(parsed.error) });
  const { email, role } = parsed.data;
  return tenantTx(ctx, async (tx) => {
    const bid = ctx.business.id;
    await lockSeats(tx, bid);
    const [member] = await tx<{ status: MemberStatus }[]>`
      select m.status from app.business_members m join app.profiles p on p.id = m.user_id
      where m.business_id = ${bid} and lower(p.email) = ${email} and m.status <> 'removed'`;
    if (member) throw new AppError("conflict", "already_member", { reason: "already_member" });
    // A new invitation to the same email replaces the earlier one (it never takes a second seat).
    await tx`update app.invitations set revoked_at = now()
      where business_id = ${bid} and lower(email) = ${email} and accepted_at is null and revoked_at is null`;
    await assertSeat(tx, ctx);
    const { token, hash } = newPublicToken();
    const [row] = await tx<{ id: string; expiresAt: Date }[]>`
      insert into app.invitations (business_id, email, role, token_hash, invited_by, expires_at)
      values (${bid}, ${email}, ${role}, ${hash}, ${ctx.userId}, now() + make_interval(days => ${INVITE_TTL_DAYS}))
      returning id, expires_at`;
    if (!row) throw new AppError("unknown");
    await audit(tx, ctx, "team.invited", "invitation", row.id, { email, role });
    return { id: row.id, email, role, token, expiresAt: row.expiresAt };
  });
}

/** Issues a fresh link (new token, new 7-day expiry) for a pending or expired invitation. */
export async function resendInvitation(ctx: BusinessContext, invitationId: string): Promise<CreatedInvitation> {
  assertManage(ctx);
  if (!isUuid(invitationId)) throw new AppError("not_found");
  return tenantTx(ctx, async (tx) => {
    const bid = ctx.business.id;
    await lockSeats(tx, bid);
    const [inv] = await tx<{ id: string; email: string; role: InvitableRole }[]>`
      select id, email, role from app.invitations
      where id = ${invitationId} and business_id = ${bid} and accepted_at is null and revoked_at is null for update`;
    if (!inv) throw new AppError("not_found");
    await assertSeat(tx, ctx, inv.id);
    const { token, hash } = newPublicToken();
    const [row] = await tx<{ expiresAt: Date }[]>`
      update app.invitations set token_hash = ${hash}, expires_at = now() + make_interval(days => ${INVITE_TTL_DAYS})
      where id = ${inv.id} returning expires_at`;
    await audit(tx, ctx, "team.invite_resent", "invitation", inv.id, { email: inv.email });
    return { id: inv.id, email: inv.email, role: inv.role, token, expiresAt: row!.expiresAt };
  });
}

export async function revokeInvitation(ctx: BusinessContext, invitationId: string): Promise<void> {
  assertManage(ctx);
  if (!isUuid(invitationId)) throw new AppError("not_found");
  await tenantTx(ctx, async (tx) => {
    const rows = await tx<{ email: string }[]>`
      update app.invitations set revoked_at = now()
      where id = ${invitationId} and business_id = ${ctx.business.id} and accepted_at is null and revoked_at is null
      returning email`;
    if (rows.length === 0) throw new AppError("not_found");
    await audit(tx, ctx, "team.invite_revoked", "invitation", invitationId, { email: rows[0]!.email });
  });
}

/** Loads a member the caller may change: never the owner, never themselves. */
async function lockMember(tx: Tx, ctx: BusinessContext, memberId: string) {
  if (!isUuid(memberId)) throw new AppError("not_found");
  // Checked before locking: the write policy hides owner rows from FOR UPDATE, which would read as "not found".
  const [m] = await tx<{ id: string; userId: string; role: Role; status: MemberStatus }[]>`
    select id, user_id, role, status from app.business_members
    where id = ${memberId} and business_id = ${ctx.business.id} and status <> 'removed'`;
  if (!m) throw new AppError("not_found");
  if (m.role === "owner" || m.userId === ctx.business.ownerId) throw new AppError("forbidden", "owner", { reason: "owner" });
  if (m.userId === ctx.userId) throw new AppError("forbidden", "self", { reason: "self" });
  const [locked] = await tx<{ role: Role; status: MemberStatus }[]>`
    select role, status from app.business_members where id = ${m.id} and status <> 'removed' for update`;
  if (!locked) throw new AppError("not_found");
  return { ...m, ...locked };
}

export async function changeMemberRole(ctx: BusinessContext, memberId: string, role: string): Promise<void> {
  assertManage(ctx);
  if (!isInvitableRole(role)) throw new AppError("validation", "role", { fieldErrors: { role: "requiredField" } });
  await tenantTx(ctx, async (tx) => {
    const m = await lockMember(tx, ctx, memberId);
    if (m.role === role) return;
    await tx`update app.business_members set role = ${role} where id = ${m.id}`;
    await audit(tx, ctx, "team.role_changed", "member", m.id, { userId: m.userId, from: m.role, to: role });
  });
}

/** Suspend (access paused, membership kept) or reactivate. Reactivating takes a seat again. */
export async function setMemberStatus(ctx: BusinessContext, memberId: string, status: "active" | "suspended"): Promise<void> {
  assertManage(ctx);
  if (status !== "active" && status !== "suspended") throw new AppError("validation", "status");
  await tenantTx(ctx, async (tx) => {
    await lockSeats(tx, ctx.business.id);
    const m = await lockMember(tx, ctx, memberId);
    if (m.status === status) return;
    if (status === "active") await assertSeat(tx, ctx);
    await tx`update app.business_members set status = ${status} where id = ${m.id}`;
    await audit(tx, ctx, status === "active" ? "team.member_reactivated" : "team.member_suspended", "member", m.id, { userId: m.userId });
  });
}

export async function removeMember(ctx: BusinessContext, memberId: string): Promise<void> {
  assertManage(ctx);
  await tenantTx(ctx, async (tx) => {
    const m = await lockMember(tx, ctx, memberId);
    await tx`update app.business_members set status = 'removed' where id = ${m.id}`;
    await audit(tx, ctx, "team.member_removed", "member", m.id, { userId: m.userId, role: m.role });
  });
}

// ---------------------------------------------------------------------------
// Public invitation page (/invite/[token])
// ---------------------------------------------------------------------------

export type InvitationState = "valid" | "expired" | "revoked" | "accepted";

export interface InvitationPreview {
  businessName: string;
  role: InvitableRole;
  /** Server-side only: compared with the signed-in user's email; pages show it masked. */
  email: string;
  state: InvitationState;
}

/**
 * Resolves an invitation by token. The token is checked for shape and hashed before the lookup, and only
 * the hash reaches the database (RLS is bypassed: the invitee is not a member yet).
 */
export async function getInvitationPreview(token: string): Promise<InvitationPreview | null> {
  if (!isInviteToken(token)) return null;
  const hash = hashToken(token);
  const [row] = await withSystem((tx) =>
    tx<{ businessName: string; role: InvitableRole; email: string; expired: boolean; acceptedAt: Date | null; revokedAt: Date | null }[]>`
      select b.name as business_name, i.role, i.email, i.expires_at <= now() as expired, i.accepted_at, i.revoked_at
      from app.invitations i join app.businesses b on b.id = i.business_id and b.deleted_at is null
      where i.token_hash = ${hash}`,
  );
  if (!row) return null;
  const state: InvitationState = row.acceptedAt ? "accepted" : row.revokedAt ? "revoked" : row.expired ? "expired" : "valid";
  return { businessName: row.businessName, role: row.role, email: row.email, state };
}

/**
 * Accepts an invitation for the signed-in user: token hash, expiry, not revoked/accepted, and the invited
 * email must match the user's email. Creates (or re-activates) the membership. Returns the business id.
 */
export async function acceptInvitation(user: SessionUser, token: string): Promise<{ businessId: string }> {
  if (!isInviteToken(token)) throw new AppError("not_found");
  const hash = hashToken(token);
  return withSystem(async (tx) => {
    const [inv] = await tx<
      { id: string; businessId: string; email: string; role: InvitableRole; expired: boolean; acceptedAt: Date | null; revokedAt: Date | null }[]
    >`
      select i.id, i.business_id, i.email, i.role, i.expires_at <= now() as expired, i.accepted_at, i.revoked_at
      from app.invitations i join app.businesses b on b.id = i.business_id and b.deleted_at is null
      where i.token_hash = ${hash}
      for update of i`;
    if (!inv) throw new AppError("not_found");
    if (inv.acceptedAt || inv.revokedAt || inv.expired) {
      throw new AppError("invalid_state", "invitation", { reason: inv.acceptedAt ? "accepted" : inv.revokedAt ? "revoked" : "expired" });
    }
    if (!sameEmail(inv.email, user.email)) throw new AppError("forbidden", "email_mismatch", { reason: "email_mismatch" });
    const [profile] = await tx`select 1 from app.profiles where id = ${user.id} and deleted_at is null`;
    if (!profile) throw new AppError("unauthenticated");
    // Never touches an owner row; a removed or suspended member comes back with the invited role.
    await tx`
      insert into app.business_members (business_id, user_id, role, status)
      values (${inv.businessId}, ${user.id}, ${inv.role}, 'active')
      on conflict (business_id, user_id) do update
        set role = excluded.role, status = 'active', extra_permissions = '{}', revoked_permissions = '{}'
        where app.business_members.role <> 'owner'`;
    await tx`update app.invitations set accepted_at = now(), accepted_by = ${user.id} where id = ${inv.id}`;
    await tx`update app.profiles set last_business_id = ${inv.businessId} where id = ${user.id}`;
    await audit(tx, { userId: user.id, business: { id: inv.businessId } }, "team.invitation_accepted", "invitation", inv.id, { role: inv.role });
    return { businessId: inv.businessId };
  });
}
