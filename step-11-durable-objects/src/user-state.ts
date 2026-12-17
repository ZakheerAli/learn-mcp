import { DurableObject } from "cloudflare:workers";
import { tenantObjectName } from "./tenant.ts";
import type { TenantContext } from "./tenant.ts";

export type DraftLine = { product_id: number; quantity: number };
type Draft = { request_id: string; items: DraftLine[]; expiresAt: number; checkout?: { customer_id: number; sold_on: string } };
const day = 24 * 60 * 60 * 1000;
const windowMs = 60_000;
const limit = 20;

export function userStateName(tenant: Pick<TenantContext, "orgId" | "userId">) {
  return tenantObjectName(tenant, "user", tenant.userId);
}

export class UserState extends DurableObject {
  async reserveWrite() {
    return this.ctx.storage.transaction(async txn => {
      const now = Date.now();
      const times = (await txn.get<number[]>("writes") ?? []).filter(time => time > now - windowMs);
      if (times.length >= limit) return Math.ceil((times[0] + windowMs - now) / 1000);
      await txn.put("writes", [...times, now]);
      return 0;
    });
  }

  async viewDraft() {
    const draft = await this.ctx.storage.get<Draft>("draft");
    return draft && draft.expiresAt > Date.now()
      ? { items: draft.items, submission_pending: Boolean(draft.checkout) }
      : { items: [], submission_pending: false };
  }

  async addLine(line: DraftLine) {
    return this.ctx.storage.transaction(async txn => {
      const now = Date.now();
      const saved = await txn.get<Draft>("draft");
      const draft = saved && saved.expiresAt > now ? saved : { items: [], request_id: crypto.randomUUID(), expiresAt: now + day };
      if (draft.checkout) return { error: "A submission is pending. Retry it with the same customer and date." };
      const items = draft.items.filter(item => item.product_id !== line.product_id);
      const quantity = line.quantity + (draft.items.find(item => item.product_id === line.product_id)?.quantity ?? 0);
      if (quantity > 10_000 || items.length >= 25) return { error: "A draft supports 25 products and 10,000 units per product." };
      items.push({ product_id: line.product_id, quantity });
      await txn.put("draft", { ...draft, items, expiresAt: now + day });
      await txn.setAlarm(now + day);
      return { items };
    });
  }

  async clearDraft() {
    return this.ctx.storage.transaction(async txn => {
      const draft = await txn.get<Draft>("draft");
      if (draft?.checkout && draft.expiresAt > Date.now()) return false;
      await txn.delete("draft");
      await txn.deleteAlarm();
      return true;
    });
  }

  async prepareOrder(customer_id: number, sold_on: string) {
    return this.ctx.storage.transaction(async txn => {
      const draft = await txn.get<Draft>("draft");
      if (!draft || draft.expiresAt <= Date.now()) return { error: "Add at least one product to your draft first." };
      if (draft.checkout && (draft.checkout.customer_id !== customer_id || draft.checkout.sold_on !== sold_on)) {
        return { error: "Retry the pending submission with the same customer and date." };
      }
      const expiresAt = Date.now() + day;
      await txn.put("draft", { ...draft, checkout: { customer_id, sold_on }, expiresAt });
      await txn.setAlarm(expiresAt);
      return { order: { customer_id, sold_on, items: draft.items, request_id: draft.request_id } };
    });
  }

  async finishOrder(requestId: string, saved: boolean) {
    await this.ctx.storage.transaction(async txn => {
      const draft = await txn.get<Draft>("draft");
      if (draft?.request_id !== requestId) return;
      if (saved) {
        await txn.delete("draft");
        await txn.deleteAlarm();
      } else {
        // A confirmed validation failure happened before a write. Give edited input a new ID.
        await txn.put("draft", { ...draft, checkout: undefined, request_id: crypto.randomUUID() });
      }
    });
  }

  async alarm() {
    await this.ctx.storage.transaction(async txn => {
      const draft = await txn.get<Draft>("draft");
      if (!draft) return;
      if (draft.expiresAt > Date.now()) await txn.setAlarm(draft.expiresAt);
      else await txn.delete("draft");
    });
  }
}
