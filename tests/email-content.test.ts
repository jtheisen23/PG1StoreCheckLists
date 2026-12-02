import { test } from "node:test";
import assert from "node:assert/strict";

import {
  REPORT_STORE_LIMIT,
  buildActionAssignedEmail,
  buildCloseNeedsBetterEmail,
  buildDailyReportEmail,
  buildSubmissionEmail,
  buildTestEmail,
  dailyReportSubject,
  isEmail,
  parseRecipients,
  snapshotSections,
  submissionSubject,
  type DailyReportInput,
  type SnapshotRow,
  type SubmissionEmailInput,
} from "../src/lib/email-content";

function input(over: Partial<SubmissionEmailInput> = {}): SubmissionEmailInput {
  return {
    orgName: "PG1 Restaurants",
    checklistName: "Food Safety Audit",
    storeCode: "4049",
    storeName: "Hixson",
    localDate: "Thursday, May 21, 2026",
    submittedBy: "Rudy Rojas",
    score: 98.18,
    passed: true,
    criticalFailure: false,
    itemsFailed: 1,
    itemsTotal: 55,
    failures: [
      {
        section: "ICE MACHINE PROFESSIONALLY CLEANED",
        label: "Was documentation provided?",
        note: "No paperwork on file from the vendor",
        reading: null,
        critical: false,
      },
    ],
    url: "https://checklists.pg1.test/submissions/abc",
    ...over,
  };
}

test("the subject carries store, checklist and score", () => {
  assert.equal(
    submissionSubject(input()),
    "Food Safety Audit — #4049 Hixson — 98.18%",
  );
});

test("a failing audit says so in the subject", () => {
  assert.match(submissionSubject(input({ passed: false })), /^\[FAILED\] /);
});

test("a critical failure outranks the score in the subject", () => {
  const subject = submissionSubject(
    input({ criticalFailure: true, passed: false, score: 94.55 }),
  );
  assert.match(subject, /^\[CRITICAL\] /);
  assert.match(subject, /94\.55%/);
});

test("an unscored checklist does not claim a score", () => {
  assert.match(submissionSubject(input({ score: null })), /no score$/);
});

test("the body names what failed, with the note that was written", () => {
  const { text, html } = buildSubmissionEmail(input());
  assert.match(text, /Was documentation provided\?/);
  assert.match(text, /No paperwork on file from the vendor/);
  assert.match(text, /ICE MACHINE PROFESSIONALLY CLEANED/);
  assert.match(html, /Was documentation provided\?/);
});

test("a temperature failure reports the reading that caused it", () => {
  const { text, html } = buildSubmissionEmail(
    input({
      failures: [
        {
          section: "TEMPERATURE LOG",
          label: "Walk-In (Product)",
          note: null,
          reading: "47 °F",
          critical: true,
        },
      ],
      criticalFailure: true,
      passed: false,
    }),
  );
  assert.match(text, /recorded 47 °F/);
  assert.match(text, /\[CRITICAL\]/);
  assert.match(html, /47 °F/);
  assert.match(html, /CRITICAL/);
});

test("a clean audit says nothing failed rather than showing an empty list", () => {
  const { text, html } = buildSubmissionEmail(
    input({ failures: [], itemsFailed: 0, score: 100 }),
  );
  assert.match(text, /Nothing failed\./);
  assert.match(html, /Nothing failed\./);
  assert.doesNotMatch(text, /What failed/);
});

test("the link is left out when no public address is configured", () => {
  const { text, html } = buildSubmissionEmail(input({ url: null }));
  assert.doesNotMatch(text, /See the full submission/);
  assert.doesNotMatch(html, /See the full submission/);
});

test("text written by a store cannot inject markup into the email", () => {
  const { html } = buildSubmissionEmail(
    input({
      failures: [
        {
          section: "TEAM",
          label: "Uniform check",
          note: '<img src=x onerror="alert(1)">',
          reading: null,
          critical: false,
        },
      ],
    }),
  );
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /&lt;img src=x/);
});

test("recipients are split on commas, spaces and semicolons", () => {
  const { emails, invalid } = parseRecipients(
    "marcus@pg1.com, ops@pg1.com; area@pg1.com\nrd@pg1.com",
  );
  assert.deepEqual(emails, ["marcus@pg1.com", "ops@pg1.com", "area@pg1.com", "rd@pg1.com"]);
  assert.deepEqual(invalid, []);
});

