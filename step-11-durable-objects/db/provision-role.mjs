import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { Client } from "pg";

if (!process.env.DATABASE_URL) throw new Error("Set the migration owner's DATABASE_URL.");
const owner = new URL(process.env.DATABASE_URL);
const roleName = process.argv[2];
if (roleName !== "stockroom_owner" && roleName !== "stockroom_connector") {
  throw new Error("Choose stockroom_owner or stockroom_connector.");
}
const isOwner = roleName === "stockroom_owner";
const path = process.argv[3] ?? (isOwner ? ".wrangler/restricted-owner.env" : ".wrangler/connector.env");
const envName = isOwner ? "DATABASE_URL" : "CONNECTOR_URL";
const password = randomBytes(32).toString("hex");
const client = new Client({ connectionString: owner.href });
client.on("error", error => console.error("Role setup database connection failed", error.code));
try {
  await client.connect();
  const existing = await readFile(path, "utf8").catch(error => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (existing) {
    const match = existing.split(/\r?\n/).find(line => line.startsWith(envName + "="))?.slice(envName.length + 1);
    if (!match || new URL(match).hostname !== owner.hostname) throw new Error("Saved database URI does not match this branch.");
    console.log("Restricted database login already configured.");
  } else {
    const result = await client.query("SELECT rolbypassrls, rolsuper, rolcreaterole, rolcreatedb FROM pg_roles WHERE rolname = $1", [roleName]);
    const role = result.rows[0];
    if (!role || role.rolbypassrls || role.rolsuper || role.rolcreaterole || role.rolcreatedb) {
      throw new Error("Role is missing or has excess privileges.");
    }
    // ALTER ROLE does not accept a bind parameter. This password is generated as hex only.
    await client.query(`ALTER ROLE ${roleName} LOGIN PASSWORD '${password}'`);
    owner.username = roleName;
    owner.password = password;
    await writeFile(path, `${envName}=${owner.href}\n`, { flag: "wx" });
    console.log("Restricted database login configured.");
  }
} finally {
  await client.end();
}
