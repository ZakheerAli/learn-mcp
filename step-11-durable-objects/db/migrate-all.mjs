import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./migrate.mjs", import.meta.url));
for (const key of ["SHARED_DATABASE_URL", "ENTERPRISE_DATABASE_URL"]) {
  if (!process.env[key]) throw new Error("Set " + key);
}
for (const [tier, url] of [
  ["shared", process.env.SHARED_DATABASE_URL],
  ["enterprise", process.env.ENTERPRISE_DATABASE_URL],
]) {
  console.log("Migrating " + tier + " database");
  const result = spawnSync(process.execPath, [script], {
    stdio: "inherit", env: { ...process.env, DATABASE_URL: url },
  });
  if (result.status !== 0) throw new Error("Migration failed for " + tier);
}
