import { dataStore, requireSession } from "./_lib/admin.js";
export default async (request: Request) => {
  const headers = { "cache-control": "no-store", "x-content-type-options": "nosniff" };
  if (request.method !== "GET") return new Response(null, { status: 405, headers });
  if (!requireSession(Object.fromEntries(request.headers.entries()))) return new Response("Sign in to the website admin to download estimate files.", { status: 401, headers });
  const url = new URL(request.url);
  const estimateId = url.searchParams.get("estimate") || "";
  const fileId = url.searchParams.get("file") || "";
  if (![estimateId, fileId].every(id => /^[0-9a-f-]{36}$/.test(id))) return new Response(null, { status: 404, headers });
  const store = dataStore("strong");
  const estimate = await store.get(`estimates/${estimateId}.json`, { type: "json" }) as any;
  const file = estimate?.attachments?.find((item: any) => item.id === fileId);
  if (!file) return new Response(null, { status: 404, headers });
  const data = await store.get(`estimate-files/${estimateId}/${fileId}`, { type: "arrayBuffer" });
  if (!data) return new Response(null, { status: 404, headers });
  return new Response(data, { headers: { ...headers, "content-type": file.contentType, "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}` } });
};
