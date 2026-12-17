export const MODEL = "@cf/baai/bge-m3";
export const DIMENSIONS = 1024;
export type Embed = (input: string[]) => Promise<number[][]>;

export function readEmbeddings(result: unknown, count: number): number[][] {
  const data = (result as { data?: unknown } | null)?.data;
  if (!Array.isArray(data) || data.length !== count || !data.every(vector =>
    Array.isArray(vector) && vector.length === DIMENSIONS &&
    vector.every(value => typeof value === "number" && Number.isFinite(value)) &&
    vector.some(value => value !== 0))) {
    throw new Error("Embedding provider returned invalid vectors");
  }
  return data;
}

export function vectorParameter(vector: number[]) {
  return JSON.stringify(vector);
}
