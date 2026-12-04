import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool, types } from "pg";
import { env } from "@/server/env";
import * as schema from "./schema";

// count(*) and sum(int) come back as bigint/numeric strings by default; all of ours fit in a JS number.
types.setTypeParser(20, Number);
types.setTypeParser(1700, Number);

// Reuse one pool across hot reloads and warm serverless invocations.
const g = globalThis as unknown as { __sfPool?: Pool };
export const pool = (g.__sfPool ??= new Pool({
  connectionString: env.DATABASE_URL,
  max: env.NODE_ENV === "production" ? 5 : 10,
  idleTimeoutMillis: 10_000,
  statement_timeout: 30_000,
}));
export const db = drizzle(pool, { schema });
export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export * from "./schema";
