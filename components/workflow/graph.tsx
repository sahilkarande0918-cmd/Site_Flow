"use client";
import "@xyflow/react/dist/style.css";
import { Background, Controls, type Edge, Handle, MarkerType, type Node, type NodeProps, Position, ReactFlow } from "@xyflow/react";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { cn } from "@/lib/cn";
import { STATUS_LABEL } from "@/lib/domain";
import type { Graph } from "@/server/insights";

type N = Node<Graph["nodes"][number] & { focused: boolean }, "sheet">;
const [W, H, GX, GY] = [218, 76, 92, 18];

function Sheet({ data: d }: NodeProps<N>) {
  return (
    <div style={{ width: W, height: H }} className={cn("flex flex-col justify-center rounded-2xl border px-3.5 text-left font-sans", d.done ? "border-ink bg-ink text-white" : d.overdue ? "border-overdue-ink bg-overdue" : d.blocked ? "border-sand bg-sand-soft" : "border-[#b9b6ae] bg-card", d.focused && "ring-4 ring-sand")}>
      <Handle type="target" position={Position.Left} className="!opacity-0" isConnectable={false} />
      <span className="truncate text-[12.5px] font-semibold">{d.title}</span>
      <span className={cn("truncate text-[11px]", d.done ? "text-white/65" : "text-muted")}>{d.label}</span>
      <span className={cn("truncate text-[11px]", d.done ? "text-white/65" : "text-muted")}>
        {d.done ? "Released" : STATUS_LABEL[d.status]}
        {!d.done && d.owner ? `, ${d.owner}` : ""}
      </span>
      <Handle type="source" position={Position.Right} className="!opacity-0" isConnectable={false} />
    </div>
  );
}
const nodeTypes = { sheet: Sheet };

/** Columns by longest path, rows ordered by the average position of what comes before. Enough for a floor or a chain. */
function layout(g: Graph) {
  const before = new Map(g.nodes.map((n) => [n.id, g.edges.filter((e) => e.to === n.id).map((e) => e.from)]));
  const depth = new Map<string, number>();
  const level = (id: string, seen = new Set<string>()): number => {
    if (depth.has(id)) return depth.get(id)!;
    if (seen.has(id)) return 0;
    seen.add(id);
    const d = Math.max(-1, ...(before.get(id) ?? []).map((p) => level(p, seen))) + 1;
    depth.set(id, d);
    return d;
  };
  g.nodes.forEach((n) => level(n.id));
  const cols: string[][] = [];
  g.nodes.forEach((n) => (cols[depth.get(n.id)!] ??= []).push(n.id));
  const row = new Map<string, number>();
  cols.forEach((c) => {
    const key = (id: string) => {
      const p = before.get(id)!.map((x) => row.get(x) ?? 0);
      return p.length ? p.reduce((a, b) => a + b, 0) / p.length : 0;
    };
    c.sort((a, b) => key(a) - key(b));
    c.forEach((id, i) => row.set(id, i));
  });
  const tall = Math.max(...cols.map((c) => c.length));
  return new Map(cols.flatMap((c, x) => c.map((id, i) => [id, { x: x * (W + GX), y: (i + (tall - c.length) / 2) * (H + GY) }] as const)));
}

export default function DependencyGraph({ graph, focus }: { graph: Graph; focus?: string }) {
  const router = useRouter();
  const { nodes, edges } = useMemo(() => {
    const at = layout(graph);
    const byId = new Map(graph.nodes.map((n) => [n.id, n]));
    return {
      nodes: graph.nodes.map((n): N => ({ id: n.id, type: "sheet", position: at.get(n.id)!, data: { ...n, focused: n.id === focus }, draggable: false, ariaLabel: `${n.label}, ${n.title}` })),
      edges: graph.edges.map((e): Edge => {
        const ready = byId.get(e.from)!.done;
        const color = ready ? "#b9b6ae" : "#9c3f35";
        return { id: e.from + e.to, source: e.from, target: e.to, style: { stroke: color, strokeWidth: ready ? 1.2 : 1.8 }, markerEnd: { type: MarkerType.ArrowClosed, color } };
      }),
    };
  }, [graph, focus]);
  return (
    <div className="h-[560px] border-t border-line bg-workspace">
      <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView fitViewOptions={{ padding: 0.12, maxZoom: 1 }} minZoom={0.2} maxZoom={1.6} nodesConnectable={false} elementsSelectable edgesFocusable={false} zoomOnScroll={false} preventScrolling={false} onNodeClick={(_, n) => router.push(`/drawings/${n.id}`)}>
        <Background color="#dcdad3" gap={22} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
