/**
 * Cloudflare Pages Function (`/api/proxy`)
 * Automatically active when deployed on Cloudflare Pages (`*.pages.dev`).
 * Forwards streaming AI requests for custom API providers that do not send browser CORS headers.
 */

interface ProxyPayload {
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export const onRequestOptions = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const onRequestPost = async (context: { request: Request }) => {
  let payload: ProxyPayload;
  try {
    payload = (await context.request.json()) as ProxyPayload;
  } catch {
    return Response.json({ error: "Payload proxy tidak valid." }, { status: 400, headers: CORS_HEADERS });
  }

  let parsed: URL;
  try {
    parsed = new URL(payload.url);
  } catch {
    return Response.json({ error: "URL tujuan tidak valid." }, { status: 400, headers: CORS_HEADERS });
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return Response.json({ error: "Protokol URL tidak didukung." }, { status: 400, headers: CORS_HEADERS });
  }

  const upstream = await fetch(parsed.toString(), {
    method: "POST",
    headers: payload.headers ?? { "Content-Type": "application/json" },
    body: JSON.stringify(payload.body ?? {}),
  });

  const respHeaders = new Headers(CORS_HEADERS);
  const ct = upstream.headers.get("content-type");
  if (ct) respHeaders.set("Content-Type", ct);
  respHeaders.set("Cache-Control", "no-store");

  return new Response(upstream.body, {
    status: upstream.status,
    headers: respHeaders,
  });
};
