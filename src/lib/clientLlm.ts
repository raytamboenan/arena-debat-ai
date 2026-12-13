"use client";

import { parseJudgementText } from "./scoring";
import { mockDebaterStream, mockJudgeStream } from "./mockClient";
import { debaterPrompt, judgePrompt } from "./prompts";
import { splitSpeech } from "./speech";
import { DEMO_ENDPOINT_ID, FORMAT_MAP } from "./providers";
import {
  acquireKeySlot,
  bucketKeyFor,
  DEFAULT_MAX_CONCURRENT,
  DEFAULT_MAX_PER_MINUTE,
  noteRateLimitCooldown,
  type SlotLease,
} from "./rateLimitQueue";
import type { CustomEndpoint, DebateConfig, JudgeScore, ScheduleStep, Speech, Turn } from "./types";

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
  stream?: boolean;
  priority?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  onQueued?: () => void;
  onActive?: () => void;
  onStatusNote?: (note: string) => void;
  mock?: () => AsyncGenerator<string>;
}

const MAX_RATE_LIMIT_RETRIES = 4;
const HEADERS_TIMEOUT_MS = 45_000;
const CHUNK_TIMEOUT_MS = 35_000;
const MEANINGFUL_DATA_TIMEOUT_MS = 40_000;
const NON_STREAM_TIMEOUT_MS = 75_000;

/** Endpoints where SSE streaming stalled once and non-streaming succeeded — skip SSE wait on future turns. */
const nonStreamPreferred = new Set<string>();

class StreamTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StreamTimeoutError";
  }
}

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

/** Creates a combined AbortController that aborts on either caller signal or timeoutMs. */
function withTimeoutSignal(parent: AbortSignal | undefined, timeoutMs: number) {
  const ac = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ac.abort();
  }, timeoutMs);

  const onParentAbort = () => ac.abort();
  if (parent) {
    if (parent.aborted) ac.abort();
    else parent.addEventListener("abort", onParentAbort, { once: true });
  }

  return {
    signal: ac.signal,
    didTimeout: () => timedOut && !parent?.aborted,
    cleanup: () => {
      clearTimeout(timer);
      if (parent) parent.removeEventListener("abort", onParentAbort);
    },
  };
}

/** Reads a single chunk from reader with a watchdog timeout so stalled SSE streams never hang forever. */
async function readWithTimeout(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  timeoutMs: number,
  parentSignal?: AbortSignal,
): Promise<ReadableStreamReadResult<Uint8Array>> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let onAbort: (() => void) | null = null;
  try {
    return await Promise.race([
      reader.read(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new StreamTimeoutError(`Koneksi streaming tidak mengirim data selama ${Math.round(timeoutMs / 1000)} detik.`));
        }, timeoutMs);
        if (parentSignal) {
          if (parentSignal.aborted) {
            reject(new Error("Dihentikan."));
            return;
          }
          onAbort = () => reject(new Error("Dihentikan."));
          parentSignal.addEventListener("abort", onAbort, { once: true });
        }
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    if (parentSignal && onAbort) parentSignal.removeEventListener("abort", onAbort);
  }
}

