import { test } from "node:test";
import assert from "node:assert/strict";
import { Role } from "@prisma/client";

import {
  TRIGGERS,
  TRIGGER_ORDER,
  coversPlace,
  describeRecipients,
  isTrigger,
  mergeRecipients,
  placesCoveredBy,
  recipientsFor,
  ruleMatchesWalk,
  type Person,
  type Place,
} from "../src/lib/email-rules";
import { ROLE_LABELS } from "../src/lib/role-labels";

const store: Place = { id: "s1", districtId: "d1", regionId: "r1" };
const elsewhere: Place = { id: "s9", districtId: "d9", regionId: "r9" };

function person(email: string, role: Role, scopes: Partial<Person["scopes"][number]>[] = []): Person {
  return {
    email,
    role,
    scopes: scopes.map((scope) => ({ level: "LOCATION", locationId: null, districtId: null, regionId: null, ...scope })),
  };
}

const gm = person("gm@pg1.test", Role.GM, [{ level: "LOCATION", locationId: "s1" }]);
const otherGm = person("gm9@pg1.test", Role.GM, [{ level: "LOCATION", locationId: "s9" }]);
const director = person("do@pg1.test", Role.DIRECTOR_OF_OPS, [{ level: "DISTRICT", districtId: "d1" }]);
const vp = person("vp@pg1.test", Role.VICE_PRESIDENT, [{ level: "REGION", regionId: "r1" }]);
const president = person("pres@pg1.test", Role.PRESIDENT, [{ level: "ORG" }]);
const admin = person("admin@pg1.test", Role.ADMIN);
const people = [gm, otherGm, director, vp, president, admin];

test("every trigger in the schema has words for the editor", () => {
  assert.deepEqual(
    [...TRIGGER_ORDER].sort(),
    ["ACTION_ASSIGNED", "CHECKLIST_COMPLETED", "CHECKLIST_FAILED", "CLOSE_NEEDS_BETTER", "CRITICAL_FAILURE", "DAILY_REPORT"],
  );
  for (const trigger of TRIGGER_ORDER) {
    assert.ok(TRIGGERS[trigger].label && TRIGGERS[trigger].description, trigger);
  }
  assert.equal(isTrigger("DAILY_REPORT"), true);
  assert.equal(isTrigger("SOMETHING_ELSE"), false);
});

test("a person covers a store through any scope that reaches it", () => {
  assert.equal(coversPlace(gm, store), true);
  assert.equal(coversPlace(otherGm, store), false);
  assert.equal(coversPlace(director, store), true);
  assert.equal(coversPlace(vp, store), true);
  assert.equal(coversPlace(president, store), true);
  // An administrator holds the whole company by being one, as in access —
  // a Config Admin too, though they cannot change who is emailed.
  assert.equal(coversPlace(admin, elsewhere), true);
  assert.equal(coversPlace(person("config@pg1.test", Role.CONFIG_ADMIN), elsewhere), true);
  // Somebody holding nothing covers nothing.
  assert.equal(coversPlace(person("new@pg1.test", Role.DIRECTOR_OF_OPS), store), false);
});

test("a role means the people in it who cover the store involved", () => {
  const to = recipientsFor({ roles: [Role.GM, Role.DIRECTOR_OF_OPS], emails: [] }, people, store);
  assert.deepEqual(to.sort(), ["do@pg1.test", "gm@pg1.test"]);
});

test("fixed addresses are told about every store, once each", () => {
  const to = recipientsFor({ roles: [Role.GM], emails: ["Ops@PG1.test", "gm@pg1.test"] }, people, elsewhere);
  assert.deepEqual(to.sort(), ["gm9@pg1.test", "gm@pg1.test", "ops@pg1.test"]);
});

test("merging recipients ignores case and blanks", () => {
  assert.deepEqual(mergeRecipients(["A@x.com", " "], ["a@x.com", "b@x.com"]), ["a@x.com", "b@x.com"]);
});

test("a report covers the stores the person would see signed in", () => {
  assert.deepEqual(placesCoveredBy(director, [store, elsewhere]).map((p) => p.id), ["s1"]);
  assert.deepEqual(placesCoveredBy(president, [store, elsewhere]).map((p) => p.id), ["s1", "s9"]);
});

test("which walks set off which rules", () => {
  const passed = { templateId: "t1", passed: true, criticalFailure: false };
  const failed = { templateId: "t1", passed: false, criticalFailure: false };
  const critical = { templateId: "t1", passed: false, criticalFailure: true };
  const rule = (trigger: "CHECKLIST_COMPLETED" | "CHECKLIST_FAILED" | "CRITICAL_FAILURE", templateIds: string[] = []) => ({
    trigger,
    templateIds,
  });

  assert.equal(ruleMatchesWalk(rule("CHECKLIST_COMPLETED"), passed), true);
  assert.equal(ruleMatchesWalk(rule("CHECKLIST_FAILED"), passed), false);
  assert.equal(ruleMatchesWalk(rule("CHECKLIST_FAILED"), failed), true);
  // A critical failure is a failure too, even if the score cleared the bar.
  assert.equal(ruleMatchesWalk(rule("CHECKLIST_FAILED"), { ...critical, passed: true }), true);
  assert.equal(ruleMatchesWalk(rule("CRITICAL_FAILURE"), failed), false);
  assert.equal(ruleMatchesWalk(rule("CRITICAL_FAILURE"), critical), true);
  // Limited to chosen checklists.
  assert.equal(ruleMatchesWalk(rule("CHECKLIST_COMPLETED", ["t2"]), passed), false);
  assert.equal(ruleMatchesWalk(rule("CHECKLIST_COMPLETED", ["t1", "t2"]), passed), true);
  // Other triggers never match a walk.
  assert.equal(ruleMatchesWalk({ trigger: "DAILY_REPORT", templateIds: [] }, critical), false);
});

test("a rule describes who it reaches in one line", () => {
  assert.equal(
    describeRecipients({ trigger: "CRITICAL_FAILURE", roles: [Role.GM, Role.DIRECTOR_OF_OPS], emails: ["ops@pg1.test"], toAssignee: false }, ROLE_LABELS),
    "the store's General Manager or Director of Operations and ops@pg1.test",
  );
  assert.equal(
    describeRecipients({ trigger: "DAILY_REPORT", roles: [Role.DIRECTOR_OF_OPS], emails: [], toAssignee: false }, ROLE_LABELS),
    "each Director of Operations, for their own stores",
  );
  assert.equal(
    describeRecipients({ trigger: "ACTION_ASSIGNED", roles: [], emails: [], toAssignee: true }, ROLE_LABELS),
    "the person it is assigned to",
  );
  assert.equal(describeRecipients({ trigger: "CHECKLIST_COMPLETED", roles: [], emails: [], toAssignee: false }, ROLE_LABELS), "Nobody yet");
});
