import { test } from "node:test";
import assert from "node:assert/strict";
import { Role } from "@prisma/client";

import {
  canAssignActions,
  canGrantRole,
  canManageEmail,
  canManageLocations,
  canManageTemplates,
  canManageUsers,
  canSeeDashboard,
  grantableRoles,
  isAdministrator,
  personChangeProblem,
  roleChangeProblem,
  canVerifyActions,
  isLeader,
} from "../src/lib/role-access";

const EVERY_ROLE = Object.values(Role);
const ADMINISTRATORS: Role[] = [Role.ADMIN, Role.CONFIG_ADMIN];
const NOT_ADMIN = EVERY_ROLE.filter((role) => !ADMINISTRATORS.includes(role));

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
      "CONFIG_ADMIN",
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

test("only an administrator, of either kind, can change or delete a checklist", () => {
  for (const role of ADMINISTRATORS) {
    assert.equal(canManageTemplates(as(role)), true, `${role} should manage checklists`);
  }
  for (const role of NOT_ADMIN) {
    assert.equal(
      canManageTemplates(as(role)),
      false,
      `${role} must not be able to manage checklists`,
    );
  }
});

test("only a full administrator can connect email or decide who is emailed", () => {
  assert.equal(canManageEmail(as(Role.ADMIN)), true);
  // The one thing in Admin a Config Admin cannot reach.
  assert.equal(canManageEmail(as(Role.CONFIG_ADMIN)), false);
  for (const role of NOT_ADMIN) {
    assert.equal(canManageEmail(as(role)), false, `${role} must not manage email`);
  }
});

test("a config admin runs everything in Admin except Email", () => {
  const config = as(Role.CONFIG_ADMIN);
  assert.equal(isAdministrator(config), true);
  assert.equal(canManageTemplates(config), true);
  assert.equal(canManageUsers(config), true);
  assert.equal(canManageLocations(config), true);
  assert.equal(canManageEmail(config), false);
  // Org-wide like an administrator: the activity log, the rollups, sign-off.
  assert.equal(isLeader(config), true);
  assert.equal(canSeeDashboard(config), true);
  assert.equal(canVerifyActions(config), true);
});

test("a config admin cannot get round the Email lock through People", () => {
  const config = { id: "c1", role: Role.CONFIG_ADMIN };
  const otherConfig = { id: "c2", role: Role.CONFIG_ADMIN };
  const admin = { id: "a1", role: Role.ADMIN };
  const gm = { id: "g1", role: Role.GM };

  // Making an Administrator — adding one, or promoting anyone — is the obvious way round.
  assert.equal(canGrantRole(config, Role.ADMIN), false);
  assert.equal(grantableRoles(config, EVERY_ROLE).includes(Role.ADMIN), false);
  assert.match(roleChangeProblem(config, gm, Role.ADMIN)!, /Only an Administrator can make/);
  assert.match(roleChangeProblem(config, otherConfig, Role.ADMIN)!, /Only an Administrator can make/);

  // Setting an Administrator's password is the other: their account is off limits entirely.
  assert.match(personChangeProblem(config, admin)!, /Only an Administrator can change an Administrator/);
  assert.match(roleChangeProblem(config, admin, Role.ADMIN)!, /Only an Administrator can change an Administrator/);
  assert.notEqual(roleChangeProblem(config, admin, Role.GM), null);

  // Everybody else is theirs to manage, other config admins included.
  assert.equal(personChangeProblem(config, gm), null);
  assert.equal(personChangeProblem(config, otherConfig), null);
  assert.equal(roleChangeProblem(config, gm, Role.CONFIG_ADMIN), null);
  assert.equal(roleChangeProblem(config, otherConfig, Role.GM), null);
  assert.deepEqual(
    grantableRoles(config, EVERY_ROLE),
    EVERY_ROLE.filter((role) => role !== Role.ADMIN),
  );
  // And, like anyone, not their own role.
  assert.match(roleChangeProblem(config, config, Role.GM)!, /can't change your own role/);
  assert.equal(personChangeProblem(config, config), null);
});

test("an administrator can grant every role and change every account", () => {
  const admin = { id: "a1", role: Role.ADMIN };
  assert.deepEqual(grantableRoles(admin, EVERY_ROLE), EVERY_ROLE);
  for (const role of EVERY_ROLE) {
    assert.equal(personChangeProblem(admin, { role }), null, `an administrator should manage a ${role}`);
  }
  assert.equal(roleChangeProblem(admin, { id: "c1", role: Role.CONFIG_ADMIN }, Role.ADMIN), null);
});

test("nobody outside the administrators hands out any role", () => {
  for (const role of NOT_ADMIN) {
    assert.deepEqual(grantableRoles(as(role), EVERY_ROLE), [], `${role} must not grant roles`);
    assert.match(personChangeProblem(as(role), as(Role.STAFF))!, /Administrator access/);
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

test("only an administrator, of either kind, can manage people or stores", () => {
  for (const role of NOT_ADMIN) {
    assert.equal(canManageUsers(as(role)), false, `${role} must not manage users`);
    assert.equal(canManageLocations(as(role)), false, `${role} must not manage stores`);
  }
  for (const role of ADMINISTRATORS) {
    assert.equal(canManageUsers(as(role)), true, `${role} should manage users`);
    assert.equal(canManageLocations(as(role)), true, `${role} should manage stores`);
  }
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
    Role.CONFIG_ADMIN,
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

test("leadership is the administrators and the multi-store roles", () => {
  assert.deepEqual(
    EVERY_ROLE.filter((role) => isLeader(as(role))).sort(),
    ["ADMIN", "CONFIG_ADMIN", "DIRECTOR_OF_OPS", "DISTRICT", "PRESIDENT", "REGIONAL", "VICE_PRESIDENT"],
  );
});

test("the administrators are exactly the two admin roles", () => {
  assert.deepEqual(EVERY_ROLE.filter((role) => isAdministrator(as(role))).sort(), ["ADMIN", "CONFIG_ADMIN"]);
});
