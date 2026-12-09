"use client";

import { parseJudgementText } from "./debate";
import { mockDebaterStream, mockJudgeStream } from "./mockClient";
import { debaterPrompt, judgePrompt } from "./prompts";
import { DEMO_ENDPOINT_ID, FORMAT_MAP } from "./providers";
import {
  acquireKeySlot,
  bucketKeyFor,
  DEFAULT_MAX_CONCURRENT,
  DEFAULT_MAX_PER_MINUTE,
  noteRateLimitCooldown,
  type SlotLease,
} from "./rateLimitQueue";
import type { CustomEndpoint, DebateConfig, JudgeScore, ScheduleStep, Turn } from "./types";

export interface ResolvedEndpoint {
  id: string;
  name: string;
  format: "openai" | "gemini" | "anthropic" | "mock";
  baseUrl: string;
  model: string;
  apiKey: string;
  bucketKey: string;
  maxConcurrent: number;
  maxPerMinute: number;
}

export interface ChatRequest {
  endpoint: ResolvedEndpoint;
  system: string;
  prompt: string;
  temperature?: number;
  json?: boolean;
  maxTokens?: number;
  priority?: number;
  signal?: AbortSignal;
  onQueued?: () => void;
  onActive?: () => void;
  mock?: () => AsyncGenerator<string>;
}

const MAX_RATE_LIMIT_RETRIES = 4;

function normalizeLimit(val: number | undefined, fallback: number): number {
  if (typeof val !== "number" || Number.isNaN(val) || val < 0) return fallback;
  return Math.floor(val);
}

export function resolveClientEndpoint(
  endpointId: string | undefined,
  endpoints: CustomEndpoint[],
  direct?: CustomEndpoint,
): ResolvedEndpoint {
  if (endpointId === DEMO_ENDPOINT_ID) {
    return {
      id: DEMO_ENDPOINT_ID,
      name: "Simulasi Demo",
      format: "mock",
      baseUrl: "",
      model: "demo",
      apiKey: "",
      bucketKey: "__mock__",
      maxConcurrent: 0,
      maxPerMinute: 0,
    };
  }
  const found = direct ?? endpoints.find((e) => e.id === endpointId);
  if (!found) {
    throw new Error("Koneksi AI kustom tidak ditemukan. Tambahkan atau pilih ulang AI di Kelola AI (API).");
  }
  const baseUrl = found.baseUrl?.trim() || FORMAT_MAP[found.format]?.defaultBaseUrl || "";
  const model = found.model?.trim() || "";
  if (!model) throw new Error(`Model ID pada "${found.name || "AI Kustom"}" belum diisi.`);
  if (!baseUrl) throw new Error(`Base URL API pada "${found.name || "AI Kustom"}" belum diisi.`);

  const apiKey = found.apiKey?.trim() || "";
  const bucketKey = bucketKeyFor(apiKey, baseUrl, found.format);

  // Combine limits across all endpoints sharing the same API key bucket (strictest positive limit wins)
  const peers = endpoints.filter((e) => {
    const bUrl = e.baseUrl?.trim() || FORMAT_MAP[e.format]?.defaultBaseUrl || "";
    return bucketKeyFor(e.apiKey?.trim() || "", bUrl, e.format) === bucketKey;
  });
  const candidates = peers.length > 0 && !direct ? peers : [found];

  const concVals = candidates.map((e) => normalizeLimit(e.maxConcurrent, DEFAULT_MAX_CONCURRENT)).filter((n) => n > 0);
  const rpmVals = candidates.map((e) => normalizeLimit(e.maxPerMinute, DEFAULT_MAX_PER_MINUTE)).filter((n) => n > 0);

  const maxConcurrent = concVals.length > 0 ? Math.min(...concVals) : 0;
  const maxPerMinute = rpmVals.length > 0 ? Math.min(...rpmVals) : 0;

  return {
    id: found.id,
    name: found.name || model,
    format: found.format,
    baseUrl,
    model,
    apiKey,
    bucketKey,
    maxConcurrent,
    maxPerMinute,
  };
}

/**
 * Fetches directly from the browser first; if blocked by CORS and an edge proxy
 * (`/api/proxy` on Cloudflare Pages) is available, automatically retries via the proxy.
 */
