// Prints messages received through the contact form, newest first.
import { desc } from "drizzle-orm";
import { db, enquiries, pool } from "../server/db";

async function main() {
  const rows = await db.select().from(enquiries).orderBy(desc(enquiries.createdAt)).limit(100);
  for (const e of rows)
    console.log(
      `${e.createdAt.toISOString()}  ${e.name}${e.company ? `, ${e.company}` : ""}  ${e.email}  ${e.phone}\n${e.message}\n`,
    );
  if (!rows.length) console.log("No enquiries yet.");
  await pool.end();
}
void main();
