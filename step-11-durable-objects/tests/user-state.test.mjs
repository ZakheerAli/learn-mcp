import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { build } from "esbuild";

const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL("../src/user-state.ts", import.meta.url))],
  bundle: true, platform: "node", format: "esm", write: false,
  plugins: [{
    name: "durable-object-test-base",
    setup(builder) {
      builder.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: "workers", namespace: "test" }));
      builder.onLoad({ filter: /.*/, namespace: "test" }, () => ({
        contents: "export class DurableObject { constructor(ctx) { this.ctx = ctx; } }",
      }));
    },
  }],
});
const { UserState, userStateName } = await import(
  "data:text/javascript;base64," + Buffer.from(outputFiles[0].text).toString("base64")
);

function state() {
  const values = new Map();
  let tail = Promise.resolve();
  const storage = {
    get: async key => structuredClone(values.get(key)),
    put: async (key, value) => values.set(key, structuredClone(value)),
    delete: async key => values.delete(key),
    setAlarm: async time => { storage.alarm = time; },
    deleteAlarm: async () => { delete storage.alarm; },
    transaction(work) {
      const next = tail.then(() => work(storage));
      tail = next.catch(() => {});
      return next;
    },
  };
  return { user: new UserState({ storage }), storage, values };
}

test("scopes durable object names to the verified company and user", () => {
  assert.notEqual(userStateName({ orgId: "a", userId: "same" }), userStateName({ orgId: "b", userId: "same" }));
  assert.notEqual(userStateName({ orgId: "a:user", userId: "b" }), userStateName({ orgId: "a", userId: "user:b" }));
});

test("limits simultaneous writes and reserves one permit per allowed call", async () => {
  const { user } = state();
  const permits = await Promise.all(Array.from({ length: 21 }, () => user.reserveWrite()));
  assert.equal(permits.filter(seconds => seconds === 0).length, 20);
  assert(permits[20] > 0);
});

test("draft retries reuse the order ID and an alarm clears expired state", async () => {
  const { user, storage, values } = state();
  await user.addLine({ product_id: 1, quantity: 2 });
  await user.addLine({ product_id: 1, quantity: 3 });
  assert(storage.alarm > Date.now());
  const date = "2026-12-17";
  const first = await user.prepareOrder(2, date);
  const retry = await user.prepareOrder(2, date);
  assert.deepEqual(first, retry);
  assert.deepEqual(first.order.items, [{ product_id: 1, quantity: 5 }]);
  assert.equal(await user.clearDraft(), false);
  await user.finishOrder(first.order.request_id, true);
  assert.deepEqual((await user.viewDraft()).items, []);
  await user.addLine({ product_id: 2, quantity: 1 });
  values.get("draft").expiresAt = Date.now() - 1;
  await user.alarm();
  assert.equal(values.has("draft"), false);
});
