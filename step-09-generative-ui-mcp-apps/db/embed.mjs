import { liveEmbedder, liveFixtures, seedFixture } from "./retrieval-fixtures.mjs";

const embed = liveEmbedder();
for (const fixture of liveFixtures()) {
  await seedFixture(fixture, embed);
  console.log("Embedded policies and product descriptions for the " + fixture.tier + " company.");
}
