import "server-only";

import { after } from "next/server";
import type { EmailTrigger, Role } from "@prisma/client";

import { prisma } from "@/lib/db";
import { appUrl, mailStatus, openMailer, type Mailer, type OutgoingEmail } from "@/lib/email";
import {
  buildActionAssignedEmail,
  buildCloseNeedsBetterEmail,
  buildSubmissionEmail,
  parseRecipients,
  type CloseAreaVerdict,
  type FailedItem,
} from "@/lib/email-content";
import {
  mergeRecipients,
  recipientsFor,
  ruleMatchesWalk,
  type Person,
  type Place,
} from "@/lib/email-rules";
import { ACTION_PRIORITY_LABELS } from "@/lib/labels";
import { getBranding } from "./branding";
import { loadWalkSnapshot } from "./submission-snapshot";

/*
 * Event alerts: a walk is completed, an action is assigned, a close is rated
 * Needs better. Each finds the enabled rules for its trigger, works out who
 * they reach for the store involved, and sends one email to all of them.
 *
 * Everything here runs through `after`, once the response has gone: a store on
 * a weak connection should not wait on an SMTP handshake, and a mail server
 * having a bad day must not turn a finished audit into an error. Nothing
 * throws; what was sent, and what was not, is written to EmailDelivery.
 */

/** Runs once the response is sent, or straight away outside a request. */
function later(task: () => Promise<void>, label: string): void {
  const run = async () => {
    try {
      await task();
    } catch (error) {
      // A notification is never worth failing the thing it is about.
      console.error(`[notify] ${label} failed:`, error);
    }
  };
  try {
    after(run);
  } catch {
    void run();
  }
}

export interface Delivery {
  orgId: string;
  ruleId: string | null;
  kind: EmailTrigger | "TEST" | "CHECKLIST_RECIPIENTS";
  message: OutgoingEmail;
  /** A send that must happen once: skipped when one with this key already went. */
  dedupeKey?: string;
}

/**
 * Sends one email and records it. Returns whether it went. Pass a mailer to
 * reuse one signed-in connection across a batch.
 */
export async function deliver(delivery: Delivery, mailer?: Mailer): Promise<{ sent: boolean; reason?: string; skipped?: boolean }> {
  if (delivery.dedupeKey) {
    const previous = await prisma.emailDelivery.findUnique({
      where: { dedupeKey: delivery.dedupeKey },
      select: { sent: true },
    });
    if (previous?.sent) return { sent: true, skipped: true };
  }

  const own = mailer ? null : await openMailer(delivery.orgId);
  const result = await (mailer ?? own!).send(delivery.message);
  own?.close();

  try {
    const data = {
      orgId: delivery.orgId,
      ruleId: delivery.ruleId,
      kind: delivery.kind,
      subject: delivery.message.subject.slice(0, 500),
      recipients: delivery.message.to,
      sent: result.sent,
      error: result.sent ? null : (result.reason ?? "Not sent.").slice(0, 1000),
    };
    if (delivery.dedupeKey) {
      await prisma.emailDelivery.upsert({
        where: { dedupeKey: delivery.dedupeKey },
        create: { ...data, dedupeKey: delivery.dedupeKey },
        update: { ...data, createdAt: new Date() },
      });
    } else {
      await prisma.emailDelivery.create({ data });
    }
  } catch (error) {
    console.error("[notify] could not record a delivery:", error);
  }

  if (!result.sent) console.error(`[notify] "${delivery.message.subject}" not sent: ${result.reason}`);
  return { sent: result.sent, reason: result.reason };
}

/** Active people holding any of these roles, with the scopes that say what they cover. */
export async function peopleWithRoles(orgId: string, roles: Role[]): Promise<(Person & { id: string; name: string })[]> {
  if (!roles.length) return [];
  return prisma.user.findMany({
    where: { orgId, active: true, role: { in: roles } },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      scopes: { select: { level: true, locationId: true, districtId: true, regionId: true } },
    },
  });
}

async function placeOf(locationId: string): Promise<Place | null> {
  const location = await prisma.location.findUnique({
    where: { id: locationId },
    select: { id: true, districtId: true, district: { select: { regionId: true } } },
  });
  return location
    ? { id: location.id, districtId: location.districtId, regionId: location.district.regionId }
    : null;
}

async function enabledRules(orgId: string, triggers: EmailTrigger[]) {
  return prisma.emailRule.findMany({
    where: { orgId, enabled: true, trigger: { in: triggers } },
    select: { id: true, trigger: true, roles: true, emails: true, templateIds: true, toAssignee: true },
  });
}

