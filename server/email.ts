import { env } from "@/server/env";

// Channels outside the app. Email is real when Brevo is configured and captured in the delivery log otherwise.
// SMS and WhatsApp have no provider: they are off, or produce clearly marked simulations during development.

export type Message = { to: string; toName: string; subject: string; text: string };
export type SendResult = { status: "sent" | "captured" | "simulated"; provider: string; ref?: string };
export interface ChannelProvider {
  name: string;
  configured: boolean;
  send(m: Message): Promise<SendResult>;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const link = (s: string) =>
  esc(s).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" style="color:#111111">${u.startsWith(env.APP_URL) ? "Open in SiteFlow" : u}</a>`);
export function toHtml(m: Message): string {
  const body = m.text
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 16px">${p.split("\n").map(link).join("<br>")}</p>`)
    .join("");
  return `<!doctype html><html><body style="margin:0;background:#E9E8E5;padding:24px;font:15px/1.55 Arial,sans-serif;color:#1C1C1C">
<div style="max-width:560px;margin:auto;background:#fff;border-radius:16px;padding:28px"><p style="margin:0 0 20px;font-weight:bold;font-size:17px">SiteFlow</p>${body}
<p style="margin:24px 0 0;color:#6F6E6B;font-size:12px">You receive this because you are a member of the project. Change email settings under Notifications in SiteFlow.</p></div></body></html>`;
}

const captured: ChannelProvider = {
  name: "console",
  configured: true,
  async send(m) {
    if (env.NODE_ENV !== "test") console.info(`[email captured] to ${m.to}: ${m.subject}`);
    return { status: "captured", provider: "console" };
  },
};
const brevo: ChannelProvider = {
  name: "brevo",
  configured: !!env.BREVO_API_KEY && !!env.EMAIL_FROM_ADDRESS,
  async send(m) {
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": env.BREVO_API_KEY!, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: { email: env.EMAIL_FROM_ADDRESS, name: env.EMAIL_FROM_NAME },
        to: [{ email: m.to, name: m.toName }],
        subject: m.subject,
        textContent: m.text,
        htmlContent: toHtml(m),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const out = (await res.json().catch(() => ({}))) as { messageId?: string; message?: string };
    if (!res.ok) throw new Error(`Brevo ${res.status}: ${out.message ?? "request failed"}`);
    return { status: "sent", provider: "brevo", ref: out.messageId };
  },
};
const unavailable = (name: string, enabled: boolean): ChannelProvider => ({
  name,
  configured: false,
  async send(m) {
    if (!enabled) throw new Error(`${name} is not configured.`);
    console.info(`[${name} simulated, nothing sent] to ${m.to}`);
    return { status: "simulated", provider: `${name}-simulation` };
  },
});

export const channels: Record<"email" | "sms" | "whatsapp", ChannelProvider> = {
  email: env.EMAIL_PROVIDER === "brevo" ? brevo : captured,
  sms: unavailable("sms", env.ENABLE_SMS),
  whatsapp: unavailable("whatsapp", env.ENABLE_WHATSAPP),
};

/**
 * Demo workspaces are public, so they must never be able to mail arbitrary people. Their messages are captured,
 * or all go to DEMO_EMAIL_TO when the owner wants to show real delivery.
 */
export function emailRoute(isDemo: boolean, address: string): { provider: ChannelProvider; to: string } {
  if (!isDemo && !address.endsWith(".example")) return { provider: channels.email, to: address };
  return env.DEMO_EMAIL_TO ? { provider: channels.email, to: env.DEMO_EMAIL_TO } : { provider: captured, to: address };
}
