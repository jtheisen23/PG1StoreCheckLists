import type { Role, UserRights } from "@prisma/client";

/**
 * What a person may do, independent of which stores they are scoped to.
 *
 * Kept out of `permissions.ts` — and away from `server-only` and Prisma — for
 * one reason: these are the rules that decide who can destroy a checklist, and
 * a rule that cannot be unit tested is a rule nobody notices loosening. The
 * scope-based checks, which need the database, stay next door. Prisma is only
 * imported for its types, so a client component (the access form) can ask the
 * same questions the server does.
 *
 * A person has two separate answers here. Their **role** is their job —
 * President down to Team Member — and decides what they do in the stores they
 * see: lead, assign, verify. Their **rights** decide what they may configure:
 * an Employee has no Admin section, a Config Admin has all of it except the
 * account email is sent from and the branding, an Administrator has
 * everything. The two are chosen apart on purpose, so a
 * Vice President can be trusted with the checklists and still be a Vice
 * President.
 *
 * Neither is sufficient for anything touching store data: a user's
 * `UserScope` rows decide which stores they see, administrators included. A
 * President is given the whole organization by holding an ORG scope, not by
 * being a President.
 */

/** Just enough of a signed-in user to answer a rights question. */
export interface RightsHolder {
  rights: UserRights;
}

/** Just enough of a signed-in user to answer any question in this file. */
export interface RoleHolder extends RightsHolder {
  role: Role;
}

/** Least to most: the order the User rights dropdown offers them. */
export const RIGHTS_ORDER: UserRights[] = ["EMPLOYEE", "CONFIG_ADMIN", "ADMIN"];

/**
 * The two administrator rights. Both run the Admin section, email rules
 * included. A Config Admin is everything an Administrator is except two
 * things: they cannot change the account the app sends email from or the
 * company's branding, and they cannot make anyone an Administrator or change
 * an Administrator's account — either would be a way round the first.
 */
export const ADMIN_RIGHTS: UserRights[] = ["CONFIG_ADMIN", "ADMIN"];

/** Either kind of administrator. */
export function isAdministrator(user: RightsHolder) {
  return ADMIN_RIGHTS.includes(user.rights);
}

/**
 * Multi-store leadership by job: the Activity log, the Locations rollup and
 * the activity export. Company officers belong here — the whole reason the
 * role exists is to look across the fleet — while an Operator does not,
 * because an Operator runs stores rather than oversees them. Administrators
 * of either kind are leaders too, whatever their job (`isLeader`): whoever
 * changes what the stores are asked to do answers for the log of it.
 */
export const LEADER_ROLES: Role[] = [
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
 * everything and configures nothing — unless somebody gives them the rights.
 */
export function canManageTemplates(user: RightsHolder) {
  return isAdministrator(user);
}

export function canManageUsers(user: RightsHolder) {
  return isAdministrator(user);
}

export function canManageLocations(user: RightsHolder) {
  return isAdministrator(user);
}

/**
 * Deciding who is emailed what: the alert rules and daily report under
 * Admin → Email, and a checklist's own list of addresses. Either kind of
 * administrator — setting up what the stores are asked to do includes who
 * hears about it. A rule can send any store's results to any address it
 * names, so every change to one is in the Activity log.
 */
export function canManageEmailRules(user: RightsHolder) {
  return isAdministrator(user);
}

/**
 * Connecting, changing, testing or disconnecting the account the app sends
 * from. Full Administrators only: it is the company's own mailbox and its
 * App Password, and every email the app sends goes out in its name.
 */
export function canManageEmailAccount(user: RightsHolder) {
  return user.rights === "ADMIN";
}

/**
 * The company's logo and name, on every page and every email. Full
 * Administrators only: it is the company's identity, not store setup.
 */
export function canManageBranding(user: RightsHolder) {
  return user.rights === "ADMIN";
}

/**
 * Whether `actor` may hand out `rights`, adding a person or editing one. Only
 * an Administrator makes an Administrator: a Config Admin who could would
 * simply make one and sign in as it, and the sending account and branding
 * would be locked in name only.
 * Every job title is anyone's to give who manages people — a role grants no
 * configuration.
 */
export function canGrantRights(actor: RightsHolder, rights: UserRights) {
  if (!canManageUsers(actor)) return false;
  return rights !== "ADMIN" || actor.rights === "ADMIN";
}

/** The rights `actor` is offered when adding or editing someone, least first. */
export function grantableRights(actor: RightsHolder): UserRights[] {
  return RIGHTS_ORDER.filter((rights) => canGrantRights(actor, rights));
}

/**
 * Whether `actor` may change anything about `target`'s account — role,
 * rights, stores, password, or whether it is active. Null when they may,
 * otherwise why not, in words for the form.
 *
 * A Config Admin manages everyone except an Administrator. Setting an
 * Administrator's password is signing in as them, and deactivating the last
 * one leaves nobody who can change the sending account or the branding.
 */
export function personChangeProblem(actor: RightsHolder, target: RightsHolder): string | null {
  if (!canManageUsers(actor)) return "Administrator access is required.";
  if (target.rights === "ADMIN" && actor.rights !== "ADMIN") {
    return "Only an Administrator can change an Administrator's account.";
  }
  return null;
}

/**
 * Whether `actor` may give `target` the rights `to`. Null when they may,
 * otherwise why not, in words for the form.
 *
 * Nobody changes their own rights. An administrator who takes theirs away by
 * mistake cannot undo it, and if they were the only one the organization has
 * no administrator left; asking a second administrator costs a minute. A job
 * title is not rights, so an administrator may still change their own role,
 * and which stores they see.
 */
export function rightsChangeProblem(
  actor: RightsHolder & { id: string },
  target: RightsHolder & { id: string },
  to: UserRights,
): string | null {
  const problem = personChangeProblem(actor, target);
  if (problem) return problem;
  if (actor.id === target.id && to !== target.rights) {
    return "You can't change your own user rights. Another administrator has to, so the organization can't lose its last administrator by accident.";
  }
  if (!canGrantRights(actor, to)) return "Only an Administrator can make someone an Administrator.";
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
  return LEADER_ROLES.includes(user.role) || isAdministrator(user);
}
