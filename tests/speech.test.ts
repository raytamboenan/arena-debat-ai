import { spokenText, spokenWords } from "../src/lib/spoken";
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { finalizeDebaterSpeech, streamDebaterTurn } from "../src/lib/clientLlm";
import { buildSchedule, countWords, createDebate, defaultConfig, estimateSpeakingSeconds } from "../src/lib/debate";
import { toMarkdown, toReferenceText, toSpeechText } from "../src/lib/export";
import { fullManualDebaterPrompt, fullManualJudgePrompt } from "../src/lib/prompts";
import { restoreDebate, reviseArgument } from "../src/lib/revisions";
import { previewSpeech, referenceMarker, speechOf, splitSpeech } from "../src/lib/speech";
import type { CustomEndpoint, Turn } from "../src/lib/types";

const cfg = defaultConfig();
const spoken = "Nilai kedua kelas naik 25 persen pada 2024. Apakah gurunya sama?";
const ref = "Contoh hipotetis untuk uji coba — https://example.org/kelas";
const raw = `${spoken}\n\n[[REFERENSI]]\n${ref}`;
const sample = (i: number, text: string): Turn => ({
  ...buildSchedule(cfg)[i], id: `t${i}`, ...splitSpeech(text), status: "done", judging: false, judgements: [],
});

test("manual paste separates references before counting words and estimating speech duration", () => {
  const speech = splitSpeech(raw);
  assert.deepEqual(speech, { content: spoken, references: ref });
  assert.equal(countWords(speech.content), countWords(spoken));
  assert.equal(estimateSpeakingSeconds(speech.content), estimateSpeakingSeconds(spoken));
  assert.equal(splitSpeech("  [[REFERENSI]]\nSumber saja").content, "");
  assert.equal(splitSpeech("Sumber daya kita terbatas.").content, "Sumber daya kita terbatas.");
  assert.equal(splitSpeech("Pendapatan turun 3,5% (dibandingkan 2023).").content, "Pendapatan turun 3,5% (dibandingkan 2023).");
  assert.equal(splitSpeech("Pasal 10 ayat (2) berlaku.").content, "Pasal 10 ayat (2) berlaku.");
  assert.deepEqual(speechOf(speech), speech);
});

test("manual variants and formatted bibliographies never join the spoken part", () => {
  for (const label of ["**[[REFERENSI]]**", "[[REFERENCES]]", "## References", "Sumber:", "**Referensi:**",
    "### Referensi (tidak dibacakan):", "Daftar pustaka", "--- SOURCES ---"]) {
    assert.deepEqual(splitSpeech(`**Naskah pidato:**\r\n${spoken}\r\n---\r\n${label}\r\n${ref}`),
      { content: spoken, references: ref }, label);
  }
  const old = splitSpeech(`${spoken} [1]\n\n[1] ${ref}`);
  assert.equal(old.content, spoken);
  assert.ok(old.references?.includes(ref));
  const embedded = splitSpeech("Ada perbedaan (Smith et al., 2024). Lihat [hasilnya](https://example.org/hasil).");
  assert.equal(embedded.content, "Ada perbedaan. Lihat hasilnya.");
  assert.match(embedded.references!, /Smith et al\., 2024/);
  assert.match(embedded.references!, /example.org/);
  assert.equal(splitSpeech("Angka itu naik. (https://example.org/data).").content, "Angka itu naik.");
  assert.equal(splitSpeech("Itu temuannya. doi:10.1234/abcd.").content, "Itu temuannya.");
});

test("the live preview never displays a split marker or its trailing notes", () => {
  for (const marker of Object.values(referenceMarker)) {
    const tail = `\n\n${marker}\n${ref}`;
    for (let i = 0; i <= tail.length; i++) {
      assert.equal(previewSpeech(spoken + tail.slice(0, i)), spoken);
    }
  }
});

test("speech and source notes are distinguished in both languages and all phases", () => {
  for (const lang of ["id", "en"] as const) {
    const config = defaultConfig("manual", lang);
    const prior = sample(0, raw);
    const current = sample(1, "Balasan.\n[[REFERENCES]]\nReply source");
    for (const step of buildSchedule(config)) {
      const prompt = fullManualDebaterPrompt(config, [prior], step);
      assert.ok(prompt.includes(referenceMarker[lang]));
      assert.ok(prompt.includes(ref));
      assert.match(prompt, lang === "id" ? /tidak diucapkan/ : /not spoken/);
      assert.match(prompt, lang === "id" ? /hanya berlaku untuk ucapan/ : /apply to speech alone/);
    }
    const judge = fullManualJudgePrompt(config, [prior], current, "J");
    assert.ok(judge.includes(ref));
    assert.ok(judge.includes("Reply source"));
    assert.match(judge, lang === "id" ? /sitasi tidak dibacakan/ : /unspoken citations/);
  }
});

