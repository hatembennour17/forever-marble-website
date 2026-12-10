import assert from "node:assert/strict";
import { test } from "node:test";
import { validateAttachments } from "../netlify/functions/_lib/estimate-attachments";
import { validEmail, validPhone, validZip } from "../app/lib/estimate-validation";
import download from "../netlify/functions/estimate-file.mjs";
test("email and ZIP validation reject malformed values and preserve ZIP leading zeros", () => {
  for (const value of ["name@example.com", "name+project@example.co.uk"]) assert.equal(validEmail(value), true);
  for (const value of ["x@y", "a@.com", "a b@example.com", "a@example..com"]) assert.equal(validEmail(value), false);
  for (const value of ["00123", "19103-1234"]) assert.equal(validZip(value), true);
  for (const value of ["", "1234", "123456", "19103-abcd"]) assert.equal(validZip(value), false);
});
test("multiple attachments retain metadata and reject invalid content or excessive uploads", () => {
  const pdf = { name: "plan.pdf", data: Buffer.from("%PDF-1.7\nTest only").toString("base64") };
  const png = { name: "photo.png", data: Buffer.from([137,80,78,71,13,10,26,10,0]).toString("base64") };
  const result = validateAttachments([pdf, png]);
  assert.equal(result.length, 2);
  assert.equal(result[0].attachment.contentType, "application/pdf");
  assert.notEqual(result[0].attachment.id, result[1].attachment.id);
  assert.throws(() => validateAttachments([{ ...pdf, name: "script.html" }]));
  assert.throws(() => validateAttachments([{ ...pdf, data: Buffer.from("not PDF").toString("base64") }]));
  assert.throws(() => validateAttachments(Array(6).fill(pdf)));
  assert.throws(() => validateAttachments([{ ...pdf, data: Buffer.alloc(3 * 1024 * 1024 + 1).toString("base64") }]));
  assert.deepEqual(validateAttachments(undefined), []);
});
test("estimate file downloads require an authenticated admin session", async () => {
  const response = await download(new Request("https://example.test/.netlify/functions/estimate-file?estimate=test&file=test"));
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("cache-control"), "no-store");
});

 test("phone accepts only US digits, never letters or punctuation", () => {
 for (const value of ["2152038666", "12152038666"]) assert.equal(validPhone(value), true);
 for (const value of ["wwww", "215-203-8666", "+12152038666", "123", "1111111111", "2152038666x", "215203866666"]) assert.equal(validPhone(value), false);
 });
