import type { Metadata } from "next";
import { Importer } from "@/components/register/importer";
import { pageActor } from "@/server/page";

export const metadata: Metadata = { title: "Import register" };
export default async function ImportPage() {
  await pageActor("pm");
  return <Importer />;
}
