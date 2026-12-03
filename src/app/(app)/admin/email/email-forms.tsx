"use client";

import { useActionState, useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import type { EmailTrigger, Role } from "@prisma/client";

import { Button } from "@/components/buttons";
import { usePreservedForm } from "@/components/preserve-form";
import { ROLE_LABELS } from "@/lib/role-labels";
import { TRIGGERS, TRIGGER_ORDER } from "@/lib/email-rules";
import {
  connectEmail,
  renameSender,
  saveEmailRule,
  sendMeSampleReport,
  sendTestEmail,
  type EmailFormState,
} from "@/server/email-service";

const field =
  "h-10 w-full rounded-lg border bg-[var(--field)] px-2.5 text-[13px] outline-none focus:border-[var(--color-brand-500)]";

function Submit({ label, busy, variant = "primary" }: { label: string; busy: string; variant?: "primary" | "secondary" }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={variant} disabled={pending}>
      {pending ? busy : label}
    </Button>
  );
}

export function Result({ state }: { state: EmailFormState }) {
  if (state.error) {
    return (
      <p
        role="alert"
        className="rounded-lg px-3 py-2 text-[12px]"
        style={{ background: "var(--fail-bg)", color: "var(--fail)" }}
      >
        ✕ {state.error}
      </p>
    );
  }
  if (state.ok) {
    return (
      <p
        role="status"
        className="rounded-lg px-3 py-2 text-[12px]"
        style={{ background: "var(--pass-bg)", color: "var(--pass)" }}
      >
        ✓ {state.message}
      </p>
    );
  }
  return null;
}

// --- connecting ------------------------------------------------------------------------

export function ConnectForm({ address, fromName, reconnect }: { address: string | null; fromName: string | null; reconnect: boolean }) {
  const [state, action] = useActionState<EmailFormState, FormData>(connectEmail, {});
  const form = usePreservedForm(state);

  return (
    <form {...form.props} action={action} className="flex flex-col gap-3.5">
      <ol className="text-muted flex list-decimal flex-col gap-1.5 pl-5 text-[13px]">
        <li>
          Sign in to Google as the account that will send — ideally a shared one such as
          checklists@yourcompany.com, so alerts don&apos;t come from one person&apos;s inbox.
        </li>
        <li>
          Turn on{" "}
          <a href="https://myaccount.google.com/signinoptions/twosv" target="_blank" rel="noreferrer" className="font-medium underline" style={{ color: "var(--info)" }}>
            2-Step Verification
          </a>{" "}
          for it. App Passwords don&apos;t appear until it is on.
        </li>
        <li>
          Create an{" "}
          <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer" className="font-medium underline" style={{ color: "var(--info)" }}>
            App Password
          </a>{" "}
          named &ldquo;Store Checklists&rdquo; and paste the 16 letters below.
        </li>
      </ol>

      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] font-medium">Google account to send from</span>
        <input
          name="address"
          type="email"
          required
          autoComplete="off"
          defaultValue={address ?? ""}
          placeholder="checklists@yourcompany.com"
          className={field}
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] font-medium">App Password</span>
        <input
          name="appPassword"
          type="password"
          required
          autoComplete="new-password"
          placeholder="abcd efgh ijkl mnop"
          className={field}
        />
        <span className="text-faint text-[12px]">
          Stored encrypted and never shown again. Not the account&apos;s normal password — Google refuses that.
        </span>
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] font-medium">Sender name <span className="text-faint font-normal">(optional)</span></span>
        <input name="fromName" defaultValue={fromName ?? ""} placeholder="PG1 Checklists" maxLength={80} className={field} />
      </label>

      <Result state={state} />
      <div>
        <Submit label={reconnect ? "Reconnect" : "Connect and send me a test"} busy="Signing in to Google…" />
      </div>
    </form>
  );
}

export function SenderNameForm({ fromName }: { fromName: string | null }) {
  const [state, action] = useActionState<EmailFormState, FormData>(renameSender, {});
  const form = usePreservedForm(state);
  return (
    <form {...form.props} action={action} className="flex flex-col gap-2">
      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] font-medium">Sender name</span>
        <div className="flex gap-2">
          <input name="fromName" defaultValue={fromName ?? ""} placeholder="PG1 Checklists" maxLength={80} className={field} />
          <Submit label="Save" busy="Saving…" variant="secondary" />
        </div>
      </label>
      <Result state={state} />
    </form>
  );
}

export function TestEmailForm({ defaultTo }: { defaultTo: string }) {
  const [state, action] = useActionState<EmailFormState, FormData>(sendTestEmail, {});
  const form = usePreservedForm(state);
  return (
    <form {...form.props} action={action} className="flex flex-col gap-2">
      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] font-medium">Send a test email</span>
        <div className="flex gap-2">
          <input name="to" type="email" defaultValue={defaultTo} className={field} />
          <Submit label="Send test" busy="Sending…" variant="secondary" />
        </div>
      </label>
      <Result state={state} />
    </form>
  );
}

export function SampleReportForm({ ruleId }: { ruleId: string }) {
  const [state, action] = useActionState<EmailFormState, FormData>(sendMeSampleReport, {});
  const form = usePreservedForm(state);
  return (
    <form {...form.props} action={action} className="flex flex-col items-start gap-2">
      <input type="hidden" name="ruleId" value={ruleId} />
      <SampleButton />
      <Result state={state} />
    </form>
  );
}

function SampleButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="text-[12px] font-medium disabled:opacity-50" style={{ color: "var(--info)" }}>
      {pending ? "Building the report…" : "Send me a sample now"}
    </button>
  );
}

// --- rules ---------------------------------------------------------------------------------

export interface RuleDraft {
  id: string;
  trigger: EmailTrigger;
  roles: Role[];
  emails: string[];
  templateIds: string[];
  toAssignee: boolean;
}

/** Roles worth emailing, most senior first. Team members are on the floor, not in an inbox. */
const RECIPIENT_ROLES: Role[] = [
  "PRESIDENT",
  "VICE_PRESIDENT",
  "DIRECTOR_OF_OPS",
  "REGIONAL",
  "DISTRICT",
  "OPERATOR",
  "GM",
  "MANAGER",
  "ADMIN",
  "CONFIG_ADMIN",
];

/**
 * Adds a rule, or edits one when given it. The trigger decides which options
 * apply, so the fields below it are re-drawn — with that trigger's defaults —
 * whenever it changes on a new rule.
 */
export function RuleEditor({
  rule,
  templates,
  onDone,
}: {
  rule?: RuleDraft;
  templates: { id: string; name: string }[];
  onDone?: () => void;
}) {
  const [state, action] = useActionState<EmailFormState, FormData>(saveEmailRule, {});
  const form = usePreservedForm(state);
  const [trigger, setTrigger] = useState<EmailTrigger>(rule?.trigger ?? "DAILY_REPORT");
  const info = TRIGGERS[trigger];

  // A new rule's form clears once it is added; an edit closes.
  useEffect(() => {
    if (!state.ok) return;
    if (rule) onDone?.();
    else {
      form.ref.current?.reset();
      setTrigger("DAILY_REPORT");
    }
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps

  const roles = rule && rule.trigger === trigger ? rule.roles : info.defaultRoles;

  return (
    <form {...form.props} action={action} className="flex flex-col gap-4">
      {rule ? <input type="hidden" name="id" value={rule.id} /> : null}

      {rule ? (
        <input type="hidden" name="trigger" value={trigger} />
      ) : (
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium">When</span>
          <select
            name="trigger"
            value={trigger}
            onChange={(event) => setTrigger(event.target.value as EmailTrigger)}
            className={field}
          >
            {TRIGGER_ORDER.map((key) => (
              <option key={key} value={key}>
                {TRIGGERS[key].label}
              </option>
            ))}
          </select>
          <span className="text-muted text-[12px]">{info.description}</span>
        </label>
      )}

      <fieldset key={trigger} className="flex flex-col gap-4">
        {info.kind === "action" ? (
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" name="toAssignee" defaultChecked={rule ? rule.toAssignee : true} className="h-4 w-4" />
            Email the person it is assigned to
          </label>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium">
            {info.kind === "report" ? "Send each of these their own stores' report" : "Email these people at the store's level"}
          </span>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {RECIPIENT_ROLES.map((role) => (
              <label key={role} className="flex items-center gap-2 text-[13px]">
                <input type="checkbox" name="roles" value={role} defaultChecked={roles.includes(role)} className="h-4 w-4" />
                {ROLE_LABELS[role]}
              </label>
            ))}
          </div>
          <span className="text-faint text-[12px]">
            {info.kind === "report"
              ? "Worked out from the roster: a Director of Operations gets their own stores, a President the whole company."
              : "Only the people whose stores include the one involved — worked out from the roster, so a store that moves directors moves its email too."}
          </span>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium">Also send to</span>
          <textarea
            name="emails"
            rows={2}
            defaultValue={rule?.emails.join(", ") ?? ""}
            placeholder="ops@yourcompany.com, owner@yourcompany.com"
            spellCheck={false}
            className="w-full rounded-lg border bg-[var(--field)] px-2.5 py-2 text-[13px] outline-none focus:border-[var(--color-brand-500)]"
          />
          <span className="text-faint text-[12px]">
            {info.kind === "report"
              ? "These addresses get the whole company's report. Separate with commas."
              : "These addresses hear about every store. Separate with commas."}
          </span>
        </label>

        {info.kind === "checklist" && templates.length ? (
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">Only for these checklists</span>
            <div className="grid max-h-48 gap-1.5 overflow-y-auto sm:grid-cols-2">
              {templates.map((template) => (
                <label key={template.id} className="flex items-center gap-2 text-[13px]">
                  <input
                    type="checkbox"
                    name="templateIds"
                    value={template.id}
                    defaultChecked={rule?.templateIds.includes(template.id) ?? false}
                    className="h-4 w-4"
                  />
                  {template.name}
                </label>
              ))}
            </div>
            <span className="text-faint text-[12px]">Leave them all unticked for every checklist.</span>
          </div>
        ) : null}
      </fieldset>

      <Result state={state} />
      <div className="flex gap-2">
        <Submit label={rule ? "Save rule" : "Add rule"} busy="Saving…" />
        {rule && onDone ? (
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}

/** A rule's line in the list, with its editor folded underneath. */
export function EditRule({ rule, templates }: { rule: RuleDraft; templates: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-[12px] font-medium" style={{ color: "var(--info)" }}>
        Edit
      </button>
    );
  }
  return (
    <div className="mt-3 w-full rounded-lg border px-4 py-4" style={{ background: "var(--surface)" }}>
      <RuleEditor rule={rule} templates={templates} onDone={() => setOpen(false)} />
    </div>
  );
}
