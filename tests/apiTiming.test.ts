// Run with npm run test:api. No provider requests or real credentials.
import { strict as assert } from "node:assert";
import { test, type TestContext } from "node:test";
import { setImmediate as flush } from "node:timers/promises";
import { evaluateJudgeTurn, streamDebaterTurn, testCustomEndpoint } from "../src/lib/clientLlm";
import { buildSchedule, defaultConfig } from "../src/lib/debate";
import type { CustomEndpoint, Turn } from "../src/lib/types";

function setup(t: TestContext, fetchResponse: (init: RequestInit) => Response | Promise<Response>) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 500_000 });
  const ep: CustomEndpoint = {
    id: t.name, name: "Local", format: "openai", baseUrl: "http://127.0.0.1:8765/v1",
    model: "offline", apiKey: t.name, maxConcurrent: 1, maxPerMinute: 12,
  };
  const config = defaultConfig("api", "id", [ep]);
  const step = buildSchedule(config)[0];
  const turn: Turn = { ...step, id: "t1", content: "Pendapat awal.", status: "done", judging: false, judgements: [] };
  const requests: boolean[] = [];
  const notes: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)).stream);
    assert.equal(url, ep.baseUrl + "/chat/completions");
    return fetchResponse(init);
  });
  const advance = async (ms: number) => {
    await flush();
    t.mock.timers.tick(ms);
    await flush();
  };
  const speak = async (signal?: AbortSignal) => {
    const stream = await streamDebaterTurn(config, [], step, [ep], signal, { onStatusNote: (s) => notes.push(s) });
    let result = "";
    for await (const text of stream) result += text;
    return result;
  };
  const judge = () => evaluateJudgeTurn(config, [], turn, config.judges[0].id, [ep]);
  return { advance, speak, judge, ep, requests, notes };
}

function sse() {
  let ctrl: ReadableStreamDefaultController<Uint8Array>;
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    start(c) { ctrl = c; },
    cancel() { cancelled = true; },
  });
  const send = (data: string) => ctrl.enqueue(new TextEncoder().encode(data + "\n\n"));
  const delta = (value: Record<string, string>) => send("data: " + JSON.stringify({ choices: [{ delta: value }] }));
  return {
    response: new Response(body, { headers: { "Content-Type": "text/event-stream" } }),
    send, delta, cancelled: () => cancelled,
  };
}

function silent(init: RequestInit): Promise<Response> {
  return new Promise((_, reject) => {
    init.signal!.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
  });
}

test("HTTP 200 with a 90s first token and a long pause keeps the original request", async (t) => {
  const stream = sse();
  const { speak, advance, requests, notes } = setup(t, () => stream.response);
  const done = speak();
  await advance(42_000);
  stream.delta({ role: "assistant" });
  await advance(48_000);
  assert.deepEqual(requests, [true]);
  assert.match(notes.join(" "), /Terhubung/);
  stream.delta({ content: "Satu " });
  await advance(105_000);
  assert.match(notes.at(-1) ?? "", /Menunggu lanjutan/);
  stream.delta({ content: "jawaban." });
  stream.send("data: [DONE]");
  assert.equal(await done, "Satu jawaban.");
  assert.deepEqual(requests, [true]);
});

test("no response headers within 180s stops the debater with no duplicate POST", async (t) => {
  const { speak, requests, advance } = setup(t, silent);
  const failure = assert.rejects(speak(), /belum merespons.*180 detik/);
  await advance(180_000);
  await failure;
  assert.deepEqual(requests, [true]);
});

test("header time, keep-alives and empty metadata share a finite first-token deadline", async (t) => {
  const stream = sse();
  const { speak, requests, advance } = setup(t, () =>
    new Promise((resolve) => setTimeout(() => resolve(stream.response), 100_000)));
  const failure = assert.rejects(speak(), /terhubung.*180 detik/);
  await advance(100_000);
  stream.send(": heartbeat");
  await advance(79_999);
  stream.delta({ role: "assistant", content: "" });
  assert.equal(stream.cancelled(), false);
  await advance(1);
  await failure;
  assert.equal(stream.cancelled(), true);
  assert.deepEqual(requests, [true]);
});

