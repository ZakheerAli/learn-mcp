import assert from "node:assert/strict";
import { test } from "node:test";
import { hashPassword as originalHash, verifyPassword as originalVerify } from "better-auth/crypto";
import { hashPassword, verifyPassword } from "../src/password.ts";

test("Worker passwords are compatible with existing Better Auth accounts", async () => {
  const password = "Stockroom sample K";
  const existing = await originalHash(password);
  const current = await hashPassword(password);
  assert(await verifyPassword({ hash: existing, password }));
  assert(await originalVerify({ hash: current, password }));
  assert.equal(await verifyPassword({ hash: current, password: "different" }), false);
  assert.equal(await verifyPassword({ hash: "bad", password }), false);
});
