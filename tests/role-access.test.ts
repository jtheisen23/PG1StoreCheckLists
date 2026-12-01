import { test } from "node:test";
import assert from "node:assert/strict";
import { Role } from "@prisma/client";

import {
  canAssignActions,
  canManageEmail,
  canManageLocations,
  canManageTemplates,
  canManageUsers,
  canSeeDashboard,
  roleChangeProblem,
  canVerifyActions,
  isLeader,
} from "../src/lib/role-access";

const EVERY_ROLE = Object.values(Role);
const NOT_ADMIN = EVERY_ROLE.filter((role) => role !== Role.ADMIN);

function as(role: Role) {
  return { role };
}

test("every role in the schema is covered by these tests", () => {
  // A role added to the schema without a decision here would otherwise slip
  // through with whatever the fallback happens to be.
  assert.deepEqual(
    [...EVERY_ROLE].sort(),
    [
      "ADMIN",
      "DIRECTOR_OF_OPS",
      "DISTRICT",
      "GM",
      "MANAGER",
      "OPERATOR",
      "PRESIDENT",
      "REGIONAL",
      "STAFF",
      "VICE_PRESIDENT",
    ],
  );
});

test("only an administrator can change or delete a checklist", () => {
  assert.equal(canManageTemplates(as(Role.ADMIN)), true);
  for (const role of NOT_ADMIN) {
    assert.equal(
      canManageTemplates(as(role)),
      false,
      `${role} must not be able to manage checklists`,
    );
  }
});

test("only an administrator can connect email or decide who is emailed", () => {
  assert.equal(canManageEmail(as(Role.ADMIN)), true);
  for (const role of NOT_ADMIN) {
    assert.equal(canManageEmail(as(role)), false, `${role} must not manage email`);
  }
});

test("an administrator changes other people's roles, never their own", () => {
  const admin = { id: "a1", role: Role.ADMIN };
  const otherAdmin = { id: "a2", role: Role.ADMIN };
  const gm = { id: "g1", role: Role.GM };

  assert.equal(roleChangeProblem(admin, gm, Role.OPERATOR), null);
  assert.equal(roleChangeProblem(admin, gm, Role.ADMIN), null);
  // Another administrator can demote one; you cannot demote yourself.
  assert.equal(roleChangeProblem(admin, otherAdmin, Role.GM), null);
  assert.match(roleChangeProblem(admin, admin, Role.GM)!, /can't change your own role/);
  // Saving your own access with your role unchanged is fine.
  assert.equal(roleChangeProblem(admin, admin, Role.ADMIN), null);

  for (const role of NOT_ADMIN) {
    assert.match(
      roleChangeProblem({ id: "x", role }, gm, Role.MANAGER)!,
      /Administrator access/,
      `${role} must not change anyone's role`,
    );
    // Least of all their own.
    assert.notEqual(roleChangeProblem({ id: "x", role }, { id: "x", role }, Role.ADMIN), null);
  }
});

test("seniority is not system administration", () => {
  // The roles somebody will eventually be tempted to widen. A president sees
  // the whole company and still cannot change what a store is asked to do.
  for (const role of [
    Role.PRESIDENT,
    Role.VICE_PRESIDENT,
    Role.DIRECTOR_OF_OPS,
    Role.REGIONAL,
    Role.DISTRICT,
  ]) {
    assert.equal(canManageTemplates(as(role)), false, `${role} must not manage checklists`);
    assert.equal(canManageUsers(as(role)), false, `${role} must not manage people`);
    assert.equal(canManageLocations(as(role)), false, `${role} must not manage stores`);
  }
});

test("company officers look across the fleet; an operator runs stores", () => {
  for (const role of [Role.PRESIDENT, Role.VICE_PRESIDENT, Role.DIRECTOR_OF_OPS]) {
    assert.equal(isLeader(as(role)), true, `${role} should be leadership`);
  }
  // An Operator answers for their own stores, so they get the scored rollup,
  // but the org-wide Activity log is an oversight view they are not part of.
  assert.equal(isLeader(as(Role.OPERATOR)), false);
  assert.equal(canSeeDashboard(as(Role.OPERATOR)), true);
});

test("the dashboard reaches store leadership, and stops at shift manager", () => {
  for (const role of [Role.PRESIDENT, Role.DIRECTOR_OF_OPS, Role.OPERATOR, Role.GM]) {
    assert.equal(canSeeDashboard(as(role)), true, `${role} should see the dashboard`);
  }
  assert.equal(canSeeDashboard(as(Role.MANAGER)), false);
  assert.equal(canSeeDashboard(as(Role.STAFF)), false);
});

test("only an administrator can manage people or stores", () => {
  for (const role of NOT_ADMIN) {
    assert.equal(canManageUsers(as(role)), false, `${role} must not manage users`);
    assert.equal(canManageLocations(as(role)), false, `${role} must not manage stores`);
  }
  assert.equal(canManageUsers(as(Role.ADMIN)), true);
  assert.equal(canManageLocations(as(Role.ADMIN)), true);
});

test("assigning work reaches down to shift managers, but not to staff", () => {
  for (const role of EVERY_ROLE.filter((r) => r !== Role.STAFF)) {
    assert.equal(canAssignActions(as(role)), true, `${role} should assign actions`);
  }
  assert.equal(canAssignActions(as(Role.STAFF)), false);
});

test("verifying a resolved action stops at general manager", () => {
  for (const role of [
    Role.ADMIN,
    Role.PRESIDENT,
    Role.VICE_PRESIDENT,
    Role.DIRECTOR_OF_OPS,
    Role.REGIONAL,
    Role.DISTRICT,
    Role.OPERATOR,
    Role.GM,
  ]) {
    assert.equal(canVerifyActions(as(role)), true, `${role} should verify actions`);
  }
  // A shift manager resolving their own finding must not also sign it off.
  assert.equal(canVerifyActions(as(Role.MANAGER)), false);
  assert.equal(canVerifyActions(as(Role.STAFF)), false);
});

test("leadership is the three multi-store roles", () => {
  assert.deepEqual(
    EVERY_ROLE.filter((role) => isLeader(as(role))).sort(),
    ["ADMIN", "DIRECTOR_OF_OPS", "DISTRICT", "PRESIDENT", "REGIONAL", "VICE_PRESIDENT"],
  );
});
