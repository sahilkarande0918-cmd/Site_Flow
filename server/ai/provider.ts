import { createHash } from "node:crypto";
import { and, eq, gt, gte, inArray, sql } from "drizzle-orm";
import { aiCache, aiUsage, db } from "@/server/db";
import { env } from "@/server/env";

// Groq and Ollama both speak the OpenAI chat format, so one client serves both. Nothing here is required:
// every caller has a rule-based answer for when this returns null.

export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };
export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
export type ToolSpec = { type: "function"; function: { name: string; description: string; parameters: unknown } };
type Options = { feature: string; projectId: string; userId: string | null; tools?: ToolSpec[]; json?: boolean; maxTokens?: number };
type Reply = { content: string | null; tool_calls?: ToolCall[] };

export function aiStatus(): { provider: string; model: string; ready: boolean; reason: string } {
  if (env.AI_PROVIDER === "ollama")
    return env.OLLAMA_MODEL
      ? { provider: "ollama", model: env.OLLAMA_MODEL, ready: true, reason: "Local model" }
      : { provider: "ollama", model: "", ready: false, reason: "OLLAMA_MODEL is not set" };
  if (env.AI_PROVIDER === "groq") {
    const missing = [!env.GROQ_API_KEY && "GROQ_API_KEY", !env.GROQ_MODEL && "GROQ_MODEL"].filter(Boolean).join(" and ");
    return { provider: "groq", model: env.GROQ_MODEL ?? "", ready: !missing, reason: missing ? `${missing} not set` : "Configured" };
  }
  return { provider: "none", model: "", ready: false, reason: "Switched off" };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One completion, or null when AI is off, over its daily limit, or failing. Never throws. */
export async function chat(messages: ChatMessage[], o: Options): Promise<Reply | null> {
  const s = aiStatus();
  const started = Date.now();
  const log = (outcome: "ok" | "error", extra: Partial<typeof aiUsage.$inferInsert> = {}) =>
    db
      .insert(aiUsage)
      .values({ projectId: o.projectId, userId: o.userId, feature: o.feature, provider: s.provider, model: s.model, outcome, latencyMs: Date.now() - started, ...extra })
      .catch((e) => console.error("AI usage log failed", e));
  if (!s.ready) return null;
  if ((await requestsToday()) >= env.AI_DAILY_LIMIT) {
    await log("error", { error: "Daily AI limit reached" });
    return null;
  }
  const url = s.provider === "groq" ? `${env.GROQ_BASE_URL}/chat/completions` : `${env.OLLAMA_BASE_URL}/v1/chat/completions`;
  const thinks = s.provider === "groq" && s.model.includes("gpt-oss");
  let error = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...(s.provider === "groq" ? { authorization: `Bearer ${env.GROQ_API_KEY}` } : {}) },
        body: JSON.stringify({
          model: s.model,
          messages,
          temperature: 0.2,
          // Reasoning models spend part of the budget on thinking before they answer.
          max_tokens: (o.maxTokens ?? 900) + (thinks ? 350 : 0),
          ...(thinks ? { reasoning_effort: "low" } : {}),
          ...(o.tools ? { tools: o.tools, tool_choice: "auto" } : {}),
          ...(o.json ? { response_format: { type: "json_object" } } : {}),
        }),
        signal: AbortSignal.timeout(s.provider === "groq" ? 20_000 : 90_000),
      });
      if (res.ok) {
        const out = (await res.json()) as { choices?: { message: Reply }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
        const message = out.choices?.[0]?.message;
        if (!message) throw new Error("Empty reply");
        await log("ok", { promptTokens: out.usage?.prompt_tokens ?? 0, completionTokens: out.usage?.completion_tokens ?? 0 });
        return { ...message, content: message.content && plainText(message.content) };
      }
      error = `${s.provider} replied ${res.status}`;
      const retry = res.status === 429 || res.status >= 500;
      const wait = Number(res.headers.get("retry-after") ?? 1 + attempt) * 1000;
      if (!retry || wait > 8000) break; // a long rate limit is better served by the fallback than by a waiting person
      if (attempt < 2) await sleep(wait);
    } catch (e) {
      error = e instanceof Error ? (e.name === "TimeoutError" ? "Timed out" : e.message) : "Request failed";
      if (error === "Timed out") break;
    }
  }
  await log("error", { error: error.slice(0, 300) });
  return null;
}

export const noteFallback = (o: Pick<Options, "feature" | "projectId" | "userId">, why: string) =>
  db.insert(aiUsage).values({ ...o, provider: "rules", outcome: "fallback", error: why.slice(0, 300) }).catch(() => {});

export async function requestsToday(): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(aiUsage)
    .where(and(gte(aiUsage.createdAt, new Date(Date.now() - 86_400_000)), inArray(aiUsage.outcome, ["ok", "error"])));
  return r!.n;
}

/** Same facts, same text: repeated views of a summary cost one request. */
export async function cached(o: Pick<Options, "feature" | "projectId" | "userId">, input: string, hours: number, make: () => Promise<string | null>): Promise<string | null> {
  const key = createHash("sha256").update([o.projectId, o.feature, aiStatus().model, input].join("\n")).digest("hex");
  const [hit] = await db.select().from(aiCache).where(and(eq(aiCache.key, key), gt(aiCache.expiresAt, new Date())));
  if (hit) {
    await db.insert(aiUsage).values({ ...o, provider: aiStatus().provider, model: aiStatus().model, outcome: "cached" });
    return hit.value;
  }
  const value = await make();
  if (value)
    await db
      .insert(aiCache)
      .values({ key, projectId: o.projectId, value, expiresAt: new Date(Date.now() + hours * 3_600_000) })
      .onConflictDoUpdate({ target: aiCache.key, set: { value, expiresAt: new Date(Date.now() + hours * 3_600_000) } });
  return value;
}

/** Models like to write typographic hyphens and spaces. Drawing numbers must stay exactly as they are in the register. */
export const plainText = (s: string) => s.replace(/[\u2010-\u2012\u2212]/g, "-").replace(/[\u00a0\u2007\u2009\u202f]/g, " ").replace(/\*\*/g, "");

const REF = /\b(?:[A-Z0-9]{1,8}(?:-[A-Z0-9]{1,8}){2,7}-\d{2,6}|(?:WI|RFI|TR|MOM)-\d{3,6})\b/gi;
const NUM = /\d+(?:[.,]\d+)?/g;
/**
 * Rejects text that mentions a drawing, query or number that is not in the facts it was given.
 * Figures are compared as written, so a model cannot round, add up or invent one.
 */
export function grounded(text: string, facts: string): boolean {
  const known = facts.toLowerCase();
  const refs = text.match(REF) ?? [];
  if (refs.some((r) => !known.includes(r.toLowerCase()))) return false;
  const numbers = new Set(facts.match(NUM) ?? []);
  const small = text.replace(REF, "").replace(/^\s*\d+[.)]\s/gm, ""); // list markers are not facts
  return (small.match(NUM) ?? []).every((n) => numbers.has(n));
}