test("only completed, current speech reaches voices and video, with separate editorial downloads", () => {
  const debate = createDebate({ ...cfg, sources: { topic: cfg.topic, text: "Shared only" } });
  const a = sample(0, raw);
  a.judgements = [{ judgeId: "J", average: 80, scores: {}, comment: "Judge only" }];
  const b = { ...sample(1, "Legacy"), content: "Kelasnya berbeda.\n## Referensi\nLegacy only" };
  const partial: Turn = { ...sample(2, "Streaming only"), status: "streaming" };
  const error: Turn = { ...sample(3, "Error only"), status: "error" };
  debate.turns = [a, b, partial, error];
  const original = JSON.stringify(debate);
  assert.equal(toSpeechText(debate), spoken + "\n\nKelasnya berbeda.");
  const video = toMarkdown(debate, "video");
  assert.ok(video.includes("### Pembukaan — " + cfg.debaters[0].name));
  assert.ok(video.includes(spoken));
  assert.doesNotMatch(video, /Shared only|Judge only|Legacy only|example.org|Streaming only|Error only/);
  const full = toMarkdown(debate);
  const [before, transcript] = full.split("## Transkrip");
  assert.ok(before.includes(ref) && before.includes("Legacy only"));
  assert.doesNotMatch(transcript, /Legacy only|example.org/);
  assert.match(transcript, /Judge only/);
  const references = toReferenceText(debate);
  assert.ok(references.includes(ref) && references.includes("Shared only") && references.includes("Legacy only"));
  assert.ok(references.includes(cfg.debaters[1].name));
  assert.ok(!references.includes(spoken));
  assert.equal(JSON.stringify(debate), original);
  assert.equal(toReferenceText(createDebate(cfg)), "");
});

test("source-only edits archive the previous references and judgments, including after JSON restore", () => {
  const turn = sample(0, raw);
  turn.judgements = [{ judgeId: cfg.judges[0].id, average: 80, scores: {}, comment: "Old vote" }];
  assert.equal(reviseArgument(turn, speechOf(turn)), turn);
  const revised = reviseArgument(turn, { content: spoken, references: "Updated source" });
  const saved = restoreDebate(JSON.parse(JSON.stringify({ ...createDebate(cfg), turns: [revised] })));
  assert.equal(saved.turns[0].judgements.length, 0);
  assert.equal(saved.turns[0].references, "Updated source");
  const revision = saved.turns[0].revisions![0];
  assert.ok(revision.kind === "argument");
  assert.equal(revision.references, ref);
  assert.equal(revision.judgements[0].comment, "Old vote");
  assert.equal(toSpeechText(saved), spoken);
  assert.ok(!toReferenceText(saved).includes(ref));
  assert.equal(reviseArgument(revised, { content: spoken, references: "" }).references, undefined);
});

test("mocked API stream and continuation keep references outside spoken text", async (t) => {
  const endpoint: CustomEndpoint = {
    id: "offline", name: "Test", format: "openai", baseUrl: "https://example.invalid/v1",
    model: "dummy", apiKey: "", maxPerMinute: 0, maxConcurrent: 0,
  };
  const config = defaultConfig("api", "id", [endpoint]);
  const step = buildSchedule(config)[0];
  const requests: string[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    requests.push(String(init.body));
    if (requests.length === 1) {
      const chunks = [spoken, "\n[[REF", "ERENSI]]\n", ref];
      const stream = chunks.map((content) => "data: " + JSON.stringify({ choices: [{ delta: { content } }] }) + "\n\n");
      return new Response(stream.join("") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
    }
    return Response.json({ choices: [{ message: { content: "sama.\n[[REFERENSI]]\nUnwanted new note" } }] });
  });
  let response = "";
  for await (const chunk of await streamDebaterTurn(config, [], step, [endpoint])) response += chunk;
  assert.deepEqual(await finalizeDebaterSpeech(config, step, response, [endpoint]), { content: spoken, references: ref });
  assert.equal(requests.length, 1);
  const cut = await finalizeDebaterSpeech(config, step, "Guru di kelas itu\n[[REFERENSI]]\n" + ref, [endpoint]);
  assert.equal(requests.length, 2);
  assert.ok(!requests[1].includes(ref));
  assert.deepEqual(cut, { content: "Guru di kelas itu sama.", references: ref });
  await assert.rejects(finalizeDebaterSpeech(config, step, "[[REFERENSI]]\nOnly notes", [endpoint]), /naskah/);
});

test("Indonesian speaking time expands numbers without modifying speech", () => {
  assert.equal(spokenText("1997–2014"), "seribu sembilan ratus sembilan puluh tujuh sampai dua ribu empat belas");
  assert.equal(spokenText("Pada 2024, naik 6,77%."), "Pada dua ribu dua puluh empat, naik enam koma tujuh tujuh persen.");
  assert.equal(spokenText("Rp1.250.000"), "satu juta dua ratus lima puluh ribu rupiah");
  assert.equal(spokenText("Rp2,05 triliun"), "dua koma nol lima triliun rupiah");
  assert.equal(spokenText("ke-2 dan −3,5%"), "kedua dan minus tiga koma lima persen");
  assert.equal(spokenWords("1997–2014"), 11);
  assert.equal(spokenText("In 2024", "en"), "In 2024");
  const speech = splitSpeech("Pada 2024.\n[[REFERENSI]]\nBPS 1997–2014.");
  assert.equal(spokenWords(speech.content), 6);
  assert.equal(speech.content, "Pada 2024.");
});

test("spoken budgets warn at the first word past one minute or ninety seconds", () => {
  for (const [limit, words] of [[60,135],[90,202],[120,270],[150,337]]) {
    const line = "kata ".repeat(words - 5) + "6,77%";
    assert.equal(estimateSpeakingSeconds(line), limit);
    assert.equal(estimateSpeakingSeconds(line + " lagi"), limit + 1);
  }
});
