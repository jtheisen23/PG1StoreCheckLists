import type { Metadata } from "next";

import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { canManageEmailAccount } from "@/lib/permissions";
import { appUrl, formatFrom, mailStatus } from "@/lib/email";
import { REPORT_SEND_UTC_HOUR, TRIGGERS, TRIGGER_ORDER, describeRecipients } from "@/lib/email-rules";
import { ROLE_LABELS } from "@/lib/role-labels";
import { relativeTime } from "@/lib/time";
import { AdminOnlyBadge, Badge, Card, CardHeader, EmptyState, PageHeader } from "@/components/ui";
import { ConfirmButton } from "@/components/confirm-button";
import { deleteEmailRule, disconnectEmail, setEmailRuleEnabled } from "@/server/email-service";
import {
  ConnectForm,
  EditRule,
  RuleEditor,
  SampleReportForm,
  SenderNameForm,
  TestEmailForm,
} from "./email-forms";

export const metadata: Metadata = { title: "Email" };
export const dynamic = "force-dynamic";

const KIND_LABELS: Record<string, string> = {
  TEST: "Test",
  CHECKLIST_RECIPIENTS: "Checklist's own list",
  ...Object.fromEntries(Object.entries(TRIGGERS).map(([key, info]) => [key, info.label])),
};

/** "5 AM CST" — when the morning report lands, on the organization's clock. */
function reportTime(timeZone: string): string {
  const at = new Date();
  at.setUTCHours(REPORT_SEND_UTC_HOUR, 0, 0, 0);
  return new Intl.DateTimeFormat("en-US", { hour: "numeric", timeZone, timeZoneName: "short" }).format(at);
}

