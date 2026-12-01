import { test } from "node:test";
import assert from "node:assert/strict";

import { open, seal } from "../src/lib/secret-box";

const SECRET = "a-test-secret-that-is-at-least-32-characters-long";

test("what is sealed opens with the same secret and purpose", () => {
  const sealed = seal("abcdefghijklmnop", SECRET, "email-account");
  assert.equal(open(sealed, SECRET, "email-account"), "abcdefghijklmnop");
});

test("the stored value does not contain the password", () => {
  const sealed = seal("abcdefghijklmnop", SECRET, "email-account");
  assert.ok(!sealed.includes("abcdefghijklmnop"));
  assert.match(sealed, /^v1:/);
});

test("two seals of the same password differ", () => {
  assert.notEqual(seal("same", SECRET, "p"), seal("same", SECRET, "p"));
});

test("a changed secret reads as nothing rather than throwing", () => {
  const sealed = seal("abcdefghijklmnop", SECRET, "email-account");
  assert.equal(open(sealed, `${SECRET}-rotated`, "email-account"), null);
});

test("a value sealed for one purpose does not open for another", () => {
  const sealed = seal("abcdefghijklmnop", SECRET, "email-account");
  assert.equal(open(sealed, SECRET, "something-else"), null);
});

test("tampering is caught", () => {
  const sealed = seal("abcdefghijklmnop", SECRET, "email-account");
  const body = Buffer.from(sealed.slice(3), "base64");
  body[body.length - 1] ^= 1;
  assert.equal(open(`v1:${body.toString("base64")}`, SECRET, "email-account"), null);
  assert.equal(open("garbage", SECRET, "email-account"), null);
  assert.equal(open("v1:", SECRET, "email-account"), null);
});
