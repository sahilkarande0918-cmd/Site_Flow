// Starts a real PostgreSQL server from npm binaries, for machines without Docker or a local install.
// Data lives in .data/postgres. Stop with Ctrl+C.
import { existsSync } from "node:fs";
import EmbeddedPostgres from "embedded-postgres";

const port = Number(process.env.LOCAL_DB_PORT ?? 5433);
const dir = process.env.LOCAL_DB_DIR ?? ".data/postgres";
const pg = new EmbeddedPostgres({
  databaseDir: dir,
  user: "siteflow",
  password: "siteflow",
  port,
  persistent: true,
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  onLog: () => {},
});
const fresh = !existsSync(`${dir}/PG_VERSION`);
if (fresh) await pg.initialise();
await pg.start();
if (fresh) for (const name of ["siteflow", "siteflow_test"]) await pg.createDatabase(name);
console.log(`PostgreSQL ready: postgres://siteflow:siteflow@localhost:${port}/siteflow`);
const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
setInterval(() => {}, 1 << 30);
