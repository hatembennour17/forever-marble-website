import type { Handler } from "@netlify/functions";
import { randomUUID } from "node:crypto";
import { sendEstimateEmail, type EmailNotification } from "./_lib/estimate-email.js";
import { sanitizeAttribution } from "../../app/lib/lead-attribution.js";
import { cleanText, dataStore, initBlobs, json, requireSession } from "./_lib/admin.js";

type EstimateStatus = "New" | "Contacted" | "Scheduled" | "Won" | "Archived";
const allowedStatuses = new Set<EstimateStatus>(["New", "Contacted", "Scheduled", "Won", "Archived"]);

export const handler: Handler = async (event) => {
  try {
    initBlobs(event);
    const store = dataStore();
    if (event.httpMethod === "POST") {
      const body = JSON.parse(event.body || "{}");
      if (body.website) return json(200, { ok: true });
      const attribution = sanitizeAttribution(body.attribution);
      const estimate = { ...(attribution ? { attribution } : {}), id: randomUUID(), createdAt: new Date().toISOString(), name: cleanText(body.name, 120), phone: cleanText(body.phone, 40), email: cleanText(body.email, 160).toLowerCase(), address: cleanText(body.address, 300), zipCode: cleanText(body.zipCode, 10), project: cleanText(body.project, 80), material: cleanText(body.material, 80), message: cleanText(body.message, 2000), status: "New" as EstimateStatus };
      if (![estimate.name, estimate.phone, estimate.project, estimate.material, estimate.message].every(value => value.trim()) || !/^[0-9]{5}(-[0-9]{4})?$/.test(estimate.zipCode) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(estimate.email)) return json(400, { error: "Complete all required fields and enter a valid ZIP code and email address." });
      await store.setJSON(`estimates/${estimate.id}.json`, estimate);
      // Keep the lead even when the provider or notification-state write fails.
      try { await store.setJSON(`estimate-email/${estimate.id}.json`, await sendEstimateEmail(estimate)); }
      catch { console.error("Estimate email state could not be saved", { id: estimate.id }); }
      return json(201, { ok: true, id: estimate.id });
    }
    const session = requireSession(event.headers);
    if (!session) return json(401, { error: "Not signed in" });
    if (event.httpMethod === "GET") {
      const result = await store.list({ prefix: "estimates/" });
      const estimates = await Promise.all(result.blobs.map(async (blob) => { const estimate = await store.get(blob.key, { type: "json" }) as any; return estimate ? { ...estimate, emailNotification: await store.get(`estimate-email/${estimate.id}.json`, { type: "json" }) } : null; }));
      return json(200, { estimates: estimates.filter(Boolean).sort((a: any, b: any) => b.createdAt.localeCompare(a.createdAt)) });
    }
    const body = JSON.parse(event.body || "{}");
    const id = cleanText(body.id, 80);
    if (!id) return json(400, { error: "Estimate ID is required" });
    if (event.httpMethod === "DELETE") { await store.delete(`estimates/${id}.json`); return json(200, { ok: true }); }
    if (event.httpMethod === "PATCH") {
      const estimate = await store.get(`estimates/${id}.json`, { type: "json" });
      if (!estimate) return json(404, { error: "Estimate not found" });
      if (body.action === "retry-email") {
        const key = `estimate-email/${id}.json`;
        const record = await store.getWithMetadata(key, { type: "json" });
        const previous = record?.data as EmailNotification | null;
        if (!record?.etag || !previous || !["failed", "not-configured"].includes(previous.status)) return json(409, { error: "Only rejected or unconfigured emails can be retried. Check provider logs for unknown results." });
        const lock = await store.setJSON(key, { status: "sending", checkedAt: new Date().toISOString() }, { onlyIfMatch: record.etag });
        if (!lock.modified) return json(409, { error: "Another email request is in progress." });
        const emailNotification = await sendEstimateEmail(estimate);
        await store.setJSON(key, emailNotification);
        return json(200, { ok: true, emailNotification });
      }
      const status = cleanText(body.status, 30) as EstimateStatus;
      if (!allowedStatuses.has(status)) return json(400, { error: "Invalid status" });
      await store.setJSON(`estimates/${id}.json`, { ...estimate, status });
      return json(200, { ok: true });
    }
    return json(405, { error: "Method not allowed" });
  } catch (error) { console.error(error); return json(500, { error: "Unable to process estimates" }); }
};
