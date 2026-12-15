"use server";

import { revalidatePath } from "next/cache";
import { Role } from "@prisma/client";

import { prisma } from "@/lib/db";
import { requireUser, type SessionUser } from "@/lib/auth";
import { canManageEmailAccount, canManageEmailRules } from "@/lib/permissions";
import { logActivity } from "@/lib/activity";
import {
  formatFrom,
  gmailSmtp,
  mailStatus,
  sealAppPassword,
  verifySmtp,
} from "@/lib/email";
import { buildTestEmail, parseRecipients } from "@/lib/email-content";
import { appPasswordProblem, senderAddressProblem } from "@/lib/email-setup";
import { TRIGGERS, isTrigger } from "@/lib/email-rules";
import { deliver, emailBrand } from "./notifications";
import { sendSampleReport } from "./email-reports";

export interface EmailFormState {
  error?: string;
  ok?: boolean;
  message?: string;
}

const PAGE = "/admin/email";

/** The sending account: full Administrators only. */
async function accountAdmin(): Promise<SessionUser | null> {
  const user = await requireUser();
  return canManageEmailAccount(user) ? user : null;
}

/** Who is emailed what: either kind of administrator. */
async function rulesAdmin(): Promise<SessionUser | null> {
  const user = await requireUser();
  return canManageEmailRules(user) ? user : null;
}

const DENIED: EmailFormState = { error: "Administrator access is required." };
const ACCOUNT_DENIED: EmailFormState = {
  error: "Only an Administrator can change the account the app sends email from.",
};

async function sendTest(user: SessionUser, to: string): Promise<{ sent: boolean; reason?: string }> {
  const [{ orgName, logoUrl, origin }, status] = await Promise.all([emailBrand(), mailStatus(user.orgId)]);
  const message = buildTestEmail({
    orgName,
    logoUrl,
    sentBy: user.name,
    from: status.address ? formatFrom(status.address, status.fromName) : "this app",
    url: origin,
  });
  return deliver({ orgId: user.orgId, ruleId: null, kind: "TEST", message: { to: [to], ...message } });
}

// --- the account ---------------------------------------------------------------

/**
 * Connects a Google account: signs in to Gmail with it first, so a wrong App
 * Password is caught here rather than at the first audit, then stores the
 * password encrypted and sends the administrator a test.
 */
export async function connectEmail(_prev: EmailFormState, formData: FormData): Promise<EmailFormState> {
  const user = await accountAdmin();
  if (!user) return ACCOUNT_DENIED;

  const status = await mailStatus(user.orgId);
  if (status.source === "deployment") {
    return {
      error:
        "Email is already set in the deployment's settings (GMAIL_USER or SMTP_HOST), which take precedence. Remove those to connect an account here.",
    };
  }

  const address = String(formData.get("address") ?? "").trim().toLowerCase();
  const password = String(formData.get("appPassword") ?? "");
  const fromName = String(formData.get("fromName") ?? "").trim().slice(0, 80) || null;

  const problem = senderAddressProblem(address) ?? appPasswordProblem(password);
  if (problem) return { error: problem };

  const sealed = sealAppPassword(password);
  if (!sealed) return { error: "AUTH_SECRET is not set on the server, so a password cannot be stored safely." };

  const refused = await verifySmtp(gmailSmtp(address, password));
  if (refused) return { error: refused };

  await prisma.emailAccount.upsert({
    where: { orgId: user.orgId },
    create: { orgId: user.orgId, address, secret: sealed, fromName },
    update: { address, secret: sealed, fromName },
  });

  await logActivity({
    orgId: user.orgId,
    userId: user.id,
    action: "email.connected",
    summary: `${user.name} connected ${address} to send the app's email`,
    metadata: { address },
  });

  const test = await sendTest(user, user.email);
  revalidatePath(PAGE);
  return {
    ok: true,
    message: test.sent
      ? `Connected. Google accepted the sign-in, and a test email is on its way to ${user.email}.`
      : `Connected, but the test email to ${user.email} did not go: ${test.reason}`,
  };
}

