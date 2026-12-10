import assert from "node:assert/strict";
import { test } from "node:test";
import { sendEstimateEmail } from "../netlify/functions/_lib/estimate-email";

const lead = { id: "test-id", createdAt: "2026-12-04T12:00:00Z", name: "Test", phone: "2025550147", email: "test@example.com", address: "123 Test Street, Philadelphia, PA 19103", zipCode: "19103", project: "Kitchen", material: "Quartz", message: "Test only", attribution: { utm_source: "google", utm_medium: "cpc", utm_campaign: "20800285806", landingPath: "/", capturedAt: "2026-12-04T12:00:00Z" } };
const env = { RESEND_API_KEY: "test-only", ESTIMATE_EMAIL_FROM: "Estimates <estimates@example.com>", ESTIMATE_NOTIFY_EMAILS: "owner@example.com" };
test("missing settings produce a visible setup state without making a request", async () => {
  assert.equal((await sendEstimateEmail(lead, { env: {}, fetcher: async () => { throw Error("Unexpected request"); } })).status, "not-configured");
});
test("send to configured business recipient with attribution, reply-to and idempotency", async () => {
  const result = await sendEstimateEmail(lead, { env, fetcher: async (url, init) => {
    assert.equal(url, "https://api.resend.com/emails");
    const body = JSON.parse(String(init?.body));
    assert.deepEqual(body.to, ["owner@example.com"]);
    assert.equal(body.reply_to, lead.email);
    assert.ok(body.text.includes(`Project address: ${lead.address}`));
    assert.ok(body.text.includes(`ZIP code: ${lead.zipCode}`));
    assert.match(body.text, /Source: Google Ads/);
    assert.match(body.text, /20800285806/);
    assert.equal((init?.headers as Record<string, string>)["Idempotency-Key"], "estimate-test-id");
    return new Response('{"id":"email-id"}');
  } });
  assert.equal(result.status, "accepted"); assert.equal(result.providerId, "email-id");
});
test("rejections and ambiguous outcomes are never presented as delivered", async () => {
  assert.equal((await sendEstimateEmail(lead, { env, fetcher: async () => new Response("rejected", { status: 403 }) })).status, "failed");
  assert.equal((await sendEstimateEmail(lead, { env, fetcher: async () => new Response("unavailable", { status: 503 }) })).status, "unknown");
  assert.equal((await sendEstimateEmail(lead, { env, fetcher: async () => { throw Error("network"); } })).status, "unknown");
  assert.equal((await sendEstimateEmail(lead, { env, fetcher: async () => new Response('{}') })).status, "unknown");
});


test("uploaded documents are included as real email attachments", async () => {
  const attachments = [{ filename: "plan.pdf", content: Buffer.from("%PDF-1.7 test").toString("base64") }];
  const result = await sendEstimateEmail(lead, { env, attachments, fetcher: async (_url, init) => {
    assert.deepEqual(JSON.parse(String(init?.body)).attachments, attachments);
    return Response.json({ id: "attachment-test" });
  } });
  assert.equal(result.status, "accepted");
});
