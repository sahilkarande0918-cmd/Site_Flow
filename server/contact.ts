import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, enquiries } from "@/server/db";
import { channels } from "@/server/email";
import { env } from "@/server/env";

export const contactInput = z.object({
  name: z.string().trim().min(2, "Enter your name").max(120),
  company: z.string().trim().max(160).default(""),
  email: z.email("Enter a valid email address").max(160),
  phone: z.string().trim().max(40).default(""),
  message: z.string().trim().min(10, "Tell us a little more, at least 10 characters").max(4000),
  website: z.string().max(0).optional(), // hidden field that only automated submissions fill in
});
/** Stored first, then emailed if an address is configured, so a mail problem never loses an enquiry. */
export async function saveEnquiry({ website, ...i }: z.infer<typeof contactInput>) {
  void website;
  const [e] = await db.insert(enquiries).values(i).returning();
  if (!env.CONTACT_EMAIL) return;
  try {
    const r = await channels.email.send({
      to: env.CONTACT_EMAIL,
      toName: "SiteFlow",
      subject: `Enquiry from ${i.name}${i.company ? `, ${i.company}` : ""}`,
      text: [i.message, [i.name, i.company, i.email, i.phone].filter(Boolean).join("\n")].join("\n\n"),
    });
    if (r.status === "sent") await db.update(enquiries).set({ emailedAt: new Date() }).where(eq(enquiries.id, e!.id));
  } catch (err) {
    console.error("Enquiry saved but not emailed", err);
  }
}
