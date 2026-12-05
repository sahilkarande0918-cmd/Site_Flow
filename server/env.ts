import { z } from "zod";

// Single source of configuration. Everything has a local default so the app runs without external accounts;
// integrations switch on when their credentials are present.

const bool = (d: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === "" ? d : v === "true" || v === "1"));
const opt = z
  .string()
  .optional()
  .transform((v) => v?.trim() || undefined);
const int = (d: number) =>
  opt.transform((v) => (v ? Number(v) : d)).pipe(z.number().int().min(0));

const schema = z.object({
  NODE_ENV: z.string().default("development"),
  DATABASE_URL: opt.transform((v) => v ?? "postgres://siteflow:siteflow@localhost:5433/siteflow"),
  APP_URL: opt.transform((v) => (v ?? "http://localhost:3000").replace(/\/$/, "")),
  DEMO_MODE: bool(false),
  DEMO_TTL_HOURS: int(72),
  DEMO_WORKSPACES_PER_HOUR: int(30),
  SESSION_SECRET: opt,
  STORAGE_PROVIDER: opt.transform((v) => v ?? "local").pipe(z.enum(["local", "s3"])),
  LOCAL_STORAGE_DIR: opt.transform((v) => v ?? ".data/storage"),
  S3_ENDPOINT: opt,
  S3_REGION: opt,
  S3_BUCKET: opt,
  S3_ACCESS_KEY_ID: opt,
  S3_SECRET_ACCESS_KEY: opt,
  AI_PROVIDER: opt.transform((v) => v ?? "groq").pipe(z.enum(["groq", "ollama", "none"])),
  GROQ_API_KEY: opt,
  GROQ_MODEL: opt,
  GROQ_BASE_URL: opt.transform((v) => v ?? "https://api.groq.com/openai/v1"),
  OLLAMA_BASE_URL: opt.transform((v) => v ?? "http://localhost:11434"),
  OLLAMA_MODEL: opt,
  AI_DAILY_LIMIT: int(400),
  EMAIL_PROVIDER: opt.transform((v) => v ?? "console").pipe(z.enum(["console", "brevo"])),
  BREVO_API_KEY: opt,
  EMAIL_FROM_ADDRESS: opt,
  EMAIL_FROM_NAME: opt.transform((v) => v ?? "SiteFlow"),
  EMAIL_DAILY_LIMIT: int(250),
  DEMO_EMAIL_TO: opt,
  CONTACT_EMAIL: opt,
  CRON_SECRET: opt,
  ENABLE_SMS: bool(false),
  ENABLE_WHATSAPP: bool(false),
});

function load() {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${lines}\nSee .env.example.`);
  }
  const e = parsed.data;
  const need = (cond: boolean, names: (keyof typeof e)[], why: string) => {
    const missing = cond ? names.filter((n) => !e[n]) : [];
    if (missing.length) throw new Error(`${why} needs ${missing.join(", ")}. See .env.example.`);
  };
  need(
    e.STORAGE_PROVIDER === "s3",
    ["S3_ENDPOINT", "S3_REGION", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"],
    "STORAGE_PROVIDER=s3",
  );
  need(e.EMAIL_PROVIDER === "brevo", ["BREVO_API_KEY", "EMAIL_FROM_ADDRESS"], "EMAIL_PROVIDER=brevo");
  return e;
}

export const env = load();

/** Signing key for sessions and file URLs. Production refuses to start signing without a real secret. */
export function sessionSecret(): string {
  if (env.SESSION_SECRET && env.SESSION_SECRET.length >= 32) return env.SESSION_SECRET;
  if (env.NODE_ENV === "production")
    throw new Error("SESSION_SECRET must be set to at least 32 random characters. Run: openssl rand -hex 32");
  return "development-only-secret-do-not-use-in-production";
}
