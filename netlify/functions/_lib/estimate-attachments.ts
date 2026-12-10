import { MAX_FILES, MAX_FILE_BYTES, MAX_TOTAL_BYTES, type EstimateAttachment } from "../../../app/lib/estimate-validation.js";
import { randomUUID } from "node:crypto";
export function validateAttachments(input: unknown): { attachment: EstimateAttachment; data: Buffer }[] {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > MAX_FILES) throw Error("Choose up to 5 files.");
  let total = 0;
  return input.map(file => {
    if (!file || typeof file.name !== "string" || typeof file.data !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(file.data) || file.data.length > Math.ceil(MAX_FILE_BYTES / 3) * 4) throw Error("Invalid attachment or file larger than 3 MB.");
    const data = Buffer.from(file.data, "base64");
    total += data.length;
    if (!data.length || data.length > MAX_FILE_BYTES || total > MAX_TOTAL_BYTES) throw Error("Files must be at most 3 MB each and 3 MB combined.");
    const name = file.name.replace(/[\\/\u0000-\u001f\u007f]/g, "_").slice(-150);
    const ext = name.split(".").pop()?.toLowerCase();
    let contentType = "";
    if (["jpg", "jpeg"].includes(ext || "") && data.subarray(0, 3).equals(Buffer.from([255,216,255]))) contentType = "image/jpeg";
    if (ext === "png" && data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) contentType = "image/png";
    if (ext === "webp" && data.toString("ascii",0,4) === "RIFF" && data.toString("ascii",8,12) === "WEBP") contentType = "image/webp";
    if (ext === "pdf" && data.toString("ascii",0,5) === "%PDF-") contentType = "application/pdf";
    if (!contentType) throw Error("Only JPG, PNG, WebP images and PDF files are supported. File contents must match their extension.");
    return { attachment: { id: randomUUID(), name, contentType, size: data.length }, data };
  });
}
