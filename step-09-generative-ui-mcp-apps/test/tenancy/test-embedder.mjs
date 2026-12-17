import { DIMENSIONS } from "../../src/embeddings.ts";

const signals = [
  /discount|reduction|take off|supervisor|sign off/i,
  /unopened|sealed|refund|proof of purchase/i,
  /defect|faulty|unboxed|unpacking/i,
  /invoice|outstanding|bill due|settle/i,
  /application|paperwork|trade references|buy on account|pay later/i,
  /football|world cup|saturn|planet/i,
];

export const testEmbedder = async texts => texts.map(text => {
  const values = Array(DIMENSIONS).fill(0);
  signals.forEach((pattern, index) => { if (pattern.test(text)) values[index] = 1; });
  if (values.every(value => value === 0)) values[signals.length] = 1;
  return values;
});
