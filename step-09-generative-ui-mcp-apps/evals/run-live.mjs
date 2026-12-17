import { liveEmbedder, liveFixtures, withDatabase, withTenant } from "../db/retrieval-fixtures.mjs";
import { POLICY_THRESHOLD, searchPolicy } from "../src/retrieval.ts";
import { measure, questions } from "./evaluate.mjs";

const fixtures = liveFixtures();
const vectors = await liveEmbedder()(questions.map(({ question }) => question));
const byQuestion = new Map(questions.map(({ question }, index) => [question, vectors[index]]));
const threshold = process.env.RETRIEVAL_THRESHOLD ? Number(process.env.RETRIEVAL_THRESHOLD) : POLICY_THRESHOLD;
if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) throw new Error("Invalid threshold");
await measure((tier, question, minimum) => {
  const { url, org } = fixtures.find(fixture => fixture.tier === tier);
  return withDatabase(url, db => withTenant(db, org,
    scoped => searchPolicy(scoped, org, byQuestion.get(question), minimum)));
}, threshold);
