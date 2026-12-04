import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";

// Migrations use a direct connection: transaction poolers (Neon's -pooler host) do not support them reliably.
const url =
  process.env.DIRECT_DATABASE_URL ||
  process.env.DATABASE_URL ||
  "postgres://siteflow:siteflow@localhost:5433/siteflow";

async function main() {
  const client = new Client({ connectionString: url });
  await client.connect();
  await client.query("create extension if not exists pg_trgm");
  await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
  await client.end();
  console.log("Database is up to date.");
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
