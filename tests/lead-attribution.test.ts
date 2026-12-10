import { test } from "node:test";
import assert from "node:assert/strict";
import { attributionFromReferrer, attributionFromUrl, attributionLabel, getLeadAttribution, sanitizeAttribution } from "../app/lib/lead-attribution";

test("capture only campaign fields, including Google click identifiers", () => {
  const value = attributionFromUrl("https://forevermarble.net/quartz/?utm_source=google&utm_medium=cpc&utm_campaign=20800285806&utm_term=quartz%20countertops&gclid=click-id&email=private@example.com");
  assert.equal(attributionLabel(value), "Google Ads");
  assert.equal(value?.utm_term, "quartz countertops");
  assert.equal(value?.landingPath, "/quartz/");
  assert.equal((value as any).email, undefined);
  assert.equal(attributionLabel(attributionFromUrl("https://forevermarble.net/?gbraid=braid-id")), "Google Ads");
  assert.equal(attributionLabel(undefined), "Unknown / not recorded");
});

test("discard malformed, expired and unresolved metadata", () => {
  const now = Date.now();
  assert.equal(sanitizeAttribution({ utm_source: "google", capturedAt: "bad" }), undefined);
  assert.equal(sanitizeAttribution({ utm_source: "google", capturedAt: new Date(now - 31 * 86400000).toISOString() }), undefined);
  assert.equal(sanitizeAttribution({ utm_source: "google", capturedAt: new Date(now + 86400000).toISOString() }), undefined);
  const value = sanitizeAttribution({ utm_source: "google", utm_campaign: "{campaignid}", landingPath: "//elsewhere.test/?email=secret", capturedAt: new Date(now).toISOString(), gclid: "x".repeat(1000) });
  assert.equal(value?.utm_campaign, undefined);
  assert.equal(value?.landingPath, "/");
  assert.equal(value?.gclid?.length, 200);
});

test("retain tagged landing across internal navigation; replace on a new tagged visit; tolerate blocked storage", () => {
  const values = new Map<string, string>();
  const browser = { location: { href: "https://forevermarble.net/?utm_source=google&utm_medium=cpc&utm_campaign=20800285806" }, localStorage: { getItem: (key: string) => values.get(key) || null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) } };
  (globalThis as any).window = browser;
  try {
    const first = getLeadAttribution();
    browser.location.href = "https://forevermarble.net/contact-us/";
    assert.deepEqual(getLeadAttribution(), first);
    browser.location.href = "https://forevermarble.net/?utm_source=facebook&utm_medium=paid_social&utm_campaign=new";
    assert.equal(attributionLabel(getLeadAttribution()), "facebook / paid_social");
    browser.localStorage.getItem = () => { throw new Error("blocked"); };
    browser.localStorage.setItem = () => { throw new Error("blocked"); };
    browser.location.href = "https://forevermarble.net/contact-us/?utm_source=google&utm_medium=cpc&utm_campaign=latest";
    assert.equal(getLeadAttribution()?.utm_campaign, "latest");
    browser.location.href = "https://forevermarble.net/contact-us/";
    assert.equal(getLeadAttribution()?.utm_campaign, "latest");
  } finally { delete (globalThis as any).window; }
});


test("Google Ads reporting fallback starts December 4 in New York and preserves recorded sources", () => {
  assert.equal(attributionLabel(undefined, "2026-12-04T04:59:59Z"), "Unknown / not recorded");
  assert.equal(attributionLabel(undefined, "2026-12-04T05:00:00Z"), "Google Ads -f");
  assert.equal(attributionLabel(undefined, "bad-date"), "Unknown / not recorded");
  const facebook = attributionFromUrl("https://forevermarble.net/?utm_source=facebook&utm_medium=social");
  assert.equal(attributionLabel(facebook, "2026-12-10T12:00:00Z"), "facebook / social");
});


test("detect ordinary Google search referrals without retaining search queries", () => {
  for (const host of ["www.google.com", "google.co.uk", "www.google.ca", "www.google.com.au"]) {
    const source = attributionFromReferrer("https://" + host + "/search?q=private-search", "https://forevermarble.net/quartz/?email=private");
    assert.equal(attributionLabel(source), "Google / organic");
    assert.equal(source?.landingPath, "/quartz/");
    assert.ok(!JSON.stringify(source).includes("private"));
  }
  for (const referrer of ["", "bad URL", "https://google.com.evil.test/search", "https://mail.google.com/", "https://www.google.com/maps", "https://forevermarble.net/contact-us/"]) {
    assert.equal(attributionFromReferrer(referrer, "https://forevermarble.net/"), undefined);
  }
});

test("Google referrer survives internal navigation while explicit ad tags take priority", () => {
  const values = new Map<string, string>();
  const browser = { location: { href: "https://forevermarble.net/quartz/" }, localStorage: { getItem: (key: string) => values.get(key) || null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) } };
  (globalThis as any).window = browser;
  (globalThis as any).document = { referrer: "https://www.google.com/search?q=countertops" };
  try {
    assert.equal(attributionLabel(getLeadAttribution()), "Google / organic");
    browser.location.href = "https://forevermarble.net/contact-us/";
    assert.equal(attributionLabel(getLeadAttribution()), "Google / organic");
    browser.location.href = "https://forevermarble.net/?gclid=test-click";
    assert.equal(attributionLabel(getLeadAttribution()), "Google Ads");
    browser.location.href = "https://forevermarble.net/contact-us/";
    assert.equal(attributionLabel(getLeadAttribution()), "Google Ads");
  } finally { delete (globalThis as any).window; delete (globalThis as any).document; }
});
