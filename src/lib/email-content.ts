/**
 * Builds the emails the app sends.
 *
 * Pure and separate from delivery: what an email says is worth testing, and a
 * test should not need an SMTP server to check it.
 */

import type { ItemType } from "@prisma/client";

import { formatAnswer, passFailWords } from "./scoring";

export interface FailedItem {
  section: string;
  label: string;
  /** What the person wrote when they marked it failed. */
  note: string | null;
  /** The reading, for a temperature or number. */
  reading: string | null;
  critical: boolean;
}

/** A photo in an email: a public URL, or "cid:…" for one carried inside it. */
export interface SnapshotPhoto {
  src: string;
  alt: string;
}

/** How an answer reads: a quiet pass, a failure, something entered, N/A. */
export type AnswerTone = "pass" | "fail" | "value" | "na" | "none";

export interface SnapshotItem {
  label: string;
  answer: string;
  tone: AnswerTone;
  critical: boolean;
  note: string | null;
  photos: SnapshotPhoto[];
}

export interface SnapshotSection {
  title: string;
  items: SnapshotItem[];
}

export interface SubmissionEmailInput {
  orgName: string;
  /** Absolute URL of the organization's logo, drawn at the top. */
  logoUrl?: string | null;
  checklistName: string;
  storeCode: string;
  storeName: string;
  /** The store's own date, already formatted — never the server's. */
  localDate: string;
  /** When it was submitted, on the store's clock: "December 1, 2026 6:10 PM (EST)". */
  submittedAt?: string | null;
  submittedBy: string;
  score: number | null;
  passed: boolean;
  criticalFailure: boolean;
  itemsFailed: number;
  itemsTotal: number;
  failures: FailedItem[];
  /**
   * The whole walk, section by section — the snapshot. Without it the email
   * lists only what failed.
   */
  sections?: SnapshotSection[];
  /** The walk's closing notes. */
  notes?: string | null;
  /** Photos too many to carry in one email, left for the app. */
  photosLeftOut?: number;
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

/** Escaped, with the line breaks someone typed kept as line breaks. */
function multiline(value: string): string {
  return escapeHtml(value).replace(/\r?\n/g, "<br>");
}

const PALETTE = {
  ink: "#12161f",
  muted: "#5b6472",
  quiet: "#8a929e",
  line: "#e3e6ec",
  rule: "#3a414c",
  fail: "#c02b2b",
  pass: "#1c7a4a",
  surface: "#f6f7f9",
  link: "#1a6fd6",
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

// --- the snapshot: one walk, every answer --------------------------------------

/** One answered item, as read back from the database. */
export interface SnapshotRow {
  sectionTitle: string;
  sectionPosition: number;
  position: number;
  label: string;
  type: ItemType;
  unit: string | null;
  critical: boolean;
  passed: boolean | null;
  naFlag: boolean;
  boolValue: boolean | null;
  numericValue: number | null;
  value: string | null;
  selected: string[];
  note: string | null;
  photos: SnapshotPhoto[];
}

function snapshotItem(row: SnapshotRow): SnapshotItem {
  const base = {
    label: row.label,
    critical: row.critical,
    note: row.note?.trim() || null,
    photos: row.photos,
  };
  if (row.naFlag) return { ...base, answer: "N/A", tone: "na" };

  if (row.type === "PASS_FAIL" || row.type === "CHECKBOX") {
    if (row.boolValue === null) return { ...base, answer: "—", tone: "none" };
    const words = row.type === "PASS_FAIL" ? passFailWords(row.label) : { pass: "Done", fail: "Not done" };
    const ok = row.passed ?? row.boolValue;
    return { ...base, answer: row.boolValue ? words.pass : words.fail, tone: ok ? "pass" : "fail" };
  }
  // A photo item's answer is the photo, drawn beneath it.
  if (row.type === "PHOTO") return { ...base, answer: "", tone: "none" };

  const answer = formatAnswer(
    { id: "", type: row.type, unit: row.unit },
    {
      itemId: "",
      boolValue: row.boolValue,
      numericValue: row.numericValue,
      value: row.value,
      selected: row.selected,
      naFlag: row.naFlag,
    },
  );
  const tone: AnswerTone = row.passed === false ? "fail" : answer === "—" ? "none" : "value";
  return { ...base, answer, tone };
}

/** The walk back in the order it was walked: section by section, item by item. */
export function snapshotSections(rows: SnapshotRow[]): SnapshotSection[] {
  const ordered = [...rows].sort(
    (a, b) => a.sectionPosition - b.sectionPosition || a.position - b.position,
  );
  const sections: SnapshotSection[] = [];
  let current: number | null = null;
  for (const row of ordered) {
    if (row.sectionPosition !== current || !sections.length) {
      sections.push({ title: row.sectionTitle, items: [] });
      current = row.sectionPosition;
    }
    sections[sections.length - 1].items.push(snapshotItem(row));
  }
  return sections;
}

// --- the frame every email shares ------------------------------------------------

/**
 * The organization's logo on top, white cards on a light page, and a quiet
 * footer — the layout teams knew from the system this replaces. Tables and
 * inline styles only: that is what every mail client draws the same way.
 */
function frame(input: { orgName: string; logoUrl?: string | null }, cards: string[]): string {
  const logo = input.logoUrl
    ? `<tr><td align="center" style="padding:4px 0 18px"><img src="${escapeHtml(input.logoUrl)}" alt="${escapeHtml(input.orgName)}" height="48" style="height:48px;max-width:260px;width:auto;border:0;display:block"></td></tr>`
    : "";
  return `<!doctype html>
<html><body style="margin:0;background:${PALETTE.surface};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${PALETTE.ink}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PALETTE.surface};padding:24px 10px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px">
${logo}
${cards.map((card) => `<tr><td style="padding:0 0 14px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff;border:1px solid ${PALETTE.line};border-radius:10px"><tr><td style="padding:20px 22px">${card}</td></tr></table></td></tr>`).join("\n")}
<tr><td align="center" style="padding:6px 0 0;font-size:12px;color:${PALETTE.muted}">Sent by ${escapeHtml(input.orgName)} Checklists. An administrator chooses who gets these under Admin → Email.</td></tr>
</table>
</td></tr></table>
</body></html>`;
}

const ANSWER_STYLE: Record<AnswerTone, string> = {
  pass: `color:${PALETTE.quiet};font-weight:600`,
  fail: `color:${PALETTE.fail};font-weight:700`,
  value: `color:${PALETTE.ink};font-weight:700`,
  na: `color:${PALETTE.quiet};font-weight:600`,
  none: "",
};

const CRITICAL_TAG = `<span style="background:${PALETTE.fail};color:#fff;font-size:10px;font-weight:700;padding:1px 5px;border-radius:4px;margin-left:6px">CRITICAL</span>`;

/** Photos two to a row, as the old reports laid them out. */
function photoGrid(photos: SnapshotPhoto[]): string {
  const rows: string[] = [];
  for (let i = 0; i < photos.length; i += 2) {
    const cell = (photo?: SnapshotPhoto) =>
      `<td width="50%" valign="top" style="padding:6px 8px 6px 0">${
        photo
          ? `<img src="${escapeHtml(photo.src)}" alt="${escapeHtml(photo.alt)}" width="260" style="width:100%;max-width:260px;height:auto;border-radius:6px;display:block">`
          : ""
      }</td>`;
    rows.push(`<tr>${cell(photos[i])}${cell(photos[i + 1])}</tr>`);
  }
  return `<tr><td colspan="2" style="padding:0 0 10px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows.join("")}</table></td></tr>`;
}

function detailRow(label: string, answerHtml: string, style: string): string {
  return `<tr><td valign="top" style="padding:11px 12px 11px 0;font-size:14px;width:58%">${label}</td><td valign="top" style="padding:11px 0;font-size:14px;${style}">${answerHtml}</td></tr>`;
}

function verdictOf(input: SubmissionEmailInput): { word: string; mark: string; colour: string } {
  if (input.criticalFailure) return { word: "Critical failure", mark: "✕", colour: PALETTE.fail };
  if (!input.passed) return { word: "Did not pass", mark: "✕", colour: PALETTE.fail };
  return { word: "Passed", mark: "✓", colour: PALETTE.pass };
}

export function buildSubmissionEmail(input: SubmissionEmailInput): BuiltEmail {
  const subject = submissionSubject(input);
  const verdict = verdictOf(input);
  const where = `#${input.storeCode} ${input.storeName}`;
  const when = input.submittedAt ?? input.localDate;
  const sections = input.sections ?? [];

  // --- text ---------------------------------------------------------------
  const lines: string[] = [
    input.checklistName,
    where,
    `Submitted ${when} by ${input.submittedBy}`,
    "",
    `Final score: ${formatScore(input.score)} — ${verdict.word} (${input.itemsFailed} of ${input.itemsTotal} checks failed)`,
  ];
  if (input.criticalFailure) lines.push("", "A critical item failed. This needs attention now.");
  if (input.failures.length) {
    lines.push("", "What failed:");
    for (const failure of input.failures) {
      const mark = failure.critical ? " [CRITICAL]" : "";
      const reading = failure.reading ? ` — recorded ${failure.reading}` : "";
      lines.push(`  · ${failure.section} — ${failure.label}${mark}${reading}`);
      if (failure.note) lines.push(`      "${failure.note}"`);
    }
    lines.push("", "Each of these has been raised as a corrective action to be closed out.");
  } else {
    lines.push("", "Nothing failed.");
  }
  for (const section of sections) {
    lines.push("", section.title.toUpperCase());
    for (const item of section.items) {
      const answer = item.answer || (item.photos.length ? `${item.photos.length} photo${item.photos.length === 1 ? "" : "s"}` : "");
      lines.push(`  ${item.label}${answer ? ` — ${item.tone === "fail" ? "✕ " : ""}${answer}` : ""}`);
      if (item.note) lines.push(`      "${item.note}"`);
    }
  }
  if (input.notes?.trim()) lines.push("", "NOTES", `  ${input.notes.trim()}`);
  if (input.photosLeftOut) lines.push("", `${input.photosLeftOut} more photos are in the app.`);
  if (input.url) lines.push("", `See the full submission: ${input.url}`);
  lines.push("", `Sent by ${input.orgName} Checklists.`);
  const text = lines.join("\n");

  // --- html: the header card ------------------------------------------------
  const header = `
    <p style="font-size:24px;font-weight:600;margin:0 0 14px;color:${PALETTE.ink}">${escapeHtml(input.checklistName)}</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td valign="top" width="50%" style="font-size:14px;color:${PALETTE.muted};padding-right:12px">${escapeHtml(where)}</td>
      <td valign="top" width="50%"><div style="font-size:15px;font-weight:700">${escapeHtml(input.submittedBy)}</div><div style="font-size:14px;color:${PALETTE.muted}">Submitted ${escapeHtml(when)}</div></td>
    </tr></table>
    ${
      input.criticalFailure
        ? `<p style="background:#fdecec;color:${PALETTE.fail};font-size:13px;font-weight:600;padding:10px 12px;border-radius:8px;margin:16px 0 0">✕ A critical item failed. This needs attention now.</p>`
        : ""
    }`;

  // --- what needs attention, before the whole walk --------------------------
  const attention = input.failures.length
    ? `<p style="font-size:16px;font-weight:700;margin:0 0 4px;color:${PALETTE.fail}">✕ Needs attention — ${input.failures.length} ${input.failures.length === 1 ? "item" : "items"}</p>
       <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${input.failures
         .map(
           (failure) => `<tr><td style="padding:10px 0;border-bottom:1px solid ${PALETTE.line}">
             <div style="color:${PALETTE.muted};font-size:12px">${escapeHtml(failure.section)}</div>
             <div style="font-size:14px;font-weight:600">${escapeHtml(failure.label)}${failure.critical ? CRITICAL_TAG : ""}</div>
             ${failure.reading ? `<div style="color:${PALETTE.fail};font-size:13px;margin-top:2px">Recorded ${escapeHtml(failure.reading)}</div>` : ""}
             ${failure.note ? `<div style="color:${PALETTE.muted};font-size:13px;margin-top:2px">“${multiline(failure.note)}”</div>` : ""}
           </td></tr>`,
         )
         .join("")}</table>
       <p style="font-size:13px;color:${PALETTE.muted};margin:12px 0 0">Each of these has been raised as a corrective action to be closed out.</p>`
    : null;

  // --- submission details: the snapshot itself -------------------------------
  const link = input.url
    ? ` <a href="${escapeHtml(input.url)}" style="font-size:15px;font-weight:600;color:${PALETTE.link};text-decoration:none">View in the app</a>`
    : "";
  const rows: string[] = [
    detailRow("Store", escapeHtml(where), ANSWER_STYLE.value),
    detailRow(
      "Final Score",
      `${escapeHtml(formatScore(input.score))} <span style="color:${verdict.colour};font-weight:600">· ${verdict.mark} ${escapeHtml(verdict.word)}</span>`,
      ANSWER_STYLE.value,
    ),
  ];
  if (!sections.length && !input.failures.length) {
    rows.push(`<tr><td colspan="2" style="padding:11px 0;font-size:14px;color:${PALETTE.pass}">✓ Nothing failed.</td></tr>`);
  }
  for (const section of sections) {
    rows.push(
      `<tr><td colspan="2" style="padding:22px 0 10px;border-bottom:1px solid ${PALETTE.rule};font-size:13px;font-weight:700;text-transform:uppercase">${escapeHtml(section.title)}</td></tr>`,
    );
    for (const item of section.items) {
      const label = `${escapeHtml(item.label)}${item.critical ? CRITICAL_TAG : ""}${
        item.note ? `<div style="color:${PALETTE.muted};font-size:13px;margin-top:3px">“${multiline(item.note)}”</div>` : ""
      }`;
      const answer = item.answer ? `${item.tone === "fail" ? "✕ " : ""}${multiline(item.answer)}` : "";
      rows.push(detailRow(label, answer, ANSWER_STYLE[item.tone]));
      if (item.photos.length) rows.push(photoGrid(item.photos));
    }
  }
  if (input.notes?.trim()) {
    rows.push(
      `<tr><td colspan="2" style="padding:22px 0 10px;border-bottom:1px solid ${PALETTE.rule};font-size:13px;font-weight:700">NOTES</td></tr>`,
      `<tr><td colspan="2" style="padding:11px 0;font-size:14px;font-weight:600">${multiline(input.notes.trim())}</td></tr>`,
    );
  }
  if (input.photosLeftOut) {
    rows.push(
      `<tr><td colspan="2" style="padding:14px 0 0;font-size:13px;color:${PALETTE.muted}">${input.photosLeftOut} more ${input.photosLeftOut === 1 ? "photo is" : "photos are"} in the app.</td></tr>`,
    );
  }
  const details = `<p style="font-size:19px;font-weight:600;margin:0 0 6px">Submission Details${link}</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows.join("")}</table>`;

  const html = frame(input, [header, ...(attention ? [attention] : []), details]);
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

/** The other emails: one card in the shared frame. */
function shell(input: { orgName: string; logoUrl?: string | null }, body: string): string {
  return frame(input, [body]);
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
  logoUrl?: string | null;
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
    input,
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
  /** Absolute URL of the organization's logo. */
  logoUrl?: string | null;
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
    input,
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
  /** Absolute URL of the organization's logo. */
  logoUrl?: string | null;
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
    input,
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
  /** Absolute URL of the organization's logo. */
  logoUrl?: string | null;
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
    input,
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
