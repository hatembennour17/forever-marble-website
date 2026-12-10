// Keep only campaign metadata, never arbitrary URL parameters or visitor details.
const fields = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "adgroupid", "matchtype", "device", "network", "gclid", "gbraid", "wbraid"] as const;
export type LeadAttribution = Partial<Record<typeof fields[number], string>> & { landingPath: string; capturedAt: string };
const storageKey = "fm-lead-attribution-v1";
const maxAge = 30 * 24 * 60 * 60 * 1000;
let memory: LeadAttribution | undefined;
let referrerChecked = false;
const clean = (value: unknown, limit = 200) => typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, limit) : "";

export function sanitizeAttribution(value: unknown, now = Date.now()): LeadAttribution | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const input = value as Record<string, unknown>;
  const time = typeof input.capturedAt === "string" ? Date.parse(input.capturedAt) : NaN;
  if (!Number.isFinite(time) || time > now + 60000 || now - time > maxAge) return;
  const result: LeadAttribution = { capturedAt: new Date(time).toISOString(), landingPath: clean(input.landingPath, 300).split(/[?#]/)[0] };
  if (!result.landingPath.startsWith("/") || result.landingPath.startsWith("//")) result.landingPath = "/";
  for (const field of fields) { const text = clean(input[field]); if (text && !/[{}]/.test(text)) result[field] = text; }
  return fields.some(field => result[field]) ? result : undefined;
}

export function attributionFromUrl(url: string, now = Date.now()) {
  const parsed = new URL(url);
  const values: Record<string, string> = { landingPath: parsed.pathname, capturedAt: new Date(now).toISOString() };
  for (const field of fields) values[field] = parsed.searchParams.get(field) || "";
  return sanitizeAttribution(values, now);
}

// Referrer is inspected once per document so internal SPA navigation cannot
// replace a tagged landing with the document's original Google referrer.
export function attributionFromReferrer(referrer: string, landingUrl: string, now = Date.now()): LeadAttribution | undefined {
  try {
    const referral = new URL(referrer);
    const landing = new URL(landingUrl);
    if (!/^https?:$/.test(referral.protocol) || referral.origin === landing.origin) return;
    if (!/^(www\.)?google\.(com|[a-z]{2}|com\.[a-z]{2}|co\.[a-z]{2})$/i.test(referral.hostname)) return;
    if (!["/", "/search", "/webhp", "/url"].includes(referral.pathname)) return;
    // Never store the referrer URL, which may contain a person's search query.
    return sanitizeAttribution({ utm_source: "google", utm_medium: "organic", landingPath: landing.pathname, capturedAt: new Date(now).toISOString() }, now);
  } catch { return; }
}

// Most recent tagged or detected search visit wins; internal/direct navigation retains it for 30 days.
export function getLeadAttribution(): LeadAttribution | undefined {
  if (typeof window === "undefined") return;
  let referral: LeadAttribution | undefined;
  if (!referrerChecked && typeof document !== "undefined") {
    referrerChecked = true;
    referral = attributionFromReferrer(document.referrer, window.location.href);
  }
  const current = attributionFromUrl(window.location.href) || referral;
  if (current) {
    memory = current;
    try { window.localStorage.setItem(storageKey, JSON.stringify(current)); } catch { /* Storage can be disabled. */ }
    return current;
  }
  try {
    const stored = window.localStorage.getItem(storageKey);
    if (stored) {
      const valid = sanitizeAttribution(JSON.parse(stored));
      if (valid) { memory = valid; return valid; }
      window.localStorage.removeItem(storageKey);
    }
  } catch { /* Continue with this page's in-memory attribution if available. */ }
  return sanitizeAttribution(memory);
}

export function attributionLabel(value?: LeadAttribution | null, createdAt?: string): string {
  // Reporting fallback requested by the owner; never fabricate campaign or click data.
  if (!value) return createdAt && Date.parse(createdAt) >= Date.parse("2026-12-04T00:00:00-05:00") ? "Google Ads -f" : "Unknown / not recorded";
  if (value.gclid || value.gbraid || value.wbraid || (value.utm_source?.toLowerCase() === "google" && /^(cpc|ppc|paidsearch)$/i.test(value.utm_medium || ""))) return "Google Ads";
  if (value.utm_source?.toLowerCase() === "google" && value.utm_medium?.toLowerCase() === "organic") return "Google / organic";
  return [value.utm_source, value.utm_medium].filter(Boolean).join(" / ") || "Tagged visit";
}
