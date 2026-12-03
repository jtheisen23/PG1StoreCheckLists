import type { EmailTrigger, Role, ScopeLevel } from "@prisma/client";

/**
 * Email rules: when something happens, who hears about it.
 *
 * Pure and client-safe (types only from Prisma), so the rule editor and the
 * server read the same catalog and the recipient logic is tested rather than
 * trusted. Delivery lives in `server/email-dispatch.ts`.
 *
 * Recipients come two ways. A role means "whoever holds that role and covers
 * the store involved", worked out from their scopes exactly as access is — so
 * the roster import, which decides who holds which stores, also decides who
 * is told about them, and moving a store between directors moves its email.
 * A fixed address is told about every store.
 */

export type TriggerKind = "checklist" | "action" | "close" | "report";

export interface TriggerInfo {
  label: string;
  description: string;
  kind: TriggerKind;
  /** What a new rule starts with, so the common case is one click. */
  defaultRoles: Role[];
}

export const TRIGGERS: Record<EmailTrigger, TriggerInfo> = {
  DAILY_REPORT: {
    label: "Daily execution report",
    description:
      "Each morning: yesterday's completion for every store, worst first, what each one missed, open corrective actions and what kept failing. Each person gets only the stores they cover; a fixed address gets the whole company.",
    kind: "report",
    defaultRoles: ["PRESIDENT", "VICE_PRESIDENT", "DIRECTOR_OF_OPS"],
  },
  CRITICAL_FAILURE: {
    label: "A critical item fails",
    description:
      "A walk where an item marked critical failed, such as a food-safety temperature. The subject line starts with CRITICAL.",
    kind: "checklist",
    defaultRoles: ["GM", "OPERATOR", "DIRECTOR_OF_OPS", "VICE_PRESIDENT"],
  },
  CHECKLIST_FAILED: {
    label: "A checklist fails",
    description:
      "A walk that scored below its pass mark, or had a critical item fail, with the score and everything that failed.",
    kind: "checklist",
    defaultRoles: ["GM", "OPERATOR", "DIRECTOR_OF_OPS"],
  },
  CHECKLIST_COMPLETED: {
    label: "A checklist is completed",
    description:
      "Every completed walk, pass or fail, with its score and anything that failed.",
    kind: "checklist",
    defaultRoles: [],
  },
  ACTION_ASSIGNED: {
    label: "A corrective action is assigned",
    description:
      "When someone is given an action to close out: what it is, where, its priority and when it is due.",
    kind: "action",
    defaultRoles: [],
  },
  CLOSE_NEEDS_BETTER: {
    label: "A close is rated Needs better",
    description:
      "When an opener rates an area of last night's close Needs better, with their note and who closed it.",
    kind: "close",
    defaultRoles: ["GM", "OPERATOR", "DIRECTOR_OF_OPS"],
  },
};

/** The order the editor offers them: the report first, then by urgency. */
export const TRIGGER_ORDER = Object.keys(TRIGGERS) as EmailTrigger[];

export function isTrigger(value: unknown): value is EmailTrigger {
  return typeof value === "string" && value in TRIGGERS;
}

// --- who covers a store --------------------------------------------------------

export interface ScopeRow {
  level: ScopeLevel;
  locationId: string | null;
  districtId: string | null;
  regionId: string | null;
}

export interface Place {
  id: string;
  districtId: string;
  regionId: string;
}

export interface Person {
  email: string;
  role: Role;
  scopes: ScopeRow[];
}

/** The same reach `getAccessibleLocationIds` gives, for one store. */
export function scopeCovers(scope: ScopeRow, place: Place): boolean {
  switch (scope.level) {
    case "ORG":
      return true;
    case "REGION":
      return scope.regionId === place.regionId;
    case "DISTRICT":
      return scope.districtId === place.districtId;
    case "LOCATION":
      return scope.locationId === place.id;
  }
}

/**
 * Whether a person covers a store: by their scopes alone, as in access.
 * Administrator rights are not a scope — a Vice President who also edits the
 * checklists hears about their own stores, not every store in the company.
 */
export function coversPlace(person: Person, place: Place): boolean {
  return person.scopes.some((scope) => scopeCovers(scope, place));
}

/** The stores a person would see on the dashboard: what their report covers. */
export function placesCoveredBy<P extends Place>(person: Person, places: P[]): P[] {
  return places.filter((place) => coversPlace(person, place));
}

export interface RuleRecipients {
  roles: Role[];
  emails: string[];
}

/**
 * Everyone a rule reaches for one store: the people holding its roles who
 * cover that store, plus its fixed addresses. Lower-cased and de-duplicated,
 * so somebody named twice gets one copy.
 */
export function recipientsFor(rule: RuleRecipients, people: Person[], place: Place): string[] {
  const fromRoles = people
    .filter((person) => rule.roles.includes(person.role) && coversPlace(person, place))
    .map((person) => person.email);
  return mergeRecipients(fromRoles, rule.emails);
}

export function mergeRecipients(...lists: (readonly string[])[]): string[] {
  const seen = new Set<string>();
  for (const list of lists) {
    for (const raw of list) {
      const email = raw.trim().toLowerCase();
      if (email) seen.add(email);
    }
  }
  return [...seen];
}

// --- which rules a checklist walk sets off ----------------------------------------

export interface WalkFacts {
  templateId: string;
  passed: boolean | null;
  criticalFailure: boolean;
}

export interface ChecklistRule {
  trigger: EmailTrigger;
  templateIds: string[];
}

/**
 * Whether a completed walk sets off a rule. A critical failure is also a
 * failure, so a "checklist fails" rule hears about it too; the email is one
 * email either way, because a walk's recipients are merged before sending.
 */
export function ruleMatchesWalk(rule: ChecklistRule, walk: WalkFacts): boolean {
  if (rule.templateIds.length && !rule.templateIds.includes(walk.templateId)) return false;
  switch (rule.trigger) {
    case "CHECKLIST_COMPLETED":
      return true;
    case "CHECKLIST_FAILED":
      return walk.criticalFailure || walk.passed === false;
    case "CRITICAL_FAILURE":
      return walk.criticalFailure;
    default:
      return false;
  }
}

// --- describing a rule ----------------------------------------------------------------

/**
 * "General Manager or Director of Operations covering the store, and
 * ops@pg1.com" — the one line the rule list shows under each rule.
 */
export function describeRecipients(
  rule: RuleRecipients & { trigger: EmailTrigger; toAssignee: boolean },
  roleLabels: Record<Role, string>,
): string {
  const parts: string[] = [];
  if (rule.trigger === "ACTION_ASSIGNED" && rule.toAssignee) parts.push("the person it is assigned to");
  if (rule.roles.length) {
    const names = rule.roles.map((role) => roleLabels[role]);
    const who = names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names.at(-1)}` : names[0];
    parts.push(
      TRIGGERS[rule.trigger].kind === "report"
        ? `each ${who}, for their own stores`
        : `the store's ${who}`,
    );
  }
  if (rule.emails.length) parts.push(rule.emails.join(", "));
  if (!parts.length) return "Nobody yet";
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];
}

/**
 * When the morning report goes out: the hour, in UTC, of the schedule in
 * vercel.json. Keep the two in step — this is only what the page says.
 */
export const REPORT_SEND_UTC_HOUR = 11;
