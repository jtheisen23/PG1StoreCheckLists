import type { Role } from "@prisma/client";

/**
 * What a role may do, independent of which stores they are scoped to.
 *
 * Kept out of `permissions.ts` — and away from `server-only` and Prisma — for
 * one reason: these are the rules that decide who can destroy a checklist, and
 * a rule that cannot be unit tested is a rule nobody notices loosening. The
 * scope-based checks, which need the database, stay next door. Prisma is only
 * imported for its types, so a client component (the role picker) can ask the
 * same questions the server does.
 *
 * Role is necessary but never sufficient for anything touching store data: a
 * user's `UserScope` rows still decide which stores they see. A President is
 * given the whole organization by holding an ORG scope, not by being a
 * President.
 */

/** Just enough of a signed-in user to answer a role question. */
export interface RoleHolder {
  role: Role;
}

/**
 * The two administrator roles. Both see every store by holding the role, and
 * both run the Admin section. A Config Admin is everything an Administrator is
 * except two things: they cannot reach email (the account, its rules, or a
 * checklist's own recipients), and they cannot make anyone an Administrator or
 * change an Administrator's account — either would be a way round the first.
 */
export const ORG_ROLES: Role[] = ["ADMIN", "CONFIG_ADMIN"];

/** Either kind of administrator. */
export function isAdministrator(user: RoleHolder) {
  return ORG_ROLES.includes(user.role);
}

/**
 * Multi-store leadership: the Activity log, the Locations rollup and the
 * activity export. Company officers belong here — the whole reason the role
 * exists is to look across the fleet — while an Operator does not, because an
 * Operator runs stores rather than oversees them.
 */
export const LEADER_ROLES: Role[] = [
  "ADMIN",
  "CONFIG_ADMIN",
  "PRESIDENT",
  "VICE_PRESIDENT",
  "DIRECTOR_OF_OPS",
  "REGIONAL",
  "DISTRICT",
];

/** Runs stores rather than oversees them, but answers for their numbers. */
const STORE_LEADERSHIP: Role[] = ["OPERATOR", "GM"];

/**
 * Creating, editing, publishing, archiving and deleting checklists — and the
 * gate on the whole Admin section. Administrators only, deliberately: a
 * checklist is the definition every store in the fleet walks, so changing one
 * reaches all of them and removing part of one reaches the record of what they
 * did. Seniority is not the same as system administration, so a President sees
 * everything and configures nothing.
 */
export function canManageTemplates(user: RoleHolder) {
  return isAdministrator(user);
}

export function canManageUsers(user: RoleHolder) {
  return isAdministrator(user);
}

export function canManageLocations(user: RoleHolder) {
  return isAdministrator(user);
}

/**
 * Connecting the company's mail account and deciding who is emailed what —
 * the rules under Admin → Email and a checklist's own list of addresses.
 * Full Administrators only, so a Config Admin finds Email locked: the account
 * sends as the company, and a rule can put every store's results in somebody's
 * inbox.
 */
export function canManageEmail(user: RoleHolder) {
  return user.role === "ADMIN";
}

/**
 * Whether `actor` may hand out `role`, adding a person or editing one. Only an
 * Administrator makes an Administrator: a Config Admin who could would simply
 * make one and sign in as it, and Email would be locked in name only.
 */
export function canGrantRole(actor: RoleHolder, role: Role) {
  if (!canManageUsers(actor)) return false;
  return role !== "ADMIN" || actor.role === "ADMIN";
}

/** The roles `actor` is offered when adding or editing someone, in the order given. */
export function grantableRoles(actor: RoleHolder, roles: readonly Role[]): Role[] {
  return roles.filter((role) => canGrantRole(actor, role));
}

/**
 * Whether `actor` may change anything about `target`'s account — role, stores,
 * password, or whether it is active. Null when they may, otherwise why not, in
 * words for the form.
 *
 * A Config Admin manages everyone except an Administrator. Setting an
 * Administrator's password is signing in as them, and deactivating the last
 * one leaves nobody who can reach Email.
 */
export function personChangeProblem(actor: RoleHolder, target: RoleHolder): string | null {
  if (!canManageUsers(actor)) return "Administrator access is required.";
  if (target.role === "ADMIN" && actor.role !== "ADMIN") {
    return "Only an Administrator can change an Administrator's account.";
  }
  return null;
}

/**
 * Whether `actor` may give `target` the role `to`. Null when they may,
 * otherwise why not, in words for the form.
 *
 * Nobody changes their own role. An administrator who demotes themselves by
 * mistake cannot undo it, and if they were the only one the organization has
 * no administrator left; asking a second administrator costs a minute. Which
 * stores someone sees is not a role, so an administrator may still change
 * their own access.
 */
export function roleChangeProblem(
  actor: RoleHolder & { id: string },
  target: RoleHolder & { id: string },
  to: Role,
): string | null {
  const problem = personChangeProblem(actor, target);
  if (problem) return problem;
  if (actor.id === target.id && to !== target.role) {
    return "You can't change your own role. Another administrator has to, so the organization can't lose its last administrator by accident.";
  }
  if (!canGrantRole(actor, to)) return "Only an Administrator can make someone an Administrator.";
  return null;
}

/** The scored rollup: leadership, plus whoever answers for a single store. */
export function canSeeDashboard(user: RoleHolder) {
  return isLeader(user) || STORE_LEADERSHIP.includes(user.role);
}

/** Leaders and store leadership can raise/assign work; staff resolve their own. */
export function canAssignActions(user: RoleHolder) {
  return (
    isLeader(user) ||
    STORE_LEADERSHIP.includes(user.role) ||
    user.role === "MANAGER"
  );
}

/**
 * Verifying a resolved action is a leadership check, not self-service. It stops
 * above the shift manager who most often resolved the thing in the first place.
 */
export function canVerifyActions(user: RoleHolder) {
  return isLeader(user) || STORE_LEADERSHIP.includes(user.role);
}

export function isLeader(user: RoleHolder) {
  return LEADER_ROLES.includes(user.role);
}