/** Reads a non-streaming response body as text with a strict deadline so hung sockets cannot stall. */
async function readResponseTextWithTimeout(
  res: Response,
  timeoutMs: number,
  parentSignal?: AbortSignal,
): Promise<string> {
  if (!res.body) return res.text();
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  const deadline = Date.now() + timeoutMs;
  let out = "";
  try {
    while (true) {
      const remaining = Math.max(1_000, deadline - Date.now());
      const { done, value } = await readWithTimeout(reader, remaining, parentSignal);
      if (done) break;
      out += dec.decode(value, { stream: true });
      if (Date.now() > deadline) {
        throw new StreamTimeoutError(`Respons server melebihi batas waktu ${Math.round(timeoutMs / 1000)} detik.`);
      }
    }
    out += dec.decode();
    return out;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

async function smartFetch(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal?: AbortSignal,
  timeoutMs = HEADERS_TIMEOUT_MS,
): Promise<Response> {
  const payload = JSON.stringify(body);
  const guard = withTimeoutSignal(signal, timeoutMs);
  try {
    return await fetch(url, {
      method: "POST",
      headers,
      body: payload,
      signal: guard.signal,
    });
  } catch (err) {
    if (signal?.aborted) throw new Error("Dihentikan.");
    if (guard.didTimeout()) {
      throw new StreamTimeoutError(
        `Server API tidak merespons dalam ${Math.round(timeoutMs / 1000)} detik (timeout).`,
      );
    }
    const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
    const proxyGuard = withTimeoutSignal(signal, timeoutMs);
    try {
      const proxied = await fetch(`${basePath}/api/proxy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, headers, body }),
        signal: proxyGuard.signal,
      });
      if (proxied.status !== 404 && proxied.status !== 405) {
        return proxied;
      }
    } catch {
      /* ignore proxy fallback error */
    } finally {
      proxyGuard.cleanup();
    }
    throw new Error(
      `Gagal menghubungi endpoint (${(err as Error).message}). Pastikan URL benar dan penyedia API mengizinkan akses browser (CORS), atau deploy lewat Cloudflare Pages agar proxy aktif.`,
    );
  } finally {
    guard.cleanup();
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

async function fetchWithKeyQueue(
  req: ChatRequest,
  url: string,
  headers: Record<string, string>,
  body: unknown,
): Promise<{ res: Response; lease: SlotLease }> {
  const { endpoint } = req;
  const timeoutMs = req.timeoutMs ?? (req.stream === false ? NON_STREAM_TIMEOUT_MS : HEADERS_TIMEOUT_MS);

  for (let attempt = 0; ; attempt++) {
    const lease = await acquireKeySlot({
      bucketKey: endpoint.bucketKey,
      maxConcurrent: endpoint.maxConcurrent,
      maxPerMinute: endpoint.maxPerMinute,
      priority: req.priority ?? 0,
      signal: req.signal,
      onQueued: req.onQueued,
      onActive: () => {
        req.onActive?.();
        req.onStatusNote?.(`Menghubungi ${endpoint.name}…`);
      },
    });

    let res: Response;
    try {
      res = await smartFetch(url, headers, body, req.signal, timeoutMs);
    } catch (e) {
      lease.release();
      throw e;
    }

    if (res.ok) {
      return { res, lease };
    }

    let detail = "";
    try {
      const txt = await readResponseTextWithTimeout(res, 15_000, req.signal);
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
      req.onStatusNote?.(
        `Server sibuk (${res.status}), mengantre ulang otomatis (±${Math.ceil(waitMs / 1000)} dtk)…`,
      );
      noteRateLimitCooldown(endpoint.bucketKey, waitMs);
      lease.release();
      continue;
    }

    lease.release();
    throw new Error(`${endpoint.name} (${res.status}): ${String(detail).slice(0, 400)}`);
  }
}

/**
 * Yields SSE `data:` payloads with both a per-chunk timeout AND a meaningful-data
 * deadline (so `: keep-alive` heartbeat comments cannot hang a stalled stream forever).
 * When `state.postFinish` becomes true, continues draining remaining chunks until `[DONE]`/EOF
 * with a short 2.5s idle grace window instead of cutting the stream immediately.
 */
async function* sseData(
  res: Response,
  signal?: AbortSignal,
  state?: { postFinish: boolean },
): AsyncGenerator<string> {
  if (!res.body) return;
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let rawAll = "";
  let yieldedSse = false;
  let lastMeaningfulDataAt = Date.now();

  try {
    while (true) {
      const sinceData = Date.now() - lastMeaningfulDataAt;
      const budget = state?.postFinish
        ? 2_500
        : Math.min(CHUNK_TIMEOUT_MS, Math.max(2_000, MEANINGFUL_DATA_TIMEOUT_MS - sinceData));
      let readResult: ReadableStreamReadResult<Uint8Array>;
      try {
        readResult = await readWithTimeout(reader, budget, signal);
      } catch (e) {
        if (state?.postFinish && e instanceof StreamTimeoutError) {
          break;
        }
        throw e;
      }
      const { done, value } = readResult;
      if (done) break;
      const chunkText = dec.decode(value, { stream: true });
      buf += chunkText;
      if (!yieldedSse && rawAll.length < 200_000) rawAll += chunkText;

      let idx: number;
      while ((idx = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (line.startsWith("data:")) {
          const data = line.slice(5).trim();
          if (data) {
            yieldedSse = true;
            lastMeaningfulDataAt = Date.now();
            yield data;
          }
        }
      }

      if (!state?.postFinish && Date.now() - lastMeaningfulDataAt >= MEANINGFUL_DATA_TIMEOUT_MS) {
        throw new StreamTimeoutError(
          `Server tidak mengirim token selama ${Math.round(MEANINGFUL_DATA_TIMEOUT_MS / 1000)} detik (hanya sinyal keep-alive).`,
        );
      }
    }
    for (const rawLine of buf.split("\n")) {
      const last = rawLine.trim();
      if (last.startsWith("data:")) {
        const data = last.slice(5).trim();
        if (data) {
          yieldedSse = true;
          yield data;
        }
      }
    }
    if (!yieldedSse) {
      const candidate = (rawAll + buf).trim();
      if (candidate.startsWith("{")) {
        yield candidate;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function flattenContentField(val: unknown): string {
  if (typeof val === "string") return val;
  if (Array.isArray(val)) {
    return val
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object") {
          const obj = part as Record<string, unknown>;
          if (obj.type === "thinking" || obj.type === "reasoning") return "";
          if (typeof obj.text === "string") return obj.text;
          if (typeof obj.content === "string") return obj.content;
        }
        return "";
      })
      .join("");
  }
  return "";
}

/** Extracts visible answer text from OpenAI, Responses API, or Anthropic pass-through payloads. */
function extractAnyText(j: Record<string, unknown>): string {
  const choices = j.choices as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(choices) && choices.length > 0) {
    const c0 = choices[0];
    const delta = c0.delta as Record<string, unknown> | undefined;
    if (delta) {
      const dText = flattenContentField(delta.content);
      if (dText) return dText;
    }
    const msg = c0.message as Record<string, unknown> | undefined;
    if (msg) {
      const mText = flattenContentField(msg.content);
      if (mText) return mText;
    }
    if (typeof c0.text === "string" && c0.text) return c0.text;
  }

  // Anthropic SSE pass-through on multi-model gateways
  if (j.type === "content_block_delta") {
    const d = j.delta as Record<string, unknown> | undefined;
    if (d?.type === "text_delta" && typeof d.text === "string") return d.text;
  }

  // OpenAI Responses API pass-through
  if (j.type === "response.output_text.delta" && typeof j.delta === "string") {
    return j.delta;
  }
  if (typeof j.output_text === "string" && j.output_text) {
    return j.output_text;
  }

  // Anthropic non-stream content array
  if (Array.isArray(j.content)) {
    const cText = flattenContentField(j.content);
    if (cText) return cText;
  }

  return "";
}

/** Extracts reasoning/thinking tokens so the UI can show live thinking progress instead of looking frozen. */
function extractReasoningText(j: Record<string, unknown>): string {
  const choices = j.choices as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(choices) && choices.length > 0) {
    const delta = choices[0].delta as Record<string, unknown> | undefined;
    if (delta) {
      const r = delta.reasoning_content ?? delta.reasoning ?? delta.thinking;
      if (typeof r === "string" && r) return r;
    }
  }
  if (j.type === "content_block_delta") {
    const d = j.delta as Record<string, unknown> | undefined;
    if (d?.type === "thinking_delta" && typeof d.thinking === "string") return d.thinking;
  }
  if (j.type === "response.reasoning_summary_text.delta" && typeof j.delta === "string") {
    return j.delta;
  }
  return "";
}

function isTerminalChunk(j: Record<string, unknown>): boolean {
  if (j.type === "message_stop" || j.type === "response.completed") return true;
  const choices = j.choices as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(choices) && choices.length > 0) {
    const fr = choices[0].finish_reason;
    if (typeof fr === "string" && fr.length > 0 && fr !== "null") {
      return true;
    }
  }
  return false;
}

const isStrictOpenAIReasoningModel = (model: string) => /(?:^|\/)(o1|o3|o4|gpt-5)/i.test(model);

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
  const useStream = req.stream !== false;
  const body: Record<string, unknown> = {
    model: endpoint.model,
    stream: useStream,
    messages: [
      { role: "system", content: req.system },
      { role: "user", content: req.prompt },
    ],
  };
  if (typeof req.maxTokens === "number" && !isStrictOpenAIReasoningModel(endpoint.model)) {
    body.max_tokens = req.maxTokens;
  }
  if (!isStrictOpenAIReasoningModel(endpoint.model) && typeof req.temperature === "number") {
    body.temperature = req.temperature;
  }

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (endpoint.apiKey) {
    headers.Authorization = `Bearer ${endpoint.apiKey}`;
    // ZytroAPI recommends x-api-key alongside Bearer and allows `*` headers via CORS
    if (/zytroapi\.my\.id/i.test(url)) {
      headers["x-api-key"] = endpoint.apiKey;
    }
  }
  if (/openrouter\.ai/i.test(url)) {
    headers["HTTP-Referer"] = typeof window !== "undefined" ? window.location.origin : "https://github.com";
    headers["X-Title"] = "Arena Debat AI";
  }

  const { res, lease } = await fetchWithKeyQueue(req, url, headers, body);

  const ct = res.headers.get("content-type") || "";
  if (!useStream || (ct.includes("application/json") && !ct.includes("event-stream"))) {
    try {
      const txt = await readResponseTextWithTimeout(res, NON_STREAM_TIMEOUT_MS, req.signal);
      const j = JSON.parse(txt) as Record<string, unknown>;
      if (j.error) {
        const errObj = j.error as Record<string, unknown>;
        throw new Error(`${endpoint.name}: ${errObj?.message ?? JSON.stringify(j.error)}`);
      }
      const content = extractAnyText(j);
      return (async function* () {
        try {
          if (content) yield content;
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
    let reasoningChars = 0;
    let yieldedText = false;
    let lastProgressAt = Date.now();
    const streamState = { postFinish: false };
    try {
      req.onStatusNote?.(`Menerima aliran respons dari ${endpoint.name}…`);
      for await (const data of sseData(res, req.signal, streamState)) {
        if (data === "[DONE]") return;
        let j: Record<string, unknown>;
        try {
          j = JSON.parse(data) as Record<string, unknown>;
        } catch {
          continue;
        }
        if (j.error) {
          const errObj = j.error as Record<string, unknown>;
          const msg = errObj?.message ?? JSON.stringify(j.error);
          if (isRateLimitErrorText(String(msg))) {
            noteRateLimitCooldown(endpoint.bucketKey, 8_000);
          }
          throw new Error(`${endpoint.name}: ${msg}`);
        }

        const thinkingDelta = extractReasoningText(j);
        if (thinkingDelta && !yieldedText) {
          lastProgressAt = Date.now();
          reasoningChars += thinkingDelta.length;
          req.onStatusNote?.(`${endpoint.name} sedang bernalar… (${reasoningChars} karakter penalaran)`);
        }

        const delta = extractAnyText(j);
        if (delta) {
          lastProgressAt = Date.now();
          yieldedText = true;
          yield delta;
        }

        if (!thinkingDelta && !delta && Date.now() - lastProgressAt > MEANINGFUL_DATA_TIMEOUT_MS) {
          throw new StreamTimeoutError(`Aliran SSE dari ${endpoint.name} tidak berisi token selama 40 detik.`);
        }

        if (isTerminalChunk(j) && yieldedText) {
          streamState.postFinish = true;
        }
      }
    } finally {
      lease.release();
    }
  })();
}

async function anthropic(req: ChatRequest): Promise<AsyncGenerator<string>> {
  const { endpoint } = req;
  if (!endpoint.apiKey) throw new Error(`API key pada "${endpoint.name}" belum diisi.`);
  const url = buildAnthropicUrl(endpoint.baseUrl);
  const useStream = req.stream !== false;
  const body: Record<string, unknown> = {
    model: endpoint.model,
    max_tokens: req.maxTokens ?? 8192,
    stream: useStream,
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

  if (!useStream) {
    try {
      const txt = await readResponseTextWithTimeout(res, NON_STREAM_TIMEOUT_MS, req.signal);
      const j = JSON.parse(txt) as Record<string, unknown>;
      const content = extractAnyText(j);
      return (async function* () {
        try {
          if (content) yield content;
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
    let reasoningChars = 0;
    try {
      for await (const data of sseData(res, req.signal)) {
        let j: Record<string, unknown>;
        try {
          j = JSON.parse(data) as Record<string, unknown>;
        } catch {
          continue;
        }
        if (j.type === "error") {
          const errObj = j.error as Record<string, unknown>;
          throw new Error(`${endpoint.name}: ${errObj?.message ?? "error"}`);
        }
        const thinkingDelta = extractReasoningText(j);
        if (thinkingDelta) {
          reasoningChars += thinkingDelta.length;
          req.onStatusNote?.(`${endpoint.name} sedang bernalar… (${reasoningChars} karakter penalaran)`);
        }
        const delta = extractAnyText(j);
        if (delta) yield delta;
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

  const useStream = req.stream !== false;
  const action = useStream ? "streamGenerateContent?alt=sse" : "generateContent";
  const url = `${cleanBase}/models/${encodeURIComponent(endpoint.model)}:${action}`;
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

  if (!useStream) {
    try {
      const txt = await readResponseTextWithTimeout(res, NON_STREAM_TIMEOUT_MS, req.signal);
      const j = JSON.parse(txt);
      const parts = j?.candidates?.[0]?.content?.parts ?? [];
      const text = parts
        .filter((p: { text?: string; thought?: boolean }) => p.text && !p.thought)
        .map((p: { text: string }) => p.text)
        .join("");
      return (async function* () {
        try {
          if (text) yield text;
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
      for await (const data of sseData(res, req.signal)) {
        let j;
        try {
          j = JSON.parse(data);
        } catch {
          continue;
        }
        if (j.error) throw new Error(`${endpoint.name}: ${j.error.message}`);
        const parts = j.candidates?.[0]?.content?.parts ?? [];
        for (const p of parts) {
          if (p.thought && p.text) {
            req.onStatusNote?.(`${endpoint.name} sedang bernalar…`);
          } else if (p.text) {
            yield p.text as string;
          }
        }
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

const sleepMs = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function cleanDebaterSpeech(raw: string): string {
  const withoutClosedThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  return withoutClosedThink.replace(/<think>[\s\S]*$/i, "").trim();
}

/** Returns true if a debater's speech appears cut off mid-sentence (no terminal punctuation). */
export function isSpeechCutOff(text: string): boolean {
  const trimmed = cleanDebaterSpeech(text);
  if (trimmed.length < 15) return false;
  return !/[.!?…][)"”'’\]*]*\s*$/.test(trimmed);
}

/** Seamlessly finishes a cut-off sentence if an upstream proxy ever truncates a response mid-thought. */
export async function finishCutOffSpeech(
  config: DebateConfig,
  step: ScheduleStep,
  partialText: string,
  endpoints: CustomEndpoint[],
  signal?: AbortSignal,
): Promise<string> {
  const base = cleanDebaterSpeech(partialText);
  if (!isSpeechCutOff(base) || signal?.aborted) return base;

  try {
    const debater = config.debaters[step.side];
    const endpoint = resolveClientEndpoint(debater.endpointId, endpoints);
    if (endpoint.format === "mock") return base;

    const isId = config.language === "id";
    const system = isId
      ? `Kamu adalah "${debater.name}" yang sedang berbicara dalam debat formal tentang "${config.topic}". Kalimat terakhirmu terpotong secara teknis. Tugasmu HANYA melanjutkan tepat dari kata terakhir yang terpotong hingga kalimat tersebut selesai secara utuh (ditambah maksimal 1 kalimat penutup singkat). JANGAN mengulang teks yang sudah ada dan JANGAN memberi komentar meta. Jangan tambahkan fakta, angka atau rujukan baru.`
      : `You are "${debater.name}" speaking in a formal debate on "${config.topic}". Your final sentence was cut off mid-stream. Continue ONLY from the exact cut-off point to finish that sentence cleanly (plus at most 1 brief closing sentence). Do NOT repeat existing text and do NOT add meta commentary. Do not introduce new facts, figures or references.`;

    const tailContext = base.slice(-500);
    const prompt = isId
      ? `Teks pidatomu sejauh ini (terpotong di akhir):\n"${tailContext}"\n\nTuliskan HANYA lanjutan langsung untuk menuntaskan kalimat terakhir tersebut sampai titik akhir:`
      : `Your speech so far (cut off at the end):\n"${tailContext}"\n\nWrite ONLY the direct continuation to finish that last sentence to a proper period:`;

    const rawTail = await completeClientChat({
      endpoint,
      system,
      prompt,
      temperature: 0.4,
      stream: false,
      priority: 1,
      timeoutMs: 35_000,
      signal,
    });

    let tail = splitSpeech(cleanDebaterSpeech(rawTail)).content
      .replace(/^["“”'….\s-]+/, "")
      .trim();
    if (!tail) return base;

    // Remove accidental overlap if the model repeated the last few words of `base`
    const baseLower = base.toLowerCase();
    const tailWords = tail.split(/\s+/);
    for (let k = Math.min(8, tailWords.length); k >= 2; k--) {
      const prefix = tailWords.slice(0, k).join(" ");
      if (baseLower.endsWith(prefix.toLowerCase())) {
        tail = tailWords.slice(k).join(" ").trim();
        break;
      }
    }
    if (!tail) return base;

    const needsSpace = !/\s$/.test(base) && !/^[,.;:!?)]/.test(tail);
    const merged = `${base}${needsSpace ? " " : ""}${tail}`.trim();
    return /[.!?…][)"”'’\]*]*\s*$/.test(merged) ? merged : `${merged}.`;
  } catch {
    return base;
  }
}

/** Only the speech can trigger a continuation. A source URL often ends without a period. */
export async function finalizeDebaterSpeech(
  config: DebateConfig,
  step: ScheduleStep,
  raw: string,
  endpoints: CustomEndpoint[],
  signal?: AbortSignal,
  onContinue?: () => void,
): Promise<Speech> {
  const speech = splitSpeech(cleanDebaterSpeech(raw));
  if (!speech.content) throw new Error("Model tidak mengembalikan naskah lisan.");
  if (!signal?.aborted && isSpeechCutOff(speech.content)) {
    onContinue?.();
    speech.content = await finishCutOffSpeech(config, step, speech.content, endpoints, signal);
  }
  return speech;
}

export async function streamDebaterTurn(
  config: DebateConfig,
  prior: Turn[],
  step: ScheduleStep,
  endpoints: CustomEndpoint[],
  signal?: AbortSignal,
  lifecycle?: {
    onQueued?: () => void;
    onActive?: () => void;
    onStatusNote?: (note: string) => void;
  },
): Promise<AsyncGenerator<string>> {
  const debater = config.debaters[step.side];
  const endpoint = resolveClientEndpoint(debater.endpointId, endpoints);
  const { system, prompt } = debaterPrompt(config, prior, step);

  let useStream = !nonStreamPreferred.has(endpoint.id);
  let fellBackToNonStream = false;

  for (let attempt = 0; attempt < 3; attempt++) {
    let gen: AsyncGenerator<string>;
    try {
      gen = await streamClientChat({
        endpoint,
        system,
        prompt,
        temperature: debater.temperature,
        // Intentionally omit maxTokens so reasoning/thinking models never exhaust token budget mid-sentence
        stream: useStream,
        priority: 1,
        signal,
        onQueued: lifecycle?.onQueued,
        onActive: lifecycle?.onActive,
        onStatusNote: lifecycle?.onStatusNote,
        mock: mockDebaterStream(config, step, prior.length),
      });
    } catch (e) {
      if (!signal?.aborted && useStream && e instanceof StreamTimeoutError) {
        useStream = false;
        fellBackToNonStream = true;
        lifecycle?.onStatusNote?.("Streaming lambat, beralih otomatis ke mode respons langsung (non-stream)…");
        continue;
      }
      throw e;
    }

    if (endpoint.format === "mock") return gen;

    const iterator = gen[Symbol.asyncIterator]();
    let first: IteratorResult<string>;
    try {
      first = await iterator.next();
    } catch (e) {
      await iterator.return?.(undefined).catch(() => {});
      if (signal?.aborted) throw e;
      if (attempt < 2 && isRateLimitErrorText((e as Error).message)) {
        continue;
      }
      if (useStream && e instanceof StreamTimeoutError) {
        useStream = false;
        fellBackToNonStream = true;
        lifecycle?.onStatusNote?.("Aliran SSE tidak merespons, beralih otomatis ke mode non-stream…");
        continue;
      }
      throw e;
    }

    if (first.done && useStream && !signal?.aborted) {
      await iterator.return?.(undefined).catch(() => {});
      useStream = false;
      fellBackToNonStream = true;
      lifecycle?.onStatusNote?.("Respons streaming kosong, mengambil ulang dengan mode non-stream…");
      continue;
    }

    if (!first.done && fellBackToNonStream) {
      nonStreamPreferred.add(endpoint.id);
    }

    return (async function* () {
      const emitChunkSmoothly = async function* (chunk: string) {
        if (chunk.length <= 180) {
          yield chunk;
          return;
        }
        // When non-stream fallback returns a full speech block at once, reveal smoothly like live speaking
        const tokens = chunk.split(/(\s+)/);
        let batch = "";
        let wordCount = 0;
        for (const tok of tokens) {
          if (signal?.aborted) return;
          batch += tok;
          if (/\S/.test(tok)) wordCount++;
          if (wordCount >= 10) {
            yield batch;
            batch = "";
            wordCount = 0;
            await sleepMs(110);
          }
        }
        if (batch) yield batch;
      };

      try {
        if (!first.done) yield* emitChunkSmoothly(first.value);
        while (true) {
          const next = await iterator.next();
          if (next.done) break;
          yield* emitChunkSmoothly(next.value);
        }
      } finally {
        await iterator.return?.(undefined).catch(() => {});
      }
    })();
  }

  throw new Error(`Model "${endpoint.name}" tidak mengembalikan teks setelah beberapa percobaan.`);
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
  // Use stream: false for judges — judge responses are short JSON objects, so non-streaming is faster,
  // cleaner, and avoids SSE buffering/parsing quirks on multi-model proxy gateways!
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
        stream: false,
        priority: 0,
        timeoutMs: NON_STREAM_TIMEOUT_MS,
        signal,
        onQueued: lifecycle?.onQueued,
        onActive: lifecycle?.onActive,
        mock: mockJudgeStream(config, turn.content),
      });
      const parsed = parseJudgementText(raw, config, turn.phase);
      return { judgeId, ...parsed };
    } catch (e) {
      if (signal?.aborted) throw e;
      lastErr = (e as Error).message;
      if (isRateLimitErrorText(lastErr)) {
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
      maxTokens: 64,
      stream: false,
      timeoutMs: 30_000,
      priority: 1,
      signal,
    });
    const trimmed = reply.trim();
    if (!trimmed) {
      return {
        ok: false,
        error: "Server merespons HTTP 200 tetapi isi jawaban kosong. Periksa Model ID atau format protokol endpoint.",
      };
    }
    return {
      ok: true,
      reply: trimmed.slice(0, 80),
      latencyMs: Date.now() - t0,
    };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