async function smartFetch(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal?: AbortSignal,
): Promise<Response> {
  const payload = JSON.stringify(body);
  try {
    return await fetch(url, {
      method: "POST",
      headers,
      body: payload,
      signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
    try {
      const proxied = await fetch(`${basePath}/api/proxy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, headers, body }),
        signal,
      });
      if (proxied.status !== 404 && proxied.status !== 405) {
        return proxied;
      }
    } catch {
      /* ignore proxy fallback error and throw descriptive CORS message below */
    }
    throw new Error(
      `Gagal menghubungi endpoint (${(err as Error).message}). Pastikan URL benar dan penyedia API mengizinkan akses browser (CORS), atau deploy lewat Cloudflare Pages agar proxy aktif.`,
    );
  }
}

function parseRetryAfterMs(res: Response, attempt: number): number {
  const raw = res.headers.get("retry-after");
  if (raw) {
    const secs = Number(raw.trim());
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(60_000, Math.ceil(secs * 1000) + 500);
    }
    const dateMs = Date.parse(raw);
    if (Number.isFinite(dateMs) && dateMs > Date.now()) {
      return Math.min(60_000, dateMs - Date.now() + 500);
    }
  }
  return Math.min(30_000, 6_000 * (attempt + 1));
}

function isRateLimitErrorText(msg: string): boolean {
  return /429|rate[_\s-]?limit|too many|concurren|batas|antrian|quota|overload/i.test(msg);
}

/**
 * Acquires a per-key concurrency & RPM slot, performs the HTTP request, and if
 * the server still returns HTTP 429 / 503 / 529, releases the slot, sets a key
 * cooldown, and automatically re-queues up to MAX_RATE_LIMIT_RETRIES times.
 */
async function fetchWithKeyQueue(
  req: ChatRequest,
  url: string,
  headers: Record<string, string>,
  body: unknown,
): Promise<{ res: Response; lease: SlotLease }> {
  const { endpoint } = req;
  for (let attempt = 0; ; attempt++) {
    const lease = await acquireKeySlot({
      bucketKey: endpoint.bucketKey,
      maxConcurrent: endpoint.maxConcurrent,
      maxPerMinute: endpoint.maxPerMinute,
      priority: req.priority ?? 0,
      signal: req.signal,
      onQueued: req.onQueued,
      onActive: req.onActive,
    });

    let res: Response;
    try {
      res = await smartFetch(url, headers, body, req.signal);
    } catch (e) {
      lease.release();
      throw e;
    }

    if (res.ok) {
      return { res, lease };
    }

    // Inspect error body before deciding whether to auto-requeue or surface error
    let detail = "";
    try {
      const txt = await res.text();
      try {
        const j = JSON.parse(txt);
        detail = j?.error?.message || j?.message || j?.error || txt;
      } catch {
        detail = txt;
      }
    } catch {
      /* ignore */
    }

    const rateLimited =
      res.status === 429 ||
      res.status === 503 ||
      res.status === 529 ||
      (res.status >= 400 && isRateLimitErrorText(String(detail)));

    if (rateLimited && attempt < MAX_RATE_LIMIT_RETRIES && !req.signal?.aborted) {
      const waitMs = parseRetryAfterMs(res, attempt);
      noteRateLimitCooldown(endpoint.bucketKey, waitMs);
      lease.release();
      continue;
    }

    lease.release();
    throw new Error(`${endpoint.name} (${res.status}): ${String(detail).slice(0, 400)}`);
  }
}

async function* sseData(res: Response): AsyncGenerator<string> {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let idx: number;
    while ((idx = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (line.startsWith("data:")) {
        const data = line.slice(5).trim();
        if (data) yield data;
      }
    }
  }
  const last = buf.trim();
  if (last.startsWith("data:")) yield last.slice(5).trim();
}

const isReasoningModel = (model: string) => /^(o\d|gpt-5)/i.test(model);

function buildOpenAIUrl(baseUrl: string) {
  const clean = baseUrl.replace(/\/+$/, "");
  if (/\/chat\/completions$/i.test(clean)) return clean;
  return `${clean}/chat/completions`;
}

function buildAnthropicUrl(baseUrl: string) {
  const clean = baseUrl.replace(/\/+$/, "");
  if (/\/messages$/i.test(clean)) return clean;
  if (/\/v1$/i.test(clean)) return `${clean}/messages`;
  return `${clean}/v1/messages`;
}

async function openaiCompatible(req: ChatRequest): Promise<AsyncGenerator<string>> {
  const { endpoint } = req;
  const url = buildOpenAIUrl(endpoint.baseUrl);
  const body: Record<string, unknown> = {
    model: endpoint.model,
    stream: true,
    messages: [
      { role: "system", content: req.system },
      { role: "user", content: req.prompt },
    ],
  };
  if (typeof req.maxTokens === "number" && !isReasoningModel(endpoint.model)) {
    body.max_tokens = req.maxTokens;
  }
  if (!isReasoningModel(endpoint.model) && typeof req.temperature === "number") {
    body.temperature = req.temperature;
  }
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (endpoint.apiKey) headers.Authorization = `Bearer ${endpoint.apiKey}`;
  if (/openrouter\.ai/i.test(url)) {
    headers["HTTP-Referer"] = typeof window !== "undefined" ? window.location.origin : "https://github.com";
    headers["X-Title"] = "Arena Debat AI";
  }

  const { res, lease } = await fetchWithKeyQueue(req, url, headers, body);

  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json") && !ct.includes("event-stream")) {
    try {
      const j = await res.json();
      const content = j?.choices?.[0]?.message?.content ?? "";
      return (async function* () {
        try {
          if (content) yield String(content);
        } finally {
          lease.release();
        }
      })();
    } catch (e) {
      lease.release();
      throw e;
    }
  }

  return (async function* () {
    try {
      for await (const data of sseData(res)) {
        if (data === "[DONE]") return;
        let j;
        try {
          j = JSON.parse(data);
        } catch {
          continue;
        }
        if (j.error) {
          const msg = j.error.message ?? JSON.stringify(j.error);
          if (isRateLimitErrorText(String(msg))) {
            noteRateLimitCooldown(endpoint.bucketKey, 8_000);
          }
          throw new Error(`${endpoint.name}: ${msg}`);
        }
        const delta = j.choices?.[0]?.delta?.content ?? j.choices?.[0]?.message?.content;
        if (delta) yield String(delta);
      }
    } finally {
      // Hold the concurrency slot until the entire SSE stream closes!
      lease.release();
    }
  })();
}

async function anthropic(req: ChatRequest): Promise<AsyncGenerator<string>> {
  const { endpoint } = req;
  if (!endpoint.apiKey) throw new Error(`API key pada "${endpoint.name}" belum diisi.`);
  const url = buildAnthropicUrl(endpoint.baseUrl);
  const body: Record<string, unknown> = {
    model: endpoint.model,
    max_tokens: req.maxTokens ?? 2048,
    stream: true,
    system: req.system,
    messages: [{ role: "user", content: req.prompt }],
  };
  if (typeof req.temperature === "number") body.temperature = Math.min(1, req.temperature);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "x-api-key": endpoint.apiKey,
    "anthropic-version": "2023-06-01",
    "anthropic-dangerous-direct-browser-access": "true",
  };

  const { res, lease } = await fetchWithKeyQueue(req, url, headers, body);
  return (async function* () {
    try {
      for await (const data of sseData(res)) {
        let j;
        try {
          j = JSON.parse(data);
        } catch {
          continue;
        }
        if (j.type === "error") throw new Error(`${endpoint.name}: ${j.error?.message ?? "error"}`);
        if (j.type === "content_block_delta" && j.delta?.type === "text_delta") yield j.delta.text as string;
        if (j.type === "message_stop") return;
      }
    } finally {
      lease.release();
    }
  })();
}

async function gemini(req: ChatRequest): Promise<AsyncGenerator<string>> {
  const { endpoint } = req;
  if (!endpoint.apiKey) throw new Error(`API key pada "${endpoint.name}" belum diisi.`);
  const cleanBase = endpoint.baseUrl.replace(/\/+$/, "");
  const generationConfig: Record<string, unknown> = {};
  if (typeof req.temperature === "number") generationConfig.temperature = req.temperature;
  if (typeof req.maxTokens === "number") generationConfig.maxOutputTokens = req.maxTokens;
  if (req.json) generationConfig.responseMimeType = "application/json";

  const url = `${cleanBase}/models/${encodeURIComponent(endpoint.model)}:streamGenerateContent?alt=sse`;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "x-goog-api-key": endpoint.apiKey,
  };
  const body = {
    systemInstruction: { parts: [{ text: req.system }] },
    contents: [{ role: "user", parts: [{ text: req.prompt }] }],
    generationConfig,
  };

  const { res, lease } = await fetchWithKeyQueue(req, url, headers, body);
  return (async function* () {
    try {
      for await (const data of sseData(res)) {
        let j;
        try {
          j = JSON.parse(data);
        } catch {
          continue;
        }
        if (j.error) throw new Error(`${endpoint.name}: ${j.error.message}`);
        const parts = j.candidates?.[0]?.content?.parts ?? [];
        for (const p of parts) if (p.text && !p.thought) yield p.text as string;
      }
    } finally {
      lease.release();
    }
  })();
}

export async function streamClientChat(req: ChatRequest): Promise<AsyncGenerator<string>> {
  switch (req.endpoint.format) {
    case "openai":
      return openaiCompatible(req);
    case "anthropic":
      return anthropic(req);
    case "gemini":
      return gemini(req);
    case "mock":
      if (!req.mock) throw new Error("Mode simulasi tidak tersedia.");
      req.onActive?.();
      return req.mock();
  }
}

export async function completeClientChat(req: ChatRequest): Promise<string> {
  let out = "";
  for await (const chunk of await streamClientChat(req)) out += chunk;
  return out;
}

export async function streamDebaterTurn(
  config: DebateConfig,
  prior: Turn[],
  step: ScheduleStep,
  endpoints: CustomEndpoint[],
  signal?: AbortSignal,
  lifecycle?: { onQueued?: () => void; onActive?: () => void },
): Promise<AsyncGenerator<string>> {
  const debater = config.debaters[step.side];
  const endpoint = resolveClientEndpoint(debater.endpointId, endpoints);
  const { system, prompt } = debaterPrompt(config, prior, step);

  // Retry once via queue if an upstream gateway emitted a mid-stream rate-limit error before yielding tokens
  for (let attempt = 0; ; attempt++) {
    const gen = await streamClientChat({
      endpoint,
      system,
      prompt,
      temperature: debater.temperature,
      priority: 1, // Debater turn takes priority over background judge evaluations
      signal,
      onQueued: lifecycle?.onQueued,
      onActive: lifecycle?.onActive,
      mock: mockDebaterStream(config, step, prior.length),
    });

    if (endpoint.format === "mock") return gen;

    // Peek first chunk so pre-token SSE rate-limit errors can also re-enter queue cleanly
    const iterator = gen[Symbol.asyncIterator]();
    let first: IteratorResult<string>;
    try {
      first = await iterator.next();
    } catch (e) {
      if (!signal?.aborted && attempt < 2 && isRateLimitErrorText((e as Error).message)) {
        continue;
      }
      throw e;
    }

    return (async function* () {
      try {
        if (!first.done) yield first.value;
        while (true) {
          const next = await iterator.next();
          if (next.done) break;
          yield next.value;
        }
      } finally {
        await iterator.return?.(undefined);
      }
    })();
  }
}

export async function evaluateJudgeTurn(
  config: DebateConfig,
  prior: Turn[],
  turn: Turn,
  judgeId: string,
  endpoints: CustomEndpoint[],
  signal?: AbortSignal,
  lifecycle?: { onQueued?: () => void; onActive?: () => void },
): Promise<JudgeScore> {
  const judge = config.judges.find((j) => j.id === judgeId);
  if (!judge) return { judgeId, scores: {}, comment: "", average: NaN, error: "Juri tidak ditemukan." };
  const { system, prompt } = judgePrompt(config, prior, turn, judge);

  let lastErr = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const endpoint = resolveClientEndpoint(judge.endpointId, endpoints);
      const raw = await completeClientChat({
        endpoint,
        system,
        prompt:
          attempt === 0
            ? prompt
            : prompt +
              (config.language === "id"
                ? "\n\nPENTING: balas HANYA satu objek JSON valid."
                : "\n\nIMPORTANT: reply with a single valid JSON object ONLY."),
        temperature: 0.2,
        json: true,
        maxTokens: 1024,
        priority: 0,
        signal,
        onQueued: lifecycle?.onQueued,
        onActive: lifecycle?.onActive,
        mock: mockJudgeStream(config, turn.content),
      });
      const parsed = parseJudgementText(raw, config);
      return { judgeId, ...parsed };
    } catch (e) {
      if (signal?.aborted) throw e;
      lastErr = (e as Error).message;
      if (isRateLimitErrorText(lastErr)) {
        // Queue cooldown was already applied; loop and re-acquire slot cleanly
        continue;
      }
      if (/API key|400|401|403|404|belum diisi|tidak ditemukan|CORS/i.test(lastErr)) break;
    }
  }
  return { judgeId, scores: {}, comment: "", average: NaN, error: lastErr };
}

export async function testCustomEndpoint(
  ep: CustomEndpoint,
  signal?: AbortSignal,
): Promise<{ ok: true; reply: string; latencyMs: number } | { ok: false; error: string }> {
  const t0 = Date.now();
  try {
    const endpoint = resolveClientEndpoint(ep.id, [], ep);
    const reply = await completeClientChat({
      endpoint,
      system: "Reply concisely.",
      prompt: "Reply with the single word: OK",
      temperature: 0,
      maxTokens: 32,
      priority: 1,
      signal,
    });
    return {
      ok: true,
      reply: reply.trim().slice(0, 80) || "OK",
      latencyMs: Date.now() - t0,
    };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
