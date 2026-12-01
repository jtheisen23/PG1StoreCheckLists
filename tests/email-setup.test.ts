import { test } from "node:test";
import assert from "node:assert/strict";

import {
  appPasswordProblem,
  explainSendError,
  normalizeAppPassword,
  senderAddressProblem,
} from "../src/lib/email-setup";

test("an App Password pasted with Google's spaces is accepted", () => {
  assert.equal(normalizeAppPassword("abcd efgh ijkl mnop"), "abcdefghijklmnop");
  assert.equal(appPasswordProblem(" abcd efgh ijkl mnop "), null);
});

test("an ordinary password is turned away before Google sees it", () => {
  assert.match(appPasswordProblem("Summer2026!")!, /16/);
  assert.match(appPasswordProblem("")!, /Paste/);
});

test("the sender must be a whole address", () => {
  assert.equal(senderAddressProblem("checklists@pg1restaurants.com"), null);
  assert.match(senderAddressProblem("checklists")!, /not a complete email address/);
  assert.match(senderAddressProblem("  ")!, /Enter/);
});

test("Google refusing the password says what to check", () => {
  const message = explainSendError(
    "Invalid login: 535-5.7.8 Username and Password not accepted. For more information, go to https://support.google.com/mail/?p=BadCredentials",
  );
  assert.match(message, /did not accept that address and App Password/);
  assert.match(message, /admin/);
});

test("the account password instead of an App Password is named as such", () => {
  assert.match(
    explainSendError("534-5.7.9 Application-specific password required."),
    /App Password, not the account's normal password/,
  );
});

test("the daily limit and an unreachable server read as what they are", () => {
  assert.match(explainSendError("550 5.4.5 Daily user sending limit exceeded."), /daily sending limit/);
  assert.match(explainSendError("connect ETIMEDOUT 142.250.1.1:465"), /Could not reach the mail server/);
});

test("anything else is passed through rather than swallowed", () => {
  assert.equal(explainSendError("451 Something odd"), "451 Something odd");
  assert.match(explainSendError(""), /without saying why/);
});
