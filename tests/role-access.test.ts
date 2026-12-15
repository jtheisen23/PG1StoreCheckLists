import { test } from "node:test";
import assert from "node:assert/strict";
import { Role, UserRights } from "@prisma/client";

import {
  RIGHTS_ORDER,
  canAssignActions,
  canGrantRights,
  canManageBranding,
  canManageEmailAccount,
  canManageEmailRules,
  canManageLocations,
  canManageTemplates,
  canManageUsers,
  canSeeDashboard,
  grantableRights,
  isAdministrator,
  personChangeProblem,
  rightsChangeProblem,
  canVerifyActions,
  isLeader,
} from "../src/lib/role-access";

const EVERY_ROLE = Object.values(Role);
const EVERY_RIGHTS = Object.values(UserRights);
const ADMINISTRATORS: UserRights[] = [UserRights.ADMIN, UserRights.CONFIG_ADMIN];

/** Somebody with a job and no rights: what almost everybody is. */
function as(role: Role, rights: UserRights = UserRights.EMPLOYEE) {
  return { role, rights };
}

/** Every combination of job and rights, so no pairing slips through. */
const EVERYONE = EVERY_ROLE.flatMap((role) => EVERY_RIGHTS.map((rights) => as(role, rights)));

test("every role in the schema is covered by these tests", () => {
  // A role added to the schema without a decision here would otherwise slip
  // through with whatever the fallback happens to be.
  assert.deepEqual(
    [...EVERY_ROLE].sort(),
    [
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

test("every level of user rights is covered, and offered least first", () => {
  assert.deepEqual([...EVERY_RIGHTS].sort(), ["ADMIN", "CONFIG_ADMIN", "EMPLOYEE"]);
  assert.deepEqual(RIGHTS_ORDER, ["EMPLOYEE", "CONFIG_ADMIN", "ADMIN"]);
});

test("a job title never makes anyone an administrator; only rights do", () => {
  for (const person of EVERYONE) {
    const expected = ADMINISTRATORS.includes(person.rights);
    const who = `${person.role} with ${person.rights}`;
    assert.equal(isAdministrator(person), expected, who);
    assert.equal(canManageTemplates(person), expected, `${who}: checklists`);
    assert.equal(canManageUsers(person), expected, `${who}: people`);
    assert.equal(canManageLocations(person), expected, `${who}: stores`);
  }
});

test("either kind of administrator decides who is emailed; no job title does", () => {
  for (const person of EVERYONE) {
    assert.equal(
      canManageEmailRules(person),
      ADMINISTRATORS.includes(person.rights),
      `${person.role} with ${person.rights}`,
    );
  }
});

test("only a full administrator changes the sending account or the branding", () => {
  for (const person of EVERYONE) {
    const who = `${person.role} with ${person.rights}`;
    assert.equal(canManageEmailAccount(person), person.rights === UserRights.ADMIN, `${who}: sending account`);
    assert.equal(canManageBranding(person), person.rights === UserRights.ADMIN, `${who}: branding`);
  }
});

test("seniority is not system administration", () => {
  // The roles somebody will eventually be tempted to widen. A president sees
  // the whole company and still cannot change what a store is asked to do —
  // unless somebody gives them the rights.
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

test("a vice president with config rights edits checklists and stays a vice president", () => {
  const vp = as(Role.VICE_PRESIDENT, UserRights.CONFIG_ADMIN);
  assert.equal(canManageTemplates(vp), true);
  assert.equal(canManageUsers(vp), true);
  assert.equal(canManageLocations(vp), true);
  assert.equal(canManageEmailRules(vp), true);
  assert.equal(canManageEmailAccount(vp), false);
  assert.equal(canManageBranding(vp), false);
  assert.equal(isLeader(vp), true);
  assert.equal(canSeeDashboard(vp), true);
  assert.equal(canVerifyActions(vp), true);
});

test("administrator rights bring the leadership views, whatever the job", () => {
  // Whoever changes what the stores are asked to do answers for the log of
  // it — a Team Member who administers the system included.
  for (const rights of ADMINISTRATORS) {
    for (const role of EVERY_ROLE) {
      const person = as(role, rights);
      assert.equal(isLeader(person), true, `${role} with ${rights} should be leadership`);
      assert.equal(canSeeDashboard(person), true, `${role} with ${rights} should see the dashboard`);
      assert.equal(canAssignActions(person), true, `${role} with ${rights} should assign actions`);
      assert.equal(canVerifyActions(person), true, `${role} with ${rights} should verify actions`);
    }
  }
});

test("a config admin cannot get round the sending account and branding lock through People", () => {
  const config = { id: "c1", ...as(Role.VICE_PRESIDENT, UserRights.CONFIG_ADMIN) };
  const otherConfig = { id: "c2", ...as(Role.GM, UserRights.CONFIG_ADMIN) };
  const admin = { id: "a1", ...as(Role.STAFF, UserRights.ADMIN) };
  const gm = { id: "g1", ...as(Role.GM) };

  // Making an Administrator — adding one, or promoting anyone — is the obvious way round.
  assert.equal(canGrantRights(config, UserRights.ADMIN), false);
  assert.deepEqual(grantableRights(config), [UserRights.EMPLOYEE, UserRights.CONFIG_ADMIN]);
  assert.match(rightsChangeProblem(config, gm, UserRights.ADMIN)!, /Only an Administrator can make/);
  assert.match(rightsChangeProblem(config, otherConfig, UserRights.ADMIN)!, /Only an Administrator can make/);

  // Setting an Administrator's password is the other: their account is off
  // limits entirely, job title included.
  assert.match(personChangeProblem(config, admin)!, /Only an Administrator can change an Administrator/);
  assert.match(
    rightsChangeProblem(config, admin, UserRights.ADMIN)!,
    /Only an Administrator can change an Administrator/,
  );
  assert.notEqual(rightsChangeProblem(config, admin, UserRights.EMPLOYEE), null);

  // Everybody else is theirs to manage, other config admins included.
  assert.equal(personChangeProblem(config, gm), null);
  assert.equal(personChangeProblem(config, otherConfig), null);
  assert.equal(rightsChangeProblem(config, gm, UserRights.CONFIG_ADMIN), null);
  assert.equal(rightsChangeProblem(config, otherConfig, UserRights.EMPLOYEE), null);
  // And, like anyone, not their own rights — though their own job and stores are fine.
  assert.match(rightsChangeProblem(config, config, UserRights.EMPLOYEE)!, /can't change your own user rights/);
  assert.equal(personChangeProblem(config, config), null);
});

test("an administrator can grant every level of rights and change every account", () => {
  const admin = { id: "a1", ...as(Role.STAFF, UserRights.ADMIN) };
  assert.deepEqual(grantableRights(admin), RIGHTS_ORDER);
  for (const person of EVERYONE) {
    assert.equal(
      personChangeProblem(admin, person),
      null,
      `an administrator should manage a ${person.role} with ${person.rights}`,
    );
  }
  assert.equal(
    rightsChangeProblem(admin, { id: "c1", ...as(Role.GM, UserRights.CONFIG_ADMIN) }, UserRights.ADMIN),
    null,
  );
});

test("nobody without administrator rights hands out rights or changes an account", () => {
  for (const role of EVERY_ROLE) {
    const employee = as(role);
    assert.deepEqual(grantableRights(employee), [], `${role} must not grant rights`);
    assert.match(personChangeProblem(employee, as(Role.STAFF))!, /Administrator access/);
  }
});

test("an administrator changes other people's rights, never their own", () => {
  const admin = { id: "a1", ...as(Role.PRESIDENT, UserRights.ADMIN) };
  const otherAdmin = { id: "a2", ...as(Role.STAFF, UserRights.ADMIN) };
  const gm = { id: "g1", ...as(Role.GM) };

  assert.equal(rightsChangeProblem(admin, gm, UserRights.CONFIG_ADMIN), null);
  assert.equal(rightsChangeProblem(admin, gm, UserRights.ADMIN), null);
  // Another administrator can take an administrator's rights away; you cannot take your own.
  assert.equal(rightsChangeProblem(admin, otherAdmin, UserRights.EMPLOYEE), null);
  assert.match(rightsChangeProblem(admin, admin, UserRights.EMPLOYEE)!, /can't change your own user rights/);
  assert.match(rightsChangeProblem(admin, admin, UserRights.CONFIG_ADMIN)!, /can't change your own user rights/);
  // Saving your own access with your rights unchanged is fine.
  assert.equal(rightsChangeProblem(admin, admin, UserRights.ADMIN), null);

  for (const role of EVERY_ROLE) {
    const employee = { id: "x", ...as(role) };
    assert.match(
      rightsChangeProblem(employee, gm, UserRights.EMPLOYEE)!,
      /Administrator access/,
      `${role} must not change anyone's rights`,
    );
    // Least of all their own.
    assert.notEqual(rightsChangeProblem(employee, employee, UserRights.ADMIN), null);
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

test("assigning work reaches down to shift managers, but not to staff", () => {
  for (const role of EVERY_ROLE.filter((r) => r !== Role.STAFF)) {
    assert.equal(canAssignActions(as(role)), true, `${role} should assign actions`);
  }
  assert.equal(canAssignActions(as(Role.STAFF)), false);
});

test("verifying a resolved action stops at general manager", () => {
  for (const role of [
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

test("leadership by job is the multi-store roles", () => {
  assert.deepEqual(
    EVERY_ROLE.filter((role) => isLeader(as(role))).sort(),
    ["DIRECTOR_OF_OPS", "DISTRICT", "PRESIDENT", "REGIONAL", "VICE_PRESIDENT"],
  );
});

test("the administrators are exactly the two admin rights", () => {
  assert.deepEqual(
    EVERY_RIGHTS.filter((rights) => isAdministrator({ rights })).sort(),
    ["ADMIN", "CONFIG_ADMIN"],
  );
});
