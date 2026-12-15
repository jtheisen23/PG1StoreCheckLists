import type { Role, UserRights } from "@prisma/client";

/**
 * Client-safe role names, in seniority order — the order the dropdown when
 * adding somebody offers them. `permissions.ts` is server-only, so it
 * re-exports these.
 */
export const ROLE_LABELS: Record<Role, string> = {
  PRESIDENT: "President",
  VICE_PRESIDENT: "Vice President",
  DIRECTOR_OF_OPS: "Director of Operations",
  REGIONAL: "Regional Director",
  DISTRICT: "District Manager",
  OPERATOR: "Operator",
  GM: "General Manager",
  MANAGER: "Shift Manager",
  STAFF: "Team Member",
};

/** What the User rights dropdown calls each level. */
export const RIGHTS_LABELS: Record<UserRights, string> = {
  EMPLOYEE: "Employee",
  CONFIG_ADMIN: "Config Admin",
  ADMIN: "Administrator",
};

/** One line under the dropdown: what the choice gives. */
export const RIGHTS_DESCRIPTIONS: Record<UserRights, string> = {
  EMPLOYEE: "No Admin section. What they do in their stores follows their role.",
  CONFIG_ADMIN:
    "Can change checklists, schedules, stores, people and email alerts for the whole company — everything in Admin except the sending account and branding.",
  ADMIN: "Can change everything for the whole company, the sending account and branding included.",
};

/** "Vice President", or "Vice President · Config Admin" for an administrator. */
export function roleAndRightsLabel(person: { role: Role; rights: UserRights }): string {
  return person.rights === "EMPLOYEE"
    ? ROLE_LABELS[person.role]
    : `${ROLE_LABELS[person.role]} · ${RIGHTS_LABELS[person.rights]}`;
}