export default async function EmailPage() {
  const user = await requireUser();
  // Either kind of administrator sets the rules (the layout has already
  // checked that); only a full Administrator touches the account they go out from.
  const accountEditable = canManageEmailAccount(user);

  const [status, account, rules, templates, deliveries, org, administrators] = await Promise.all([
    mailStatus(user.orgId),
    prisma.emailAccount.findUnique({ where: { orgId: user.orgId }, select: { address: true, fromName: true, updatedAt: true } }),
    prisma.emailRule.findMany({ where: { orgId: user.orgId }, orderBy: { createdAt: "asc" } }),
    prisma.checklistTemplate.findMany({
      where: { orgId: user.orgId, status: { not: "ARCHIVED" } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.emailDelivery.findMany({
      where: { orgId: user.orgId },
      orderBy: { createdAt: "desc" },
      take: 25,
      select: { id: true, kind: true, subject: true, recipients: true, sent: true, error: true, createdAt: true },
    }),
    prisma.organization.findUnique({ where: { id: user.orgId }, select: { timezone: true } }),
    accountEditable
      ? []
      : prisma.user.findMany({
          where: { orgId: user.orgId, rights: "ADMIN", active: true },
          select: { name: true },
          orderBy: { name: "asc" },
        }),
  ]);

  const connected = status.driver === "smtp";
  const templateName = new Map(templates.map((t) => [t.id, t.name]));
  const sorted = [...rules].sort(
    (a, b) => TRIGGER_ORDER.indexOf(a.trigger) - TRIGGER_ORDER.indexOf(b.trigger) || a.createdAt.getTime() - b.createdAt.getTime(),
  );
  const cronReady = Boolean(process.env.CRON_SECRET?.trim()) || process.env.NODE_ENV !== "production";
  const linksReady = Boolean(appUrl());
  const timezone = org?.timezone ?? "America/Chicago";

  return (
    <>
      <PageHeader
        title="Email"
        description="Connect the Google account the app sends from, then choose what it emails and to whom. Alerts go out the moment something happens; the daily report goes out each morning."
      />

      <div className="grid gap-4 lg:grid-cols-[24rem_1fr]">
        {/* --- the account ------------------------------------------------ */}
        {/* min-w-0: a truncated subject below must not widen the column on a phone. */}
        <div className="flex min-w-0 flex-col gap-4">
          <Card as="section" className="h-fit">
            <CardHeader
              title="Sending account"
              action={
                connected ? (
                  <Badge tone="pass">✓ Connected</Badge>
                ) : status.driver === "console" ? (
                  <Badge tone="info">◆ Console only</Badge>
                ) : (
                  <Badge tone="warn">○ Not connected</Badge>
                )
              }
            />
            <div className="flex flex-col gap-4 px-5 py-4">
              {!accountEditable ? (
                <AccountLocked
                  sendingAs={status.address ? formatFrom(status.address, status.fromName) : null}
                  unreadable={status.unreadable}
                  administrators={administrators.map((a) => a.name)}
                />
              ) : status.source === "deployment" ? (
                <>
                  <p className="text-[13px]">
                    Sending as <strong>{status.address}</strong>. This account is set in the deployment&apos;s
                    settings (GMAIL_USER / SMTP_HOST), which take precedence over connecting one here.
                  </p>
                  <TestEmailForm defaultTo={user.email} />
                </>
              ) : account && !status.unreadable ? (
                <>
                  <div className="text-[13px]">
                    <p>
                      Sending as <strong>{formatFrom(account.address, account.fromName)}</strong>
                    </p>
                    <p className="text-faint mt-0.5 text-[12px]">Connected {relativeTime(account.updatedAt)}</p>
                  </div>
                  <TestEmailForm defaultTo={user.email} />
                  <SenderNameForm fromName={account.fromName} />
                  <details className="text-[13px]">
                    <summary className="text-muted cursor-pointer font-medium">Use a different account or a new App Password</summary>
                    <div className="mt-3">
                      <ConnectForm address={account.address} fromName={account.fromName} reconnect />
                    </div>
                  </details>
                  <form action={disconnectEmail}>
                    <ConfirmButton
                      message="Disconnect this account? Every alert and report stops until one is connected again."
                      className="text-[12px] font-medium"
                      style={{ color: "var(--fail)" }}
                    >
                      Disconnect
                    </ConfirmButton>
                  </form>
                </>
              ) : (
                <>
                  {status.unreadable ? (
                    <p className="rounded-lg px-3 py-2 text-[12px]" style={{ background: "var(--warn-bg)", color: "var(--warn)" }}>
                      ◆ {account?.address} was connected, but its password can no longer be read — the server&apos;s
                      AUTH_SECRET has changed since. Connect it again with a new App Password.
                    </p>
                  ) : status.driver === "console" ? (
                    <p className="text-muted text-[12px]">
                      With no account connected, this development copy prints email to the server console instead of sending it.
                    </p>
                  ) : null}
                  <ConnectForm address={account?.address ?? null} fromName={account?.fromName ?? null} reconnect={status.unreadable} />
                </>
              )}

              {connected && !linksReady ? (
                <p className="rounded-lg px-3 py-2 text-[12px]" style={{ background: "var(--warn-bg)", color: "var(--warn)" }}>
                  ◆ APP_URL is not set, so emails go out without a link back into the app.
                </p>
              ) : null}
            </div>
          </Card>

          <Card as="section" className="h-fit">
            <CardHeader title="Sending limits" />
            <p className="text-muted px-5 py-4 text-[13px]">
              Google allows about 2,000 emails a day from a Workspace account and 500 from a personal Gmail
              address. Each alert is one email however many people it goes to; the daily report is one per person.
              Checklists can also carry their own list of addresses, under Admin → Checklists — those keep working
              alongside these rules, and nobody gets the same walk twice.
            </p>
          </Card>
        </div>

        {/* --- rules ---------------------------------------------------------- */}
        <div className="flex min-w-0 flex-col gap-4">
          <Card as="section" className="overflow-hidden">
            <CardHeader
              title="Rules"
              subtitle={connected ? "What sends an email, and who gets it." : "You can set these up now; nothing is sent until an account is connected."}
            />
            {sorted.length === 0 ? (
              <EmptyState
                title="No rules yet"
                description="Add one below — the daily report and critical failures are the usual place to start."
              />
            ) : (
              <ul className="divide-y">
                {sorted.map((rule) => {
                  const info = TRIGGERS[rule.trigger];
                  const only = rule.templateIds.map((id) => templateName.get(id)).filter(Boolean);
                  return (
                    <li key={rule.id} className="px-5 py-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="flex flex-wrap items-center gap-2 text-[14px] font-semibold">
                            {info.label}
                            {rule.enabled ? <Badge tone="pass">✓ On</Badge> : <Badge>‖ Paused</Badge>}
                          </p>
                          <p className="text-muted mt-0.5 text-[13px]">To {describeRecipients(rule, ROLE_LABELS)}</p>
                          {info.kind === "checklist" ? (
                            <p className="text-faint mt-0.5 text-[12px]">
                              {only.length ? `Only: ${only.join(", ")}` : "Every checklist"}
                            </p>
                          ) : null}
                          {info.kind === "report" ? (
                            <div className="mt-1.5 flex flex-col gap-1.5">
                              <p className="text-faint text-[12px]">
                                Each morning at about {reportTime(timezone)}, covering yesterday.
                              </p>
                              {!cronReady ? (
                                <p className="rounded-lg px-3 py-2 text-[12px]" style={{ background: "var(--warn-bg)", color: "var(--warn)" }}>
                                  ◆ CRON_SECRET is not set on the deployment, so the morning send is switched off. See EMAIL.md.
                                </p>
                              ) : null}
                              {status.driver !== "off" ? <SampleReportForm ruleId={rule.id} /> : null}
                            </div>
                          ) : null}
                        </div>
                        <div className="flex shrink-0 items-center gap-3">
                          <form action={setEmailRuleEnabled}>
                            <input type="hidden" name="id" value={rule.id} />
                            <input type="hidden" name="enabled" value={rule.enabled ? "false" : "true"} />
                            <button type="submit" className="text-muted text-[12px] font-medium">
                              {rule.enabled ? "Pause" : "Turn on"}
                            </button>
                          </form>
                          <form action={deleteEmailRule}>
                            <input type="hidden" name="id" value={rule.id} />
                            <ConfirmButton
                              message={`Remove the rule "${info.label}"? Nobody is emailed for it from now on.`}
                              className="text-[12px] font-medium"
                              style={{ color: "var(--fail)" }}
                            >
                              Remove
                            </ConfirmButton>
                          </form>
                        </div>
                      </div>
                      <EditRule
                        rule={{
                          id: rule.id,
                          trigger: rule.trigger,
                          roles: rule.roles,
                          emails: rule.emails,
                          templateIds: rule.templateIds,
                          toAssignee: rule.toAssignee,
                        }}
                        templates={templates}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card as="section">
            <CardHeader title="Add a rule" />
            <div className="px-5 py-4">
              <RuleEditor templates={templates} />
            </div>
          </Card>

          <Card as="section" className="overflow-hidden">
            <CardHeader title="Recently sent" subtitle="The last 25 emails, and why any did not go." />
            {deliveries.length === 0 ? (
              <EmptyState title="Nothing sent yet" />
            ) : (
              <ul className="divide-y">
                {deliveries.map((delivery) => (
                  <li key={delivery.id} className="flex items-start gap-3 px-5 py-3">
                    <span className="shrink-0 pt-0.5">
                      {delivery.sent ? <Badge tone="pass">✓ Sent</Badge> : <Badge tone="fail">✕ Failed</Badge>}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium">{delivery.subject}</p>
                      <p className="text-faint text-[12px]">
                        {KIND_LABELS[delivery.kind] ?? delivery.kind} · {delivery.recipients.length}{" "}
                        {delivery.recipients.length === 1 ? "recipient" : "recipients"}
                        {delivery.recipients.length <= 3 ? ` (${delivery.recipients.join(", ")})` : ""} ·{" "}
                        {relativeTime(delivery.createdAt)}
                      </p>
                      {delivery.error ? (
                        <p className="mt-0.5 text-[12px]" style={{ color: "var(--fail)" }}>
                          {delivery.error}
                        </p>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

/**
 * The sending account as a Config Admin sees it: which address mail goes out
 * from, that it is locked, and who can change it. The rules beside it are theirs.
 */
function AccountLocked({
  sendingAs,
  unreadable,
  administrators,
}: {
  sendingAs: string | null;
  unreadable: boolean;
  administrators: string[];
}) {
  return (
    <>
      <div className="text-[13px]">
        {sendingAs && !unreadable ? (
          <p>
            Sending as <strong>{sendingAs}</strong>
          </p>
        ) : unreadable ? (
          <p className="rounded-lg px-3 py-2 text-[12px]" style={{ background: "var(--warn-bg)", color: "var(--warn)" }}>
            ◆ The account&apos;s password can no longer be read, so nothing is being sent. An Administrator
            needs to connect it again.
          </p>
        ) : (
          <p>No account is connected yet, so nothing is sent.</p>
        )}
      </div>
      <div>
        <AdminOnlyBadge />
      </div>
      <p className="text-muted text-[12px]">
        Only an Administrator can connect, change, test or disconnect the account the app sends from
        {administrators.length ? ` — ${administrators.join(", ")}` : ""}. The rules on this page are
        yours to change.
      </p>
    </>
  );
}