test("recipients are de-duplicated regardless of case", () => {
  const { emails } = parseRecipients("Marcus@PG1.com, marcus@pg1.com");
  assert.deepEqual(emails, ["marcus@pg1.com"]);
});

test("a typo is reported rather than silently dropped", () => {
  const { emails, invalid } = parseRecipients("good@pg1.com, marcus@, @pg1.com, plain");
  assert.deepEqual(emails, ["good@pg1.com"]);
  assert.deepEqual(invalid, ["marcus@", "@pg1.com", "plain"]);
});

test("an empty list is not an error", () => {
  assert.deepEqual(parseRecipients("   "), { emails: [], invalid: [] });
});

test("address checking catches the mistakes people actually make", () => {
  assert.ok(isEmail("audits@pg1restaurants.com"));
  assert.ok(isEmail("first.last+audits@pg1restaurants.co.uk"));
  assert.ok(!isEmail("audits@pg1restaurants"));
  assert.ok(!isEmail("audits @pg1restaurants.com"));
  assert.ok(!isEmail("audits@@pg1restaurants.com"));
  assert.ok(!isEmail(""));
});

// --- the other emails ------------------------------------------------------------

function report(over: Partial<DailyReportInput> = {}): DailyReportInput {
  return {
    orgName: "PG1 Restaurants",
    day: "Monday, November 30, 2026",
    scope: "Your 3 stores",
    rate: 75,
    previousRate: 80,
    stores: [
      { code: "4049", name: "Hixson", manager: "Rudy Rojas", due: 4, done: 2, rate: 50 },
      { code: "4050", name: "Ooltewah", manager: null, due: 4, done: 3, rate: 75 },
      { code: "4051", name: "Brainerd", manager: "Ana Lee", due: 4, done: 4, rate: 100 },
    ],
    actions: { open: 7, overdue: 2, olderThan14: 1 },
    failing: [{ label: "Walk-in cooler at or below 41°F", checklist: "Food Safety Audit", failures: 3 }],
    url: "https://checklists.pg1.test/dashboard",
    ...over,
  };
}

test("the daily report's subject carries the day, the rate and how many stores missed", () => {
  assert.equal(
    dailyReportSubject(report()),
    "Daily report — Monday, November 30, 2026 — 75% done, 2 stores missed checklists",
  );
  assert.equal(
    dailyReportSubject(report({ rate: null, stores: [] })),
    "Daily report — Monday, November 30, 2026 — nothing was due",
  );
});

