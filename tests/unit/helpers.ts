import { eq } from "drizzle-orm";
import { type Actor, loadActor } from "@/server/auth/session";
import { db, type WorkItem, workItems } from "@/server/db";
import { demoDrawing } from "@/server/demo/drawing";
import { createDemoWorkspace, type DemoWorkspace } from "@/server/demo/seed";
import { addRevision, createUpload, finaliseUpload } from "@/server/files";
import { storage } from "@/server/storage";
import { type Action } from "@/server/workflow-rules";
import { transition, type TransitionInput } from "@/server/workflow";
import { ROLES, type Role } from "@/lib/domain";

export type World = DemoWorkspace & { as: Record<Role, Actor> };
export async function makeWorld(): Promise<World> {
  const w = await createDemoWorkspace();
  const as = {} as Record<Role, Actor>;
  for (const r of ROLES) as[r] = (await loadActor({ o: w.orgId, u: w.people[r], p: w.projectId }))!;
  return { ...w, as };
}
export const item = async (id: string): Promise<WorkItem> => (await db.select().from(workItems).where(eq(workItems.id, id)))[0]!;
export const byNumber = async (w: World, dn: string): Promise<WorkItem> =>
  (await db.select().from(workItems).where(eq(workItems.drawingNumber, dn))).find((i) => i.projectId === w.projectId)!;
export const act = async (a: Actor, id: string, action: Action, o: Partial<TransitionInput> = {}) =>
  transition(a, id, { action, version: (await item(id)).version, ...o });

export async function uploadBytes(a: Actor, kind: "revision" | "attachment" | "rfi_photo" | "site_photo", name: string, bytes: Uint8Array, workItemId?: string) {
  const up = await createUpload(a, { name, size: bytes.length, kind, workItemId });
  const { files } = await import("@/server/db");
  const [f] = await db.select().from(files).where(eq(files.id, up.fileId));
  await storage.write(f!.storageKey, bytes, up.mime); // stands in for the browser's direct upload
  return finaliseUpload(a, up.fileId);
}
let n = 0;
export async function uploadDrawing(a: Actor, id: string, notes = "") {
  const i = await item(id);
  const bytes = await demoDrawing({ number: `${i.drawingNumber}-${++n}`, title: i.title, discipline: i.discipline, service: i.service, tower: i.tower, floor: i.floor, revision: n });
  const f = await uploadBytes(a, "revision", `${i.drawingNumber}.pdf`, bytes, id);
  return addRevision(a, id, { fileId: f.id, notes, version: (await item(id)).version, confirmDuplicate: false });
}
export const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
