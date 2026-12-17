import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { POLICY_THRESHOLD } from "../src/retrieval.ts";

export const questions = JSON.parse(await readFile(new URL("./retrieval.json", import.meta.url), "utf8"));

export async function measure(run, threshold = POLICY_THRESHOLD) {
  let hits = 0;
  let abstentions = 0;
  for (const { tier, question, expect } of questions) {
    const result = await run(tier, question, threshold);
    const passed = expect === "abstain" ? result.abstained :
      result.passages.some(({ document, line }) => document === expect.document && line === expect.line);
    if (!passed) {
      const returned = result.passages.map(({ line, similarity }) => line + "@" + similarity.toFixed(3));
      console.error("Miss (" + tier + "): " + question + " [" + returned.join(", ") + "]");
    }
    if (expect === "abstain") abstentions += Number(passed);
    else hits += Number(passed);
  }
  console.log("Found in top 3: " + hits + "/10; correct abstentions: " + abstentions + "/2; threshold: " + threshold);
  assert.equal(hits, 10);
  assert.equal(abstentions, 2);
}
