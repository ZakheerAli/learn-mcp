import { mkdir, readFile, writeFile } from "node:fs/promises";

const dist = new URL("../dist/", import.meta.url);
const names = ["monthly-sales-review", "company-playbook"];
const texts = await Promise.all(names.map(name =>
  readFile(new URL("../skills/" + name + "/SKILL.md", import.meta.url), "utf8")));
await mkdir(dist, { recursive: true });
const assets = Object.fromEntries(names.map((name, index) => [name, texts[index]]));
await writeFile(new URL("skills.ts", dist), "export const skillTexts = " + JSON.stringify(assets) + " as const;\n");