test("actual reasoning advances the deadline without entering the speech", async (t) => {
  const stream = sse();
  const { speak, advance } = setup(t, () => stream.response);
  const done = speak();
  await advance(145_000);
  stream.delta({ reasoning_content: "private reasoning" });
  await advance(92_000);
  stream.delta({ content: "Terjawab." });
  stream.send('data: {"choices":[{"finish_reason":"stop"}]}');
  await advance(2_000);
  stream.send(": ping");
  await advance(500);
  assert.equal(await done, "Terjawab.");
  assert.ok(stream.cancelled());
});

test("stopping a connected stream releases the only slot and never starts a fallback", async (t) => {
  const stream = sse();
  const { speak, advance, requests } = setup(t, () =>
    requests.length === 1 ? stream.response : Response.json({ choices: [{ message: { content: "Lanjut." } }] }));
  const ac = new AbortController();
  const stopped = assert.rejects(speak(ac.signal), /Dihentikan/);
  await advance(47_000);
  ac.abort();
  await stopped;
  assert.ok(stream.cancelled());
  assert.deepEqual(requests, [true]);
  const resumed = speak();
  await advance(400);
  assert.equal(await resumed, "Lanjut.");
  assert.deepEqual(requests, [true, true]);
});

test("a completed empty stream still supports one slower JSON fallback", async (t) => {
  const { speak, advance, requests } = setup(t, () => {
    if (requests.length === 1) return new Response("data: [DONE]\n\n");
    return new Promise((resolve) => setTimeout(() =>
      resolve(Response.json({ choices: [{ message: { content: "Hasil." } }] })), 100_000));
  });
  const done = speak();
  await advance(400);
  await advance(100_000);
  assert.equal(await done, "Hasil.");
  assert.deepEqual(requests, [true, false]);
});

test("a real HTTP 429 still respects Retry-After and starts a fresh timer after the queue", async (t) => {
  const { speak, advance, requests } = setup(t, () => {
    if (requests.length === 1) return new Response("Busy", { status: 429, headers: { "Retry-After": "12" } });
    return new Promise((resolve) => setTimeout(() =>
      resolve(Response.json({ choices: [{ message: { content: "Selesai." } }] })), 175_000));
  });
  const done = speak();
  await advance(12_000);
  assert.deepEqual(requests, [true]);
  await advance(1_000);
  assert.deepEqual(requests, [true, true]);
  await advance(175_000);
  assert.equal(await done, "Selesai.");
});

test("judge JSON can take longer than 75s and still gets scored once", async (t) => {
  const scores = { logic: 84, evidence: 85, rebuttal: 86, clarity: 87, persuasion: 88 };
  const content = JSON.stringify({ scores, comment: "Tes." });
  const { judge, advance, requests } = setup(t, () => new Promise((resolve) =>
    setTimeout(() => resolve(Response.json({ choices: [{ message: { content } }] })), 110_000)));
  const vote = judge();
  await advance(110_000);
  assert.deepEqual((await vote).scores, scores);
  assert.deepEqual(requests, [false]);
});

test("the judge does not issue three generations on a timeout or a 403", async (t) => {
  const { judge, advance, requests } = setup(t, (init) => requests.length === 1 ? silent(init) :
    Response.json({ error: { message: "Periksa batas IP." } }, { status: 403 }));
  const vote = judge();
  await advance(180_000);
  assert.match((await vote).error ?? "", /180 detik/);
  assert.deepEqual(requests, [false]);
  const rejected = judge();
  await advance(400);
  assert.match((await rejected).error ?? "", /403/);
  assert.deepEqual(requests, [false, false]);
});

test("connection test retains its own 30s budget including the response body", async (t) => {
  const { ep, advance, requests } = setup(t, () => new Promise((resolve) =>
    setTimeout(() => resolve(new Response(new ReadableStream())), 22_000)));
  const result = testCustomEndpoint(ep);
  await advance(22_000);
  await advance(8_000);
  const value = await result;
  assert.ok(!value.ok && /30 detik/.test(value.error));
  assert.deepEqual(requests, [false]);
});

test("a disconnected loopback connector never forwards the prompt to the remote proxy", async (t) => {
  const { speak, requests } = setup(t, () => { throw new TypeError("Failed to fetch"); });
  await assert.rejects(speak(), /penghubung/);
  assert.deepEqual(requests, [true]);
});