/** Changes only the name recipients see, without asking for the password again. */
export async function renameSender(_prev: EmailFormState, formData: FormData): Promise<EmailFormState> {
  const user = await accountAdmin();
  if (!user) return ACCOUNT_DENIED;
  const fromName = String(formData.get("fromName") ?? "").trim().slice(0, 80) || null;
  const { count } = await prisma.emailAccount.updateMany({ where: { orgId: user.orgId }, data: { fromName } });
  if (!count) return { error: "Connect an account first." };
  await logActivity({
    orgId: user.orgId,
    userId: user.id,
    action: "email.sender_renamed",
    summary: `${user.name} set the email sender name to ${fromName ? `"${fromName}"` : "the bare address"}`,
  });
  revalidatePath(PAGE);
  return { ok: true, message: "Sender name saved." };
}

export async function disconnectEmail(): Promise<void> {
  const user = await accountAdmin();
  if (!user) return;
  const account = await prisma.emailAccount.findUnique({ where: { orgId: user.orgId }, select: { address: true } });
  if (!account) return;
  await prisma.emailAccount.delete({ where: { orgId: user.orgId } });
  await logActivity({
    orgId: user.orgId,
    userId: user.id,
    action: "email.disconnected",
    summary: `${user.name} disconnected ${account.address}; the app stopped sending email`,
  });
  revalidatePath(PAGE);
}

export async function sendTestEmail(_prev: EmailFormState, formData: FormData): Promise<EmailFormState> {
  const user = await accountAdmin();
  if (!user) return ACCOUNT_DENIED;

  const raw = String(formData.get("to") ?? "").trim() || user.email;
  const { emails, invalid } = parseRecipients(raw);
  if (invalid.length || emails.length !== 1) return { error: "Enter one email address to send the test to." };

  const status = await mailStatus(user.orgId);
  if (status.driver === "off") return { error: "Connect an account first; nothing can be sent yet." };

  const result = await sendTest(user, emails[0]);
  await logActivity({
    orgId: user.orgId,
    userId: user.id,
    action: "email.test_sent",
    summary: result.sent
      ? `${user.name} sent a test email to ${emails[0]}`
      : `${user.name}'s test email to ${emails[0]} failed`,
    metadata: { to: emails[0], sent: result.sent, reason: result.reason ?? null },
  });
  revalidatePath(PAGE);
  if (!result.sent) return { error: result.reason ?? "The test email did not go." };
  return {
    ok: true,
    message:
      status.driver === "console"
        ? "Printed to the server console — this copy of the app has no account connected, so nothing left the building."
        : `Sent to ${emails[0]}. If it is not there in a minute, check spam.`,
  };
}

// --- rules ------------------------------------------------------------------------------

const ROLES = new Set<string>(Object.values(Role));