/**
 * The organization's name and its logo as an absolute URL, for the top of
 * every email. The logo route is public — it is on the sign-in page — so a
 * mail client can fetch it; without a public address there is no logo.
 */
export async function emailBrand(): Promise<{ orgName: string; logoUrl: string | null; origin: string | null }> {
  const { orgName, logoUrl } = await getBranding();
  const origin = appUrl();
  const absolute = !logoUrl
    ? null
    : /^https?:\/\//i.test(logoUrl)
      ? logoUrl
      : origin
        ? `${origin}${logoUrl.startsWith("/") ? "" : "/"}${logoUrl}`
        : null;
  return { orgName, logoUrl: absolute, origin };
}

/** Mail that cannot go anywhere is not worth assembling. */
async function canSend(orgId: string): Promise<boolean> {
  return (await mailStatus(orgId)).driver !== "off";
}

// --- a walk is completed -----------------------------------------------------------

export interface SubmissionNotice {
  orgId: string;
  templateId: string;
  locationId: string;
  /** The checklist's own "Email this audit" list. */
  recipients: string[];
  checklistName: string;
  storeCode: string;
  storeName: string;
  /** UTC-midnight date for the store's own business day. */
  businessDate: Date;
  submittedBy: string;
  submissionId: string;
  score: number | null;
  passed: boolean;
  criticalFailure: boolean;
  itemsFailed: number;
  itemsTotal: number;
  failures: FailedItem[];
}

/**
 * The business date is already the store's own day, held at UTC midnight, so it
 * is formatted in UTC. Reading it in the server's zone would slide it a day.
 */
function readableDate(date: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
}

/**
 * Emails a completed walk to the checklist's own list and to everyone a
 * matching rule reaches, as one message. A walk run on demand is treated
 * exactly like a scheduled one.
 */
export function notifySubmission(notice: SubmissionNotice): void {
  later(async () => {
    if (!(await canSend(notice.orgId))) return;

    const rules = (
      await enabledRules(notice.orgId, ["CHECKLIST_COMPLETED", "CHECKLIST_FAILED", "CRITICAL_FAILURE"])
    ).filter((rule) =>
      ruleMatchesWalk(rule, {
        templateId: notice.templateId,
        passed: notice.passed,
        criticalFailure: notice.criticalFailure,
      }),
    );

    let fromRules: string[] = [];
    if (rules.length) {
      const place = await placeOf(notice.locationId);
      const people = await peopleWithRoles(notice.orgId, [...new Set(rules.flatMap((rule) => rule.roles))]);
      if (place) fromRules = mergeRecipients(...rules.map((rule) => recipientsFor(rule, people, place)));
    }

    const { emails: listed } = parseRecipients(notice.recipients.join(","));
    const to = mergeRecipients(listed, fromRules);
    if (!to.length) return;

    const [{ orgName, logoUrl, origin }, status] = await Promise.all([emailBrand(), mailStatus(notice.orgId)]);
    // The whole walk, as the old reports sent it. If it cannot be read back,
    // the email still goes, listing what failed.
    let snapshot: Awaited<ReturnType<typeof loadWalkSnapshot>> = null;
    try {
      snapshot = await loadWalkSnapshot(notice.orgId, notice.submissionId);
    } catch (error) {
      console.error("[notify] could not read the walk back for its email:", error);
    }

    const message = buildSubmissionEmail({
      orgName,
      logoUrl,
      checklistName: notice.checklistName,
      storeCode: notice.storeCode,
      storeName: notice.storeName,
      localDate: readableDate(notice.businessDate),
      submittedAt: snapshot?.submittedAt ?? null,
      submittedBy: notice.submittedBy,
      score: notice.score,
      passed: notice.passed,
      criticalFailure: notice.criticalFailure,
      itemsFailed: notice.itemsFailed,
      itemsTotal: notice.itemsTotal,
      failures: notice.failures,
      sections: snapshot?.sections,
      notes: snapshot?.notes ?? null,
      photosLeftOut: snapshot?.photosLeftOut ?? 0,
      url: origin ? `${origin}/submissions/${notice.submissionId}` : null,
    });

    // Recorded against the most pressing rule it answered, if any.
    const severity: EmailTrigger[] = ["CRITICAL_FAILURE", "CHECKLIST_FAILED", "CHECKLIST_COMPLETED"];
    const lead = severity.map((trigger) => rules.find((rule) => rule.trigger === trigger)).find(Boolean);
    await deliver({
      orgId: notice.orgId,
      ruleId: lead?.id ?? null,
      kind: lead?.trigger ?? "CHECKLIST_RECIPIENTS",
      message: {
        to,
        ...message,
        // "Thomas Yego via PG1 Checklists", and a reply reaches Thomas — as
        // the old platform's emails did.
        fromName: `${notice.submittedBy} via ${status.fromName?.trim() || `${orgName} Checklists`}`,
        replyTo: snapshot?.submitter.active ? snapshot.submitter.email : undefined,
        attachments: snapshot?.attachments,
      },
    });
  }, "submission email");
}