test("the daily report lists only stores that missed something, worst first as given", () => {
  const { text, html } = buildDailyReportEmail(report());
  assert.match(text, /#4049 Hixson — 2 of 4 \(50%\), 2 missed · Rudy Rojas/);
  assert.match(text, /#4050 Ooltewah/);
  assert.doesNotMatch(text, /#4051 Brainerd/);
  assert.match(text, /1 store completed everything/);
  assert.match(text, /▼ down 5 pts on the same day last week/);
  assert.match(text, /7 open, 2 past due, 1 older than 14 days/);
  assert.match(text, /Walk-in cooler at or below 41°F \(Food Safety Audit\) — 3×/);
  // A status carries a word and a shape, not only a colour.
  assert.match(html, /● 50%/);
  assert.match(html, /◆ 75%/);
  assert.match(html, /Open the dashboard/);
});

test("a long list stops and points at the dashboard", () => {
  const stores = Array.from({ length: REPORT_STORE_LIMIT + 5 }, (_, i) => ({
    code: String(1000 + i),
    name: `Store ${i}`,
    manager: null,
    due: 2,
    done: 1,
    rate: 50,
  }));
  const { text } = buildDailyReportEmail(report({ stores }));
  assert.match(text, /…and 5 more on the dashboard/);
});

test("a day where every store finished says so", () => {
  const { html } = buildDailyReportEmail(
    report({ rate: 100, previousRate: 100, stores: [{ code: "1", name: "A", manager: null, due: 2, done: 2, rate: 100 }] }),
  );
  assert.match(html, /Every store completed everything it owed/);
});

test("report content is escaped", () => {
  const { html } = buildDailyReportEmail(
    report({ stores: [{ code: "1", name: "<script>x</script>", manager: null, due: 2, done: 0, rate: 0 }] }),
  );
  assert.ok(!html.includes("<script>x</script>"));
});

test("an assigned action says what, where, how urgent and by when", () => {
  const { subject, text, html } = buildActionAssignedEmail({
    orgName: "PG1 Restaurants",
    title: "Walk-in cooler — at or below 41°F",
    description: "Read 46°F at open.",
    storeCode: "4049",
    storeName: "Hixson",
    priority: "Critical",
    critical: true,
    due: "Tue, Dec 1, 2:00 PM",
    assigneeName: "Rudy Rojas",
    assignedBy: "Ana Lee",
    url: "https://checklists.pg1.test/actions/a1",
  });
  assert.equal(subject, "[CRITICAL] Action assigned — #4049 Hixson — Walk-in cooler — at or below 41°F");
  assert.match(text, /Assigned to Rudy Rojas by Ana Lee/);
  assert.match(text, /Priority: Critical · Due Tue, Dec 1, 2:00 PM/);
  assert.match(html, /Open the action/);
});

test("a poor close names the areas, who closed them and what the opener wrote", () => {
  const { subject, text } = buildCloseNeedsBetterEmail({
    orgName: "PG1 Restaurants",
    storeCode: "4049",
    storeName: "Hixson",
    closeDate: "Monday, November 30, 2026",
    ratedBy: "Rudy Rojas",
    areas: [
      { area: "Grill", note: "Flat-top not scraped", closedBy: "Sam Park" },
      { area: "Backroom", note: "Boxes on the floor", closedBy: null },
    ],
    url: null,
  });
  assert.equal(subject, "Close needs better — #4049 Hixson — Grill, Backroom");
  assert.match(text, /Grill — closed by Sam Park/);
  assert.match(text, /"Flat-top not scraped"/);
  assert.doesNotMatch(text, /See the store/);
});

test("the test email says where it came from", () => {
  const { subject, text } = buildTestEmail({
    orgName: "PG1 Restaurants",
    sentBy: "Ana Lee",
    from: '"PG1 Checklists" <checklists@pg1.test>',
    url: null,
  });
  assert.equal(subject, "Test email from PG1 Restaurants Checklists");
  assert.match(text, /checklists@pg1\.test/);
});

// --- the snapshot: the whole walk, as the old reports sent it -------------------

function row(over: Partial<SnapshotRow>): SnapshotRow {
  return {
    sectionTitle: "EXTERIOR & DINING AREA",
    sectionPosition: 1,
    position: 0,
    label: "Is the open sign on?",
    type: "PASS_FAIL",
    unit: null,
    critical: false,
    passed: true,
    naFlag: false,
    boolValue: true,
    numericValue: null,
    value: null,
    selected: [],
    note: null,
    photos: [],
    ...over,
  };
}

test("a snapshot puts the walk back in the order it was walked", () => {
  const sections = snapshotSections([
    row({ sectionTitle: "PRODUCT", sectionPosition: 3, position: 0, label: "Bread Quality and Quantity good?" }),
    row({ sectionPosition: 1, position: 1, label: "Is the open sign on?" }),
    row({ sectionTitle: "VISIT", sectionPosition: 0, position: 0, label: "Time in", type: "TEXT", value: "3:30pm", passed: null, boolValue: null }),
    row({ sectionPosition: 1, position: 0, label: "Is the exterior sign functional and in good repair?" }),
  ]);
  assert.deepEqual(
    sections.map((s) => [s.title, s.items.map((i) => i.label)]),
    [
      ["VISIT", ["Time in"]],
      ["EXTERIOR & DINING AREA", ["Is the exterior sign functional and in good repair?", "Is the open sign on?"]],
      ["PRODUCT", ["Bread Quality and Quantity good?"]],
    ],
  );
});

test("answers read the way the person tapped them", () => {
  const [section] = snapshotSections([
    row({ position: 0, label: "Is the open sign on?", boolValue: true, passed: true }),
    row({ position: 1, label: "Production Pro Chart Filled Out", boolValue: false, passed: false }),
    row({ position: 2, label: "Walk-in at or below 41°F", type: "TEMPERATURE", numericValue: 46, unit: "°F", passed: false, boolValue: null }),
    row({ position: 3, label: "Time out", type: "TEXT", value: "6:10pm", passed: null, boolValue: null }),
    row({ position: 4, label: "Grill area", naFlag: true, passed: null, boolValue: null }),
    row({ position: 5, label: "Photo of dining area", type: "PHOTO", passed: null, boolValue: null, photos: [{ src: "https://blob.test/a.jpg", alt: "a" }] }),
    row({ position: 6, label: "Trash taken out", type: "CHECKBOX", boolValue: true, passed: true }),
  ]);
  assert.deepEqual(
    section.items.map((i) => [i.answer, i.tone]),
    [
      ["Yes", "pass"],
      ["Fail", "fail"],
      ["46 °F", "fail"],
      ["6:10pm", "value"],
      ["N/A", "na"],
      ["", "none"],
      ["Done", "pass"],
    ],
  );
});

test("the snapshot email carries every section, answer and photo", () => {
  const sections = snapshotSections([
    row({ position: 0, label: "Is the open sign on?", photos: [{ src: "https://blob.test/open.jpg", alt: "Open sign" }, { src: "cid:photo-2@checklists", alt: "Door" }] }),
    row({ position: 1, label: "Restrooms Clean and Stocked?", boolValue: false, passed: false, note: "Paper towels out" }),
  ]);
  const { html, text } = buildSubmissionEmail(
    input({
      sections,
      submittedAt: "December 1, 2026 6:10 PM (EST)",
      logoUrl: "https://checklists.pg1.test/brand-logo.png",
      notes: "Very proud of the team!",
    }),
  );
  assert.match(html, /Submission Details/);
  assert.match(html, /EXTERIOR &amp; DINING AREA/);
  assert.match(html, /Submitted December 1, 2026 6:10 PM \(EST\)/);
  assert.match(html, /src="https:\/\/blob\.test\/open\.jpg"/);
  assert.match(html, /src="cid:photo-2@checklists"/);
  assert.match(html, /src="https:\/\/checklists\.pg1\.test\/brand-logo\.png"/);
  // A failure carries a word and a shape, not only a colour.
  assert.match(html, /✕ No/);
  assert.match(html, /Paper towels out/);
  assert.match(html, /Very proud of the team!/);
  assert.match(html, /View in the app/);
  assert.match(text, /EXTERIOR & DINING AREA\n  Is the open sign on\? — Yes/);
  assert.match(text, /Restrooms Clean and Stocked\? — ✕ No/);
});

test("what failed is listed before the whole walk", () => {
  const { html } = buildSubmissionEmail(input({ sections: snapshotSections([row({})]) }));
  assert.ok(html.indexOf("Needs attention") < html.indexOf("Submission Details"));
});

test("photos too many to carry are counted, not dropped silently", () => {
  const { html, text } = buildSubmissionEmail(input({ sections: [], photosLeftOut: 3 }));
  assert.match(html, /3 more photos are in the app/);
  assert.match(text, /3 more photos are in the app/);
});

test("a snapshot escapes everything a store typed", () => {
  const { html } = buildSubmissionEmail(
    input({
      sections: snapshotSections([
        row({ label: "Notes", type: "TEXT", value: "<script>x</script>", passed: null, boolValue: null, note: '<img src=x onerror="1">' }),
      ]),
      notes: "<b>bold</b>",
    }),
  );
  assert.ok(!html.includes("<script>x</script>"));
  assert.ok(!html.includes("<img src=x"));
  assert.ok(!html.includes("<b>bold</b>"));
});

test("a 230-question audit stays under the size Gmail clips at", () => {
  const rows: SnapshotRow[] = Array.from({ length: 230 }, (_, i) =>
    row({
      sectionTitle: `SECTION ${Math.floor(i / 7)}`,
      sectionPosition: Math.floor(i / 7),
      position: i,
      label: `Is the equipment in area ${i} clean, in good repair and working as it should?`,
    }),
  );
  const { html } = buildSubmissionEmail(input({ sections: snapshotSections(rows) }));
  // Gmail shows "[Message clipped]" past 102 KB of HTML.
  assert.ok(Buffer.byteLength(html) < 100_000, `${Buffer.byteLength(html)} bytes`);
});

test("what someone typed keeps its line breaks", () => {
  const { html } = buildSubmissionEmail(
    input({
      sections: snapshotSections([
        row({ label: "Summary", type: "TEXT", value: "- Chart not filled out.\n\nOverall very clean.", passed: null, boolValue: null }),
      ]),
    }),
  );
  assert.match(html, /- Chart not filled out\.<br><br>Overall very clean\./);
});