/** Creates a rule, or updates it when the form carries an id. */
export async function saveEmailRule(_prev: EmailFormState, formData: FormData): Promise<EmailFormState> {
  const user = await rulesAdmin();
  if (!user) return DENIED;

  const id = String(formData.get("id") ?? "") || null;
  const trigger = formData.get("trigger");
  if (!isTrigger(trigger)) return { error: "Choose what should send the email." };
  const kind = TRIGGERS[trigger].kind;

  const roles = formData.getAll("roles").map(String).filter((role): role is Role => ROLES.has(role));
  const { emails, invalid } = parseRecipients(String(formData.get("emails") ?? ""));
  if (invalid.length) {
    return { error: `${invalid.map((value) => `"${value}"`).join(", ")} ${invalid.length === 1 ? "is not an email address" : "are not email addresses"}.` };
  }
  const toAssignee = kind === "action" && formData.get("toAssignee") === "on";

  let templateIds: string[] = [];
  if (kind === "checklist") {
    const asked = formData.getAll("templateIds").map(String).filter(Boolean);
    if (asked.length) {
      const found = await prisma.checklistTemplate.findMany({
        where: { orgId: user.orgId, id: { in: asked } },
        select: { id: true },
      });
      templateIds = found.map((template) => template.id);
    }
  }

  if (!roles.length && !emails.length && !toAssignee) {
    return { error: "Choose at least one role or add an address, or this rule would email nobody." };
  }

  const data = { trigger, roles, emails, templateIds, toAssignee };
  const label = TRIGGERS[trigger].label;

  if (id) {
    const { count } = await prisma.emailRule.updateMany({ where: { id, orgId: user.orgId }, data });
    if (!count) return { error: "That rule no longer exists." };
    await logActivity({
      orgId: user.orgId,
      userId: user.id,
      action: "email_rule.updated",
      entityType: "EmailRule",
      entityId: id,
      summary: `${user.name} changed who is emailed when "${label}"`,
      metadata: { trigger, roles, emails, templateIds, toAssignee },
    });
  } else {
    const created = await prisma.emailRule.create({ data: { orgId: user.orgId, ...data }, select: { id: true } });
    await logActivity({
      orgId: user.orgId,
      userId: user.id,
      action: "email_rule.created",
      entityType: "EmailRule",
      entityId: created.id,
      summary: `${user.name} added an email rule: "${label}"`,
      metadata: { trigger, roles, emails, templateIds, toAssignee },
    });
  }

  revalidatePath(PAGE);
  return { ok: true, message: id ? "Rule saved." : "Rule added. It applies from now on." };
}

export async function setEmailRuleEnabled(formData: FormData): Promise<void> {
  const user = await rulesAdmin();
  if (!user) return;
  const id = String(formData.get("id") ?? "");
  const enabled = formData.get("enabled") === "true";
  const rule = await prisma.emailRule.findFirst({ where: { id, orgId: user.orgId }, select: { trigger: true } });
  if (!rule) return;
  await prisma.emailRule.update({ where: { id }, data: { enabled } });
  await logActivity({
    orgId: user.orgId,
    userId: user.id,
    action: enabled ? "email_rule.enabled" : "email_rule.paused",
    entityType: "EmailRule",
    entityId: id,
    summary: `${user.name} ${enabled ? "turned on" : "paused"} the email rule "${TRIGGERS[rule.trigger].label}"`,
  });
  revalidatePath(PAGE);
}

/**
 * A rule is configuration, not a record, so it can go — what it sent stays in
 * the delivery log with the rule's id cleared.
 */
export async function deleteEmailRule(formData: FormData): Promise<void> {
  const user = await rulesAdmin();
  if (!user) return;
  const id = String(formData.get("id") ?? "");
  const rule = await prisma.emailRule.findFirst({ where: { id, orgId: user.orgId }, select: { trigger: true } });
  if (!rule) return;
  await prisma.emailRule.delete({ where: { id } });
  await logActivity({
    orgId: user.orgId,
    userId: user.id,
    action: "email_rule.deleted",
    entityType: "EmailRule",
    entityId: id,
    summary: `${user.name} removed the email rule "${TRIGGERS[rule.trigger].label}"`,
  });
  revalidatePath(PAGE);
}

/** Today's report for the whole company, to the administrator only. */
export async function sendMeSampleReport(_prev: EmailFormState, formData: FormData): Promise<EmailFormState> {
  const user = await rulesAdmin();
  if (!user) return DENIED;
  const status = await mailStatus(user.orgId);
  if (status.driver === "off") return { error: "Connect an account first; nothing can be sent yet." };

  const ruleId = String(formData.get("ruleId") ?? "") || null;
  const result = await sendSampleReport(user.orgId, ruleId, user.email);
  revalidatePath(PAGE);
  if (!result.sent) return { error: result.reason ?? "The sample did not go." };
  return {
    ok: true,
    message:
      status.driver === "console"
        ? "Printed to the server console — no account is connected on this copy of the app."
        : `Sent to ${user.email}: yesterday's report for every store.`,
  };
}
