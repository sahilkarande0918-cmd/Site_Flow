import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";

export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? "postgres://siteflow:siteflow@localhost:5433/siteflow_test";
  if (!new URL(url).pathname.endsWith("_test")) throw new Error("Tests wipe their database. Its name must end in _test.");
  const c = new Client({ connectionString: url });
  await c.connect();
  await c.query("drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public; create extension if not exists pg_trgm");
  await migrate(drizzle(c), { migrationsFolder: "./drizzle" });
  await c.end();
}
