import { attributionLabel, type LeadAttribution } from "../../../app/lib/lead-attribution.js";

export type EmailNotification = {
  status: "accepted" | "failed" | "not-configured" | "unknown" | "sending";
  checkedAt: string;
  providerId?: string;
};
import type { EstimateAttachment } from "../../../app/lib/estimate-validation.js";
type Lead = { attachments?: EstimateAttachment[]; id: string; createdAt: string; name: string; phone: string; email: string; address?: string; zipCode?: string; project: string; material: string; message: string; attribution?: LeadAttribution };

export async function sendEstimateEmail(lead: Lead, options: { env?: Record<string, string | undefined>; fetcher?: typeof fetch; attachments?: { filename: string; content: string }[] } = {}): Promise<EmailNotification> {
  const env = options.env ?? process.env;
  const fetcher = options.fetcher ?? fetch;
  const result = (status: EmailNotification["status"], providerId?: string): EmailNotification => ({ status, checkedAt: new Date().toISOString(), ...(providerId ? { providerId } : {}) });
  const recipients = (env.ESTIMATE_NOTIFY_EMAILS || "").split(",").map(value => value.trim()).filter(Boolean);
  if (!env.RESEND_API_KEY || !env.ESTIMATE_EMAIL_FROM || !recipients.length || recipients.some(value => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))) return result("not-configured");
  const text = ["New Forever Marble estimate request", `Name: ${lead.name}`, `Phone: ${lead.phone}`, `Email: ${lead.email}`, `Project address: ${lead.address || "Not provided"}`, `ZIP code: ${lead.zipCode || "Not provided"}`,  `Project: ${lead.project}`, `Material: ${lead.material}`, `Details: ${lead.message || "None provided"}`, ...((lead.attachments || []).map(file => `Attachment: ${file.name} — https://forevermarble.net/.netlify/functions/estimate-file?estimate=${lead.id}&file=${file.id} (admin sign-in required)`)), `Source: ${attributionLabel(lead.attribution, lead.createdAt)}`, `Campaign: ${lead.attribution?.utm_campaign || "Not recorded"}`, `Keyword: ${lead.attribution?.utm_term || "Not recorded"}`, `Submitted: ${lead.createdAt}`, `Reference: ${lead.id}`, "Manage: https://forevermarble.net/admin/"].join("\n");
  try {
    const response = await fetcher("https://api.resend.com/emails", {
      method: "POST", signal: AbortSignal.timeout(6000),
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": `estimate-${lead.id}` },
      body: JSON.stringify({ from: env.ESTIMATE_EMAIL_FROM, to: recipients, subject: "New Forever Marble estimate request", text, ...(options.attachments?.length ? { attachments: options.attachments } : {}), ...(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lead.email) ? { reply_to: lead.email } : {}) }),
    });
    if (!response.ok) return result(response.status >= 500 ? "unknown" : "failed");
    const body = await response.json().catch(() => ({}));
    return typeof body.id === "string" && body.id ? result("accepted", body.id) : result("unknown");
  } catch { return result("unknown"); }
}
