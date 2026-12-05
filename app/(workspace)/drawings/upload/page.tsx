import type { Metadata } from "next";
import { BulkUpload } from "@/components/register/bulk-upload";
import { pageActor } from "@/server/page";

export const metadata: Metadata = { title: "Upload drawings" };
export default async function UploadPage() {
  const a = await pageActor("pm", "architect", "structural", "mep");
  return <BulkUpload pm={a.role === "pm"} />;
}
