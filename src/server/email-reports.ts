import "server-only";

import { ActionStatus, type Role } from "@prisma/client";

import { prisma } from "@/lib/db";
import { appUrl, mailStatus, openMailer } from "@/lib/email";
import { buildDailyReportEmail, type DailyReportInput } from "@/lib/email-content";
import { mergeRecipients, placesCoveredBy, type Place } from "@/lib/email-rules";
import { businessDateKey, shiftDateKey } from "@/lib/time";
import { getBranding } from "./branding";
import { getExecutionData } from "./execution";
import { deliver, peopleWithRoles } from "./notifications";

/*
 * The morning report: yesterday's execution for the stores a person covers.
 *
 * The numbers are the leadership dashboard's own (`getExecutionData`), asked
 * for "yesterday", so the email and the dashboard can never disagree. Each
 * person a rule reaches by role gets their own stores — the same set they
 * would see signed in — and a fixed address gets the whole company.
 *
 * One email per person per day, whatever rules name them: the delivery is keyed
 * on the organization, the day and the address, so a scheduler that fires
 * twice, or a run retried after a timeout, sends nothing twice.
 */

function readableDay(key: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${key}T00:00:00Z`));
}

/** The report for these stores, as of `now`. Null when there are no stores. */
export async function buildReport(
  orgId: string,
  locationIds: string[],
  scope: string,
  now: Date = new Date(),
): Promise<DailyReportInput | null> {
  if (!locationIds.length) return null;

  const [data, overdue, branding] = await Promise.all([
    getExecutionData(orgId, locationIds, "yesterday", now),
    prisma.correctiveAction.count({
      where: {
        orgId,
        locationId: { in: locationIds },
        status: { in: [ActionStatus.OPEN, ActionStatus.IN_PROGRESS] },
        dueAt: { lt: now },
      },
    }),
    getBranding(),
  ]);
  const origin = appUrl();

  return {
    orgName: branding.orgName,
    day: readableDay(data.range.from),
    scope,
    rate: data.rate,
    previousRate: data.previousRate,
    stores: data.stores.map((store) => ({
      code: store.code,
      name: store.name,
      manager: store.gm,
      due: store.due,
      done: store.done,
      rate: store.rate,
    })),
    actions: { open: data.actions.open, overdue, olderThan14: data.actions.olderThan14 },
    failing: data.failing.slice(0, 5).map((item) => ({
      label: item.label,
      checklist: item.templateName,
      failures: item.failures,
    })),
    url: origin ? `${origin}/dashboard` : null,
  };
}

function scopeLabel(count: number, whole: boolean): string {
  if (whole) return `All ${count} ${count === 1 ? "store" : "stores"}`;
  return `Your ${count} ${count === 1 ? "store" : "stores"}`;
}

async function placesIn(orgId: string): Promise<Place[]> {
  const locations = await prisma.location.findMany({
    where: { orgId, active: true },
    select: { id: true, districtId: true, district: { select: { regionId: true } } },
  });
  return locations.map((l) => ({ id: l.id, districtId: l.districtId, regionId: l.district.regionId }));
}

interface Recipient {
  email: string;
  ruleId: string;
  locationIds: string[];
  whole: boolean;
}

/** Who gets a report today, and for which stores. */
async function recipientsFor(orgId: string, places: Place[]): Promise<Recipient[]> {
  const rules = await prisma.emailRule.findMany({
    where: { orgId, enabled: true, trigger: "DAILY_REPORT" },
    select: { id: true, roles: true, emails: true },
    orderBy: { createdAt: "asc" },
  });
  const allIds = places.map((place) => place.id);
  const byEmail = new Map<string, Recipient>();

  const add = (email: string, ruleId: string, ids: string[], whole: boolean) => {
    const key = email.trim().toLowerCase();
    if (!key || !ids.length) return;
    const current = byEmail.get(key);
    if (!current) {
      byEmail.set(key, { email: key, ruleId, locationIds: ids, whole });
      return;
    }
    // Named twice — say as a VP and as a fixed address — they get the wider view.
    const merged = [...new Set([...current.locationIds, ...ids])];
    byEmail.set(key, { ...current, locationIds: merged, whole: current.whole || whole || merged.length === allIds.length });
  };

  const people = await peopleWithRoles(orgId, [...new Set(rules.flatMap((rule) => rule.roles))] as Role[]);
  for (const rule of rules) {
    for (const person of people.filter((p) => rule.roles.includes(p.role))) {
      const ids = placesCoveredBy(person, places).map((place) => place.id);
      add(person.email, rule.id, ids, ids.length === allIds.length);
    }
    for (const email of mergeRecipients(rule.emails)) add(email, rule.id, allIds, true);
  }
  return [...byEmail.values()];
}

export interface ReportRun {
  orgs: number;
  sent: number;
  alreadySent: number;
  failed: number;
  skipped: string[];
}

/** Sends every organization's daily reports. Safe to run more than once a day. */
export async function runDailyReports(now: Date = new Date()): Promise<ReportRun> {
  const run: ReportRun = { orgs: 0, sent: 0, alreadySent: 0, failed: 0, skipped: [] };

  const orgIds = await prisma.emailRule.findMany({
    where: { enabled: true, trigger: "DAILY_REPORT" },
    distinct: ["orgId"],
    select: { orgId: true },
  });

  for (const { orgId } of orgIds) {
    run.orgs += 1;
    const status = await mailStatus(orgId);
    if (status.driver === "off") {
      run.skipped.push(`${orgId}: email is not connected`);
      continue;
    }

    const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { timezone: true } });
    const day = shiftDateKey(businessDateKey(org?.timezone ?? "America/Chicago", now), -1);
    const places = await placesIn(orgId);
    const recipients = await recipientsFor(orgId, places);

    // People covering exactly the same stores share one set of numbers.
    const reports = new Map<string, Promise<DailyReportInput | null>>();
    const mailer = await openMailer(orgId);
    try {
      for (const recipient of recipients) {
        const key = [...recipient.locationIds].sort().join(",");
        if (!reports.has(key)) {
          reports.set(key, buildReport(orgId, recipient.locationIds, scopeLabel(recipient.locationIds.length, recipient.whole), now));
        }
        const report = await reports.get(key)!;
        if (!report) continue;

        const message = buildDailyReportEmail(report);
        const result = await deliver(
          {
            orgId,
            ruleId: recipient.ruleId,
            kind: "DAILY_REPORT",
            message: { to: [recipient.email], ...message },
            dedupeKey: `daily-report:${orgId}:${day}:${recipient.email}`,
          },
          mailer,
        );
        if (result.skipped) run.alreadySent += 1;
        else if (result.sent) run.sent += 1;
        else run.failed += 1;
      }
    } finally {
      mailer.close();
    }
  }
  return run;
}

/**
 * Today's report for the whole company, sent only to the person asking — so an
 * administrator can see what the morning email looks like before anyone else
 * gets one.
 */
export async function sendSampleReport(
  orgId: string,
  ruleId: string | null,
  to: string,
): Promise<{ sent: boolean; reason?: string }> {
  const places = await placesIn(orgId);
  const report = await buildReport(orgId, places.map((p) => p.id), scopeLabel(places.length, true));
  if (!report) return { sent: false, reason: "There are no open stores to report on yet." };
  const message = buildDailyReportEmail(report);
  return deliver({
    orgId,
    ruleId,
    kind: "DAILY_REPORT",
    message: { to: [to], ...message, subject: `[Sample] ${message.subject}` },
  });
}