// --- an action is assigned -----------------------------------------------------------

function formatDue(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(date);
}

/**
 * Emails a newly assigned corrective action. Called after the assignee is
 * saved; somebody assigning an action to themselves is not emailed about it.
 */
export function notifyActionAssigned(input: { orgId: string; actionId: string; assignedById: string; assignedBy: string }): void {
  later(async () => {
    if (!(await canSend(input.orgId))) return;
    const rules = await enabledRules(input.orgId, ["ACTION_ASSIGNED"]);
    if (!rules.length) return;

    const action = await prisma.correctiveAction.findFirst({
      where: { id: input.actionId, orgId: input.orgId },
      select: {
        id: true,
        title: true,
        description: true,
        priority: true,
        dueAt: true,
        locationId: true,
        location: { select: { code: true, name: true, timezone: true } },
        assignee: { select: { id: true, orgId: true, name: true, email: true, active: true } },
      },
    });
    // Somebody outside the organization never hears about its stores.
    if (!action?.assignee || action.assignee.orgId !== input.orgId) return;

    const place = await placeOf(action.locationId);
    if (!place) return;
    const people = await peopleWithRoles(input.orgId, [...new Set(rules.flatMap((rule) => rule.roles))]);
    const assignee = action.assignee;
    const toAssignee = assignee.active && assignee.id !== input.assignedById ? [assignee.email] : [];

    const to = mergeRecipients(
      ...rules.map((rule) => mergeRecipients(rule.toAssignee ? toAssignee : [], recipientsFor(rule, people, place))),
    );
    if (!to.length) return;

    const { orgName, logoUrl, origin } = await emailBrand();
    const message = buildActionAssignedEmail({
      orgName,
      logoUrl,
      title: action.title,
      description: action.description,
      storeCode: action.location.code,
      storeName: action.location.name,
      priority: ACTION_PRIORITY_LABELS[action.priority],
      critical: action.priority === "CRITICAL",
      due: action.dueAt ? formatDue(action.dueAt, action.location.timezone) : null,
      assigneeName: assignee.name,
      assignedBy: input.assignedBy,
      url: origin ? `${origin}/actions/${action.id}` : null,
    });
    await deliver({ orgId: input.orgId, ruleId: rules[0].id, kind: "ACTION_ASSIGNED", message: { to, ...message } });
  }, "action email");
}

// --- a close is rated Needs better ---------------------------------------------------

export function notifyCloseNeedsBetter(input: {
  orgId: string;
  locationId: string;
  storeCode: string;
  storeName: string;
  closeDate: Date;
  ratedBy: string;
  areas: CloseAreaVerdict[];
}): void {
  if (!input.areas.length) return;
  later(async () => {
    if (!(await canSend(input.orgId))) return;
    const rules = await enabledRules(input.orgId, ["CLOSE_NEEDS_BETTER"]);
    if (!rules.length) return;

    const place = await placeOf(input.locationId);
    if (!place) return;
    const people = await peopleWithRoles(input.orgId, [...new Set(rules.flatMap((rule) => rule.roles))]);
    const to = mergeRecipients(...rules.map((rule) => recipientsFor(rule, people, place)));
    if (!to.length) return;

    const { orgName, logoUrl, origin } = await emailBrand();
    const message = buildCloseNeedsBetterEmail({
      orgName,
      logoUrl,
      storeCode: input.storeCode,
      storeName: input.storeName,
      closeDate: readableDate(input.closeDate),
      ratedBy: input.ratedBy,
      areas: input.areas,
      url: origin ? `${origin}/locations/${input.locationId}` : null,
    });
    await deliver({ orgId: input.orgId, ruleId: rules[0].id, kind: "CLOSE_NEEDS_BETTER", message: { to, ...message } });
  }, "close rating email");
}
