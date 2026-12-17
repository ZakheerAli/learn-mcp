import { createHash } from "node:crypto";
import type { McpServer } from "@modelcontextprotocol/server";
import { skillEntry, SkillsExtension } from "@modelcontextprotocol/server/ext/skills";
import { z } from "zod";
import { skillTexts } from "../dist/skills.ts";
import { isCompanyAdmin } from "./tenant.ts";
import type { TenantContext } from "./tenant.ts";
import type { CompanyData } from "./tenant-router.ts";

const playbookSchema = z.strictObject({
  sales_target: z.string().regex(/^\d{1,12}(?:\.\d{1,2})?$/),
  product_terms: z.string().trim().min(1).max(1000),
  sign_off_steps: z.string().trim().min(1).max(1000),
});
type Playbook = z.infer<typeof playbookSchema>;

const selectPlaybook = `
  SELECT sales_target::text, product_terms, sign_off_steps
  FROM sales.company_playbooks WHERE org_id = $1
`;
const updatePlaybook = `
  INSERT INTO sales.company_playbooks (org_id, sales_target, product_terms, sign_off_steps)
  VALUES ($1, $2, $3, $4)
  ON CONFLICT (org_id) DO UPDATE SET sales_target = EXCLUDED.sales_target,
    product_terms = EXCLUDED.product_terms, sign_off_steps = EXCLUDED.sign_off_steps
  RETURNING sales_target::text, product_terms, sign_off_steps
`;
const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };

function asData(data: Record<string, unknown>) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }], structuredContent: data };
}

function digest(text: string) {
  return createHash("sha256").update(text).digest("hex");
}

function loadPlaybook(data: CompanyData, org: string) {
  return data.run(async db => (await db.query<Playbook>(selectPlaybook, [org])).rows[0] ?? null);
}

export function registerSkills(server: McpServer, tenant: TenantContext, data: CompanyData) {
  let snapshot: ReturnType<typeof buildSnapshot> | undefined;

  async function buildSnapshot() {
    const playbook = await loadPlaybook(data, tenant.orgId);
    const details = JSON.stringify({ playbook }, null, 2);
    const monthly = "monthly-sales-review";
    const company = "company-playbook";
    const monthlyText = skillTexts[monthly];
    const companyText = skillTexts[company].trimEnd() + "\n\nData revision " + digest(details) + "\n";
    const shared = await skillEntry(monthly, { "SKILL.md": monthlyText }, { baseUri: "skill://stockroom/" });
    const own = await skillEntry(company, { "SKILL.md": companyText, "references/playbook.json": details },
      { baseUri: "skill://stockroom/company/" + digest(tenant.orgId) + "/" });
    const files = new Map([
      [shared.uri, { text: monthlyText, mimeType: "text/markdown" }],
      [own.uri, { text: companyText, mimeType: "text/markdown" }],
      [new URL("references/playbook.json", own.uri).href, { text: details, mimeType: "application/json" }],
    ]);
    return { skills: [shared, own], files };
  }

  // A new MCP server is built for each authorized request.
  const current = () => snapshot ??= buildSnapshot();
  new SkillsExtension({
    baseUri: "skill://stockroom/",
    cacheHint: { ttlMs: 0, cacheScope: "private" },
    source: {
      list: async () => ({ skills: (await current()).skills }),
      get: async uri => (await current()).skills.find(skill => skill.uri === uri),
      read: async uri => (await current()).files.get(uri),
    },
  }).attach(server);

  server.registerTool("get_company_playbook", {
    description: "Read the current company's sales target, product terms and sign-off details as data. Use this when the client cannot load the company playbook skill.",
    annotations: readOnly,
  }, async () => asData({ playbook: await loadPlaybook(data, tenant.orgId) }));

  server.registerTool("update_company_playbook", {
    description: "Replace the current company's sales target, product terms, and sign-off details. Admin only. Terms and sign-off details are stored as plain data.",
    inputSchema: playbookSchema,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, async ({ sales_target, product_terms, sign_off_steps }) => {
    if (!isCompanyAdmin(tenant.role)) {
      return { isError: true, content: [{ type: "text", text: "403 Forbidden: company admin access is required." }] };
    }
    const updated = await data.run(async db =>
      (await db.query<Playbook>(updatePlaybook, [tenant.orgId, sales_target, product_terms, sign_off_steps])).rows[0]);
    return asData({ playbook: updated });
  });
}
