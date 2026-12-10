import assert from "node:assert/strict";
import { test } from "node:test";
import { setEnvironmentContext } from "@netlify/blobs";
import estimates from "../netlify/functions/estimates.mjs";
import { createSession } from "../netlify/functions/_lib/admin";

test("archive is confirmed and survives reload without stale cached reads", async () => {
  const originalFetch = globalThis.fetch;
  const originalSecret = process.env.SESSION_SECRET;
  const context = process.env.NETLIFY_BLOBS_CONTEXT;
  process.env.SESSION_SECRET = "status-test-only-secret-at-least-32-chars";
  setEnvironmentContext({ siteID: "test-site", token: "test-only", edgeURL: "https://cached.test", uncachedEdgeURL: "https://uncached.test" });
  const lead = { id: "test-lead", createdAt: "2026-12-10T12:00:00Z", name: "TEST", status: "New" };
  const files = new Map<string, any>([["estimates/test-lead.json", lead]]);
  const reads: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.ok(["cached.test", "uncached.test"].includes(url.hostname), "No external network requests");
    const key = decodeURIComponent(url.pathname.split("/site:forever-marble-admin/")[1] || "");
    if (init?.method?.toLowerCase() === "put") { files.set(key, JSON.parse(String(init.body))); return new Response("", { status: 200 }); }
    reads.push(url.hostname);
    // Simulate a stale edge that would otherwise revert an archive to New.
    if (!key) return Response.json({ blobs: [{ key: "estimates/test-lead.json" }], directories: [] });
    if (url.hostname === "cached.test" && key.startsWith("estimates/")) return Response.json(lead);
    return files.has(key) ? Response.json(files.get(key)) : new Response(null, { status: 404 });
  };
  try {
    const cookie = `fm_admin=${createSession({ id: "test-user", email: "test@example.com", role: "admin" })}`;
    const patch = await estimates(new Request("https://example.test/.netlify/functions/estimates", { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ id: "test-lead", status: "Archived" }) }));
    assert.equal(patch.status, 200);
    assert.equal((await patch.json()).status, "Archived");
    const reload = await estimates(new Request("https://example.test/.netlify/functions/estimates", { headers: { cookie } }));
    assert.equal(reload.status, 200);
    assert.equal((await reload.json()).estimates[0].status, "Archived");
    assert.ok(reads.every(host => host === "uncached.test"));
    const denied = await estimates(new Request("https://example.test/.netlify/functions/estimates", { method: "PATCH", body: JSON.stringify({ id: "test-lead", status: "New" }) }));
    assert.equal(denied.status, 401);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalSecret === undefined) delete process.env.SESSION_SECRET; else process.env.SESSION_SECRET = originalSecret;
    if (context === undefined) delete process.env.NETLIFY_BLOBS_CONTEXT; else process.env.NETLIFY_BLOBS_CONTEXT = context;
  }
});
