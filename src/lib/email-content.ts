/**
 * Builds the emails the app sends.
 *
 * Pure and separate from delivery: what an email says is worth testing, and a
 * test should not need an SMTP server to check it.
 */

export interface FailedItem {
  section: string;
  label: string;
  /** What the person wrote when they marked it failed. */
  note: string | null;
  /** The reading, for a temperature or number. */
  reading: string | null;
  critical: boolean;
}

export interface SubmissionEmailInput {
  orgName: string;
  checklistName: string;
  storeCode: string;
  storeName: string;
  /** The store's own date, already formatted — never the server's. */
  localDate: string;
  submittedBy: string;
  score: number | null;
  passed: boolean;
  criticalFailure: boolean;
  itemsFailed: number;
  itemsTotal: number;
  failures: FailedItem[];
  /** Absolute link to the submission, or null when no public URL is set. */
  url: string | null;
}

export interface BuiltEmail {
  subject: string;
  text: string;
  html: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const PALETTE = {
  ink: "#12161f",
  muted: "#5b6472",
  line: "#e3e6ec",
  fail: "#c02b2b",
  pass: "#1c7a4a",
  surface: "#f6f7f9",
};

/** "94.12%" / "no score" */
export function formatScore(score: number | null): string {
  return score === null ? "no score" : `${score}%`;
}

/**
 * The subject line carries the verdict, because most of these are read in a
 * notification preview and never opened. A critical failure says so first.
 */
export function submissionSubject(input: SubmissionEmailInput): string {
  const where = `#${input.storeCode} ${input.storeName}`;
  const prefix = input.criticalFailure
    ? "CRITICAL"
    : input.passed
      ? null
      : "FAILED";
  const head = prefix ? `[${prefix}] ` : "";
  return `${head}${input.checklistName} — ${where} — ${formatScore(input.score)}`;
}

export function buildSubmissionEmail(input: SubmissionEmailInput): BuiltEmail {
  const subject = submissionSubject(input);
  const verdict = input.criticalFailure
    ? "Critical failure"
    : input.passed
      ? "Passed"
      : "Did not pass";

  const lines: string[] = [
    `${input.checklistName}`,
    `${input.storeName} (#${input.storeCode})`,
    `${input.localDate} · completed by ${input.submittedBy}`,
    "",
    `${verdict} — ${formatScore(input.score)} (${input.itemsFailed} of ${input.itemsTotal} checks failed)`,
  ];

  if (input.criticalFailure) {
    lines.push("", "A critical item failed. This needs attention now.");
  }

  if (input.failures.length) {
    lines.push("", "What failed:");
    for (const failure of input.failures) {
      const mark = failure.critical ? " [CRITICAL]" : "";
      const reading = failure.reading ? ` — recorded ${failure.reading}` : "";
      lines.push(`  · ${failure.section} — ${failure.label}${mark}${reading}`);
      if (failure.note) lines.push(`      "${failure.note}"`);
    }
    lines.push(
      "",
      `Each of these has been raised as a corrective action to be closed out.`,
    );
  } else {
    lines.push("", "Nothing failed.");
  }

  if (input.url) lines.push("", `See the full submission: ${input.url}`);
  lines.push("", `Sent by ${input.orgName} Checklists.`);
  const text = lines.join("\n");

  const verdictColour = input.criticalFailure || !input.passed ? PALETTE.fail : PALETTE.pass;

  const failureRows = input.failures
    .map((failure) => {
      const reading = failure.reading
        ? `<div style="color:${PALETTE.fail};font-size:13px;margin-top:2px">Recorded ${escapeHtml(failure.reading)}</div>`
        : "";
      const note = failure.note
        ? `<div style="color:${PALETTE.muted};font-size:13px;margin-top:2px">“${escapeHtml(failure.note)}”</div>`
        : "";
      const flag = failure.critical
        ? `<span style="background:${PALETTE.fail};color:#fff;font-size:11px;font-weight:700;padding:2px 6px;border-radius:4px;margin-left:6px">CRITICAL</span>`
        : "";
      return `<tr><td style="padding:10px 0;border-bottom:1px solid ${PALETTE.line}">
        <div style="color:${PALETTE.muted};font-size:12px">${escapeHtml(failure.section)}</div>
        <div style="font-size:14px;font-weight:600;color:${PALETTE.ink}">${escapeHtml(failure.label)}${flag}</div>
        ${reading}${note}
      </td></tr>`;
    })
    .join("");

  const failureBlock = input.failures.length
    ? `<p style="font-size:13px;font-weight:700;color:${PALETTE.ink};margin:22px 0 4px">What failed</p>
       <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${failureRows}</table>
       <p style="font-size:13px;color:${PALETTE.muted};margin:14px 0 0">
         Each of these has been raised as a corrective action to be closed out.
       </p>`
    : `<p style="font-size:14px;color:${PALETTE.pass};margin:22px 0 0">Nothing failed.</p>`;

  const criticalBanner = input.criticalFailure
    ? `<p style="background:#fdecec;color:${PALETTE.fail};font-size:13px;font-weight:600;padding:10px 12px;border-radius:8px;margin:0 0 18px">
         A critical item failed. This needs attention now.
       </p>`
    : "";

  const link = input.url
    ? `<p style="margin:24px 0 0">
         <a href="${escapeHtml(input.url)}" style="background:#2a3ad6;color:#fff;text-decoration:none;font-size:14px;font-weight:600;padding:10px 16px;border-radius:8px;display:inline-block">See the full submission</a>
       </p>`
    : "";

  const html = `<!doctype html>
<html><body style="margin:0;background:${PALETTE.surface};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${PALETTE.ink}">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PALETTE.surface};padding:24px 12px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border:1px solid ${PALETTE.line};border-radius:12px;padding:24px">
        <tr><td>
          ${criticalBanner}
          <p style="font-size:12px;color:${PALETTE.muted};margin:0 0 2px">${escapeHtml(input.orgName)}</p>
          <h1 style="font-size:19px;margin:0 0 4px;color:${PALETTE.ink}">${escapeHtml(input.checklistName)}</h1>
          <p style="font-size:14px;margin:0;color:${PALETTE.ink}">${escapeHtml(input.storeName)} <span style="color:${PALETTE.muted}">(#${escapeHtml(input.storeCode)})</span></p>
          <p style="font-size:13px;color:${PALETTE.muted};margin:2px 0 0">${escapeHtml(input.localDate)} · completed by ${escapeHtml(input.submittedBy)}</p>

          <p style="margin:20px 0 0;font-size:24px;font-weight:700;color:${verdictColour}">
            ${escapeHtml(formatScore(input.score))}
            <span style="font-size:14px;font-weight:600">· ${escapeHtml(verdict)}</span>
          </p>
          <p style="font-size:13px;color:${PALETTE.muted};margin:2px 0 0">
            ${input.itemsFailed} of ${input.itemsTotal} checks failed
          </p>

          ${failureBlock}
          ${link}

          <p style="font-size:12px;color:${PALETTE.muted};margin:24px 0 0;padding-top:16px;border-top:1px solid ${PALETTE.line}">
            Sent by ${escapeHtml(input.orgName)} Checklists.
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;

  return { subject, text, html };
}

/** Splits and validates a pasted list of addresses. Never throws. */
export function parseRecipients(raw: string): { emails: string[]; invalid: string[] } {
  const emails: string[] = [];
  const invalid: string[] = [];
  for (const part of raw.split(/[\s,;]+/)) {
    const value = part.trim();
    if (!value) continue;
    if (isEmail(value)) {
      const lower = value.toLowerCase();
      if (!emails.includes(lower)) emails.push(lower);
    } else {
      invalid.push(value);
    }
  }
  return { emails, invalid };
}

/**
 * Deliberately simple: enough to catch a typo, not an attempt to implement
 * RFC 5322. Anything that gets past this fails at the mail server instead.
 */
export function isEmail(value: string): boolean {
  return /^[^\s@,;]+@[^\s@,;.]+(\.[^\s@,;.]+)+$/.test(value) && value.length <= 254;
}

// ---------------------------------------------------------------------------
// The other emails: a test, an assigned action, a close rated Needs better,
// and the daily report. One shell, so they all look like they came from the
// same place.
// ---------------------------------------------------------------------------

function shell(orgName: string, body: string, banner = ""): string {
  return `<!doctype html>
<html><body style="margin:0;background:${PALETTE.surface};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${PALETTE.ink}">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PALETTE.surface};padding:24px 12px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fff;border:1px solid ${PALETTE.line};border-radius:12px;padding:24px">
        <tr><td>
          ${banner}
          <p style="font-size:12px;color:${PALETTE.muted};margin:0 0 2px">${escapeHtml(orgName)}</p>
          ${body}
          <p style="font-size:12px;color:${PALETTE.muted};margin:24px 0 0;padding-top:16px;border-top:1px solid ${PALETTE.line}">
            Sent by ${escapeHtml(orgName)} Checklists. An administrator chooses who gets these under Admin → Email.
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

function button(url: string | null, label: string): string {
  return url
    ? `<p style="margin:24px 0 0">
         <a href="${escapeHtml(url)}" style="background:#2a3ad6;color:#fff;text-decoration:none;font-size:14px;font-weight:600;padding:10px 16px;border-radius:8px;display:inline-block">${escapeHtml(label)}</a>
       </p>`
    : "";
}

function footerText(orgName: string, url: string | null, label: string): string[] {
  const lines: string[] = [];
  if (url) lines.push("", `${label}: ${url}`);
  lines.push("", `Sent by ${orgName} Checklists.`);
  return lines;
}

// --- test -------------------------------------------------------------------

export function buildTestEmail(input: {
  orgName: string;
  sentBy: string;
  from: string;
  url: string | null;
}): BuiltEmail {
  const subject = `Test email from ${input.orgName} Checklists`;
  const text = [
    "Email is working.",
    "",
    `This came from ${input.from}, sent by ${input.sentBy} from Admin → Email.`,
    "Alerts and reports will arrive the same way.",
    ...footerText(input.orgName, input.url, "Open the app"),
  ].join("\n");
  const html = shell(
    input.orgName,
    `<h1 style="font-size:19px;margin:0 0 8px">Email is working</h1>
     <p style="font-size:14px;margin:0">This came from <strong>${escapeHtml(input.from)}</strong>, sent by ${escapeHtml(input.sentBy)} from Admin → Email.</p>
     <p style="font-size:14px;margin:8px 0 0">Alerts and reports will arrive the same way.</p>
     ${button(input.url, "Open the app")}`,
  );
  return { subject, text, html };
}

// --- an action is assigned -----------------------------------------------------

export interface ActionAssignedInput {
  orgName: string;
  title: string;
  description: string | null;
  storeCode: string;
  storeName: string;
  /** "Critical", "High", … */
  priority: string;
  critical: boolean;
  /** Already formatted in the store's own time, or null when there is no due date. */
  due: string | null;
  assigneeName: string | null;
  assignedBy: string;
  url: string | null;
}

export function buildActionAssignedEmail(input: ActionAssignedInput): BuiltEmail {
  const where = `#${input.storeCode} ${input.storeName}`;
  const subject = `${input.critical ? "[CRITICAL] " : ""}Action assigned — ${where} — ${input.title}`;
  const who = input.assigneeName ? `Assigned to ${input.assigneeName}` : "Assigned";
  const text = [
    input.title,
    `${input.storeName} (#${input.storeCode})`,
    "",
    `${who} by ${input.assignedBy}.`,
    `Priority: ${input.priority}${input.due ? ` · Due ${input.due}` : ""}`,
    ...(input.description ? ["", input.description] : []),
    ...footerText(input.orgName, input.url, "Open the action"),
  ].join("\n");

  const flag = input.critical
    ? `<span style="background:${PALETTE.fail};color:#fff;font-size:11px;font-weight:700;padding:2px 6px;border-radius:4px;margin-left:6px">CRITICAL</span>`
    : "";
  const html = shell(
    input.orgName,
    `<h1 style="font-size:19px;margin:0 0 4px">${escapeHtml(input.title)}${flag}</h1>
     <p style="font-size:14px;margin:0">${escapeHtml(input.storeName)} <span style="color:${PALETTE.muted}">(#${escapeHtml(input.storeCode)})</span></p>
     <p style="font-size:13px;color:${PALETTE.muted};margin:10px 0 0">${escapeHtml(who)} by ${escapeHtml(input.assignedBy)}.</p>
     <p style="font-size:13px;margin:4px 0 0"><strong>Priority:</strong> ${escapeHtml(input.priority)}${
       input.due ? ` · <strong>Due</strong> ${escapeHtml(input.due)}` : ""
     }</p>
     ${input.description ? `<p style="font-size:14px;margin:14px 0 0;color:${PALETTE.ink}">${escapeHtml(input.description)}</p>` : ""}
     ${button(input.url, "Open the action")}`,
  );
  return { subject, text, html };
}

// --- a close is rated Needs better -----------------------------------------------

export interface CloseAreaVerdict {
  area: string;
  note: string | null;
  /** Who closed it and when, as the opener saw it, when known. */
  closedBy: string | null;
}

export interface CloseNeedsBetterInput {
  orgName: string;
  storeCode: string;
  storeName: string;
  /** The night being rated, formatted. */
  closeDate: string;
  ratedBy: string;
  areas: CloseAreaVerdict[];
  url: string | null;
}

export function buildCloseNeedsBetterEmail(input: CloseNeedsBetterInput): BuiltEmail {
  const where = `#${input.storeCode} ${input.storeName}`;
  const names = input.areas.map((area) => area.area).join(", ");
  const subject = `Close needs better — ${where} — ${names}`;
  const text = [
    `Last night's close needs better: ${names}`,
    `${input.storeName} (#${input.storeCode}) · ${input.closeDate}`,
    `Rated by ${input.ratedBy}.`,
    "",
    ...input.areas.flatMap((area) => [
      `  · ${area.area}${area.closedBy ? ` — closed by ${area.closedBy}` : ""}`,
      ...(area.note ? [`      "${area.note}"`] : []),
    ]),
    ...footerText(input.orgName, input.url, "See the store"),
  ].join("\n");

  const rows = input.areas
    .map(
      (area) => `<tr><td style="padding:10px 0;border-bottom:1px solid ${PALETTE.line}">
        <div style="font-size:14px;font-weight:600">✕ ${escapeHtml(area.area)} <span style="color:${PALETTE.fail};font-weight:600">· Needs better</span></div>
        ${area.closedBy ? `<div style="color:${PALETTE.muted};font-size:12px;margin-top:2px">Closed by ${escapeHtml(area.closedBy)}</div>` : ""}
        ${area.note ? `<div style="font-size:13px;margin-top:4px">“${escapeHtml(area.note)}”</div>` : ""}
      </td></tr>`,
    )
    .join("");
  const html = shell(
    input.orgName,
    `<h1 style="font-size:19px;margin:0 0 4px">Last night's close needs better</h1>
     <p style="font-size:14px;margin:0">${escapeHtml(input.storeName)} <span style="color:${PALETTE.muted}">(#${escapeHtml(input.storeCode)})</span></p>
     <p style="font-size:13px;color:${PALETTE.muted};margin:2px 0 0">${escapeHtml(input.closeDate)} · rated by ${escapeHtml(input.ratedBy)}</p>
     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px">${rows}</table>
     ${button(input.url, "See the store")}`,
  );
  return { subject, text, html };
}

// --- the daily report ------------------------------------------------------------------

export interface ReportStore {
  code: string;
  name: string;
  /** The GM or operator, when the roster names one. */
  manager: string | null;
  due: number;
  done: number;
  rate: number | null;
}

export interface DailyReportInput {
  orgName: string;
  /** The day reported on, formatted: "Monday, November 30, 2026". */
  day: string;
  /** "All 43 stores", "Your 6 stores". */
  scope: string;
  rate: number | null;
  /** The same weekday a week earlier. */
  previousRate: number | null;
  stores: ReportStore[];
  actions: { open: number; overdue: number; olderThan14: number };
  failing: { label: string; checklist: string; failures: number }[];
  url: string | null;
}

/** The dashboard's bands, with a word and a shape as well as a colour. */
function band(value: number | null): { word: string; shape: string; colour: string } {
  if (value === null) return { word: "Nothing due", shape: "–", colour: PALETTE.muted };
  if (value < 70) return { word: "Behind", shape: "●", colour: PALETTE.fail };
  if (value < 90) return { word: "Close", shape: "◆", colour: "#9a6700" };
  return { word: "On track", shape: "✓", colour: PALETTE.pass };
}

const pct = (value: number | null) => (value === null ? "—" : `${Math.round(value)}%`);

/** How many rows of stores an email carries before pointing at the dashboard. */
export const REPORT_STORE_LIMIT = 25;

export function dailyReportSubject(input: DailyReportInput): string {
  const missed = input.stores.filter((store) => store.due > store.done).length;
  const head = `Daily report — ${input.day}`;
  if (input.rate === null) return `${head} — nothing was due`;
  return `${head} — ${pct(input.rate)} done${missed ? `, ${missed} ${missed === 1 ? "store" : "stores"} missed checklists` : ""}`;
}

export function buildDailyReportEmail(input: DailyReportInput): BuiltEmail {
  const subject = dailyReportSubject(input);
  const due = input.stores.reduce((sum, store) => sum + store.due, 0);
  const done = input.stores.reduce((sum, store) => sum + store.done, 0);
  const behind = input.stores.filter((store) => store.due > store.done);
  const shown = behind.slice(0, REPORT_STORE_LIMIT);
  const hidden = behind.length - shown.length;
  const allDone = input.stores.filter((store) => store.due > 0 && store.done >= store.due).length;
  const delta =
    input.rate !== null && input.previousRate !== null
      ? Math.round(input.rate - input.previousRate)
      : null;
  const versus =
    delta === null
      ? ""
      : delta === 0
        ? "level with the same day last week"
        : `${delta > 0 ? "▲ up" : "▼ down"} ${Math.abs(delta)} pts on the same day last week`;
  const headline = band(input.rate);

  // --- text ---
  const lines: string[] = [
    `Daily report — ${input.day}`,
    input.scope,
    "",
    input.rate === null
      ? "Nothing was due."
      : `Execution: ${pct(input.rate)} (${done} of ${due} checklists done)${versus ? ` — ${versus}` : ""}`,
    `${allDone} ${allDone === 1 ? "store" : "stores"} completed everything.`,
  ];
  if (behind.length) {
    lines.push("", "Stores that missed checklists, worst first:");
    for (const store of shown) {
      lines.push(
        `  ${band(store.rate).shape} #${store.code} ${store.name} — ${store.done} of ${store.due} (${pct(store.rate)}), ${store.due - store.done} missed${
          store.manager ? ` · ${store.manager}` : ""
        }`,
      );
    }
    if (hidden > 0) lines.push(`  …and ${hidden} more on the dashboard.`);
  }
  lines.push(
    "",
    `Corrective actions: ${input.actions.open} open, ${input.actions.overdue} past due, ${input.actions.olderThan14} older than 14 days.`,
  );
  if (input.failing.length) {
    lines.push("", "What failed most:");
    for (const item of input.failing) {
      lines.push(`  · ${item.label} (${item.checklist}) — ${item.failures}×`);
    }
  }
  lines.push(...footerText(input.orgName, input.url, "Open the dashboard"));
  const text = lines.join("\n");

  // --- html ---
  const storeRows = shown
    .map((store) => {
      const b = band(store.rate);
      return `<tr>
        <td style="padding:8px 8px 8px 0;border-bottom:1px solid ${PALETTE.line};font-size:13px">
          <div style="font-weight:600">#${escapeHtml(store.code)} ${escapeHtml(store.name)}</div>
          ${store.manager ? `<div style="color:${PALETTE.muted};font-size:12px">${escapeHtml(store.manager)}</div>` : ""}
        </td>
        <td style="padding:8px;border-bottom:1px solid ${PALETTE.line};font-size:13px;white-space:nowrap" align="right">${store.done} of ${store.due}</td>
        <td style="padding:8px 0 8px 8px;border-bottom:1px solid ${PALETTE.line};font-size:13px;white-space:nowrap;color:${b.colour};font-weight:600" align="right">${b.shape} ${pct(store.rate)}</td>
      </tr>`;
    })
    .join("");

  const storesBlock = behind.length
    ? `<p style="font-size:13px;font-weight:700;margin:24px 0 4px">Stores that missed checklists</p>
       <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
         <tr>
           <td style="font-size:11px;color:${PALETTE.muted};padding-bottom:4px">Store</td>
           <td style="font-size:11px;color:${PALETTE.muted};padding-bottom:4px" align="right">Done</td>
           <td style="font-size:11px;color:${PALETTE.muted};padding-bottom:4px" align="right">Rate</td>
         </tr>
         ${storeRows}
       </table>
       ${hidden > 0 ? `<p style="font-size:13px;color:${PALETTE.muted};margin:8px 0 0">…and ${hidden} more on the dashboard.</p>` : ""}`
    : input.rate === null
      ? ""
      : `<p style="font-size:14px;color:${PALETTE.pass};margin:20px 0 0">✓ Every store completed everything it owed.</p>`;

  const failingBlock = input.failing.length
    ? `<p style="font-size:13px;font-weight:700;margin:24px 0 4px">What failed most</p>
       <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${input.failing
         .map(
           (item) => `<tr><td style="padding:6px 0;border-bottom:1px solid ${PALETTE.line};font-size:13px">
             ${escapeHtml(item.label)} <span style="color:${PALETTE.muted}">· ${escapeHtml(item.checklist)}</span>
           </td><td style="padding:6px 0;border-bottom:1px solid ${PALETTE.line};font-size:13px;white-space:nowrap" align="right">${item.failures}×</td></tr>`,
         )
         .join("")}</table>`
    : "";

  const html = shell(
    input.orgName,
    `<h1 style="font-size:19px;margin:0 0 2px">Daily report</h1>
     <p style="font-size:13px;color:${PALETTE.muted};margin:0">${escapeHtml(input.day)} · ${escapeHtml(input.scope)}</p>
     <p style="margin:18px 0 0;font-size:28px;font-weight:700;color:${headline.colour}">
       ${headline.shape} ${escapeHtml(pct(input.rate))}
       <span style="font-size:14px;font-weight:600">· ${escapeHtml(headline.word)}</span>
     </p>
     <p style="font-size:13px;color:${PALETTE.muted};margin:2px 0 0">
       ${input.rate === null ? "Nothing was due." : `${done} of ${due} checklists done${versus ? ` · ${escapeHtml(versus)}` : ""}`}
     </p>
     <p style="font-size:13px;margin:6px 0 0">${allDone} ${allDone === 1 ? "store" : "stores"} completed everything.</p>
     ${storesBlock}
     <p style="font-size:13px;font-weight:700;margin:24px 0 4px">Corrective actions</p>
     <p style="font-size:13px;margin:0">${input.actions.open} open · <span style="color:${input.actions.overdue ? PALETTE.fail : PALETTE.ink}">${input.actions.overdue} past due</span> · ${input.actions.olderThan14} older than 14 days</p>
     ${failingBlock}
     ${button(input.url, "Open the dashboard")}`,
  );

  return { subject, text, html };
}
