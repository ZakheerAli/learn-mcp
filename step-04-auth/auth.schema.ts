import { DatabaseSync } from "node:sqlite";
import { betterAuth } from "better-auth";
import { authOptions } from "./src/auth";

const secret = "local-schema-generation-only-credential";
const options = authOptions({} as D1Database, "http://localhost:8787", secret);

export const auth = betterAuth({ ...options, database: new DatabaseSync(":memory:") });
