import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Compare } from "@/components/drawing/compare";
import { PageHead } from "@/components/ui";
import { ALLOWED_EXT, revLabel } from "@/lib/domain";
import { getItemDetail } from "@/server/item-detail";
import { flat, isUuid, orNotFound, pageActor, type Search } from "@/server/page";

export const metadata: Metadata = { title: "Compare revisions" };
export default async function ComparePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const a = await pageActor("pm", "architect", "structural", "mep");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const d = await orNotFound(getItemDetail(a, id));
  const list = d.revisions.filter((r) => r.file && ALLOWED_EXT[r.file.ext]?.preview).map((r) => ({ id: r.id, number: r.number, status: r.status, notes: r.notes, uploadedAt: r.uploadedAt, kind: r.file!.ext === "pdf" ? ("pdf" as const) : ("image" as const) }));
  if (!d.internal || list.length < 2) notFound();
  const q = await flat(searchParams);
  const pick = (v: string | undefined, fallback: number) => list.find((r) => r.number === Number(v)) ?? list[fallback]!;
  return (
    <>
      <PageHead crumbs={[{ label: "Drawings", href: "/drawings" }, { label: d.label, href: `/drawings/${d.id}` }, { label: "Compare" }]} title={<span className="text-[22px] sm:text-[26px]">{d.title}</span>} note={`${list.length} revisions, ${revLabel(list.at(-1)!.number)} to ${revLabel(list[0]!.number)}`} />
      <Compare list={list} initial={[pick(v(q.from), 1).id, pick(v(q.to), 0).id]} tz={a.tz} />
    </>
  );
}
const v = (s?: string) => (s === undefined || s === "" ? "-1" : s);
