// Run with npm run test:prompts. API requests are intercepted locally.
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { evaluateJudgeTurn, streamDebaterTurn } from "../src/lib/clientLlm";
import { buildSchedule, createDebate, defaultConfig, sharedSources, timingSummary, turnSeconds, wordRange } from "../src/lib/debate";
import { toMarkdown } from "../src/lib/export";
import { debaterPrompt, fullManualDebaterPrompt, fullManualJudgePrompt, judgePrompt, turnFocus } from "../src/lib/prompts";
import { reviseArgument } from "../src/lib/revisions";
import type { CustomEndpoint, DebateConfig, Turn } from "../src/lib/types";

function speeches(cfg: DebateConfig): Turn[] {
  return buildSchedule(cfg).map((step, i) => ({
    ...step, id: `t${i}`, content: `Speech-${i}.`, status: "done", judging: false, judgements: [],
  }));
}

for (const language of ["id", "en"] as const) {
  const id = language === "id";
  test(`${language} · both sides get progressive, evidence-aware prompts in all six rounds`, () => {
    const cfg = { ...defaultConfig("manual", language), rounds: 6 };
    const turns = speeches(cfg);
    const focuses = new Set<string>();
    for (const [i, step] of turns.entries()) {
      const prior = turns.slice(0, i);
      const speech = debaterPrompt(cfg, prior, step);
      const judge = judgePrompt(cfg, prior, step, cfg.judges[0]);
      const focus = turnFocus(step, language);
      assert.ok(speech.prompt.includes(focus));
      assert.equal(fullManualDebaterPrompt(cfg, prior, step), speech.system + "\n\n===\n\n" + speech.prompt);
      assert.equal(fullManualJudgePrompt(cfg, prior, step, cfg.judges[0].name), judge.system + "\n\n===\n\n" + judge.prompt);
      assert.ok(!speech.prompt.includes(step.content));
      assert.ok(judge.prompt.includes(step.content));
      assert.match(judge.system, id ? /bilangan bulat 0–100/ : /integer scores from 0–100/);
      assert.match(judge.system, id ? /belum tentu palsu/ : /not necessarily false/);
      assert.match(speech.prompt, step.phase === "rebuttal" ? /240–270/ : /120–135/);
      if (step.phase === "closing") {
        assert.match(speech.prompt, id ? /tanpa bukti atau argumen baru/ : /without introducing new/);
        assert.doesNotMatch(speech.system, /DOI/);
        continue;
      }
      assert.match(speech.system, id ? /tinjauan sistematis/ : /systematic review/);
      assert.match(speech.system, id ? /Jangan mengarang/ : /Never invent/);
      assert.match(speech.system, id ? /manuskrip/ : /manuscript/);
      if (step.phase === "opening") {
        assert.match(judge.prompt, id ? /Jangan menghukum/ : /Do not penalize/);
        assert.match(judge.prompt, / \(0%\)/);
        continue;
      }
      focuses.add(focus);
      assert.ok(judge.prompt.includes(focus));
      const label = id ? "GILIRAN TERAKHIR LAWAN" : "LATEST OPPONENT TURN";
      assert.ok(speech.prompt.includes(`${label}]\n> ${turns[i - 1].content}`));
      assert.match(speech.prompt, id ? /apa yang didukung sumber/ : /what it supports/);
      assert.equal(speech.prompt.includes(id ? "Ini sanggahan terakhir" : "This is the final rebuttal"), step.round === 6);
    }
    assert.equal(focuses.size, 6);
  });
}

test("zero or one round, selectable speaking time, old debates and exports stay consistent", () => {
  const cfg = defaultConfig();
  const legacy = { ...cfg, rebuttalSeconds: undefined };
  assert.equal(turnSeconds(legacy, "rebuttal"), 60);
  assert.equal(turnSeconds({ ...legacy, speakingSeconds: 90 }, "rebuttal"), 90);
  assert.equal(turnSeconds(cfg, "rebuttal"), 120);
  assert.equal(turnSeconds(cfg, "opening"), 60);
  assert.equal(turnSeconds(cfg, "closing"), 60);
  assert.equal(timingSummary({ ...cfg, rounds: 0 }, "id"), "01:00 / giliran");
  assert.equal(speeches({ ...cfg, rounds: 0 }).length, 4);
  assert.match(toMarkdown(createDebate(legacy)), /01:00 \/ giliran/);
  for (const [seconds, expected] of [[60, "120–135"], [120, "240–270"], [180, "360–405"]] as const) {
    const single = { ...cfg, rounds: 1, rebuttalSeconds: seconds };
    const turns = speeches(single);
    const reply = fullManualDebaterPrompt(single, turns.slice(0, 2), turns[2]);
    const judge = fullManualJudgePrompt(single, turns.slice(0, 2), turns[2], "Test");
    assert.equal(wordRange(seconds), expected);
    assert.match(reply, /Ini sanggahan terakhir/);
    for (const text of [reply, judge]) assert.ok(text.includes(`${seconds} detik, sekitar ${expected} kata`));
  }
});

test("shared excerpts reach both speakers, judges and exports only for the intended topic", () => {
  const cfg = defaultConfig();
  const note = "Catatan sampel\nData observasional, tanpa kelompok pembanding.";
  cfg.sources = { topic: cfg.topic, text: note };
  const debate = createDebate(cfg);
  const turns = speeches(cfg);
  const material = "> Catatan sampel\n> Data observasional";
  for (const i of [2, 3]) {
    const prior = turns.slice(0, i);
    assert.ok(debaterPrompt(cfg, prior, turns[i]).prompt.includes(material));
    assert.ok(judgePrompt(cfg, prior, turns[i], cfg.judges[0]).prompt.includes(material));
  }
  assert.equal(sharedSources(JSON.parse(JSON.stringify(debate)).config), note);
  assert.ok(toMarkdown(debate).includes(material));
  const changed = { ...cfg, topic: "Topik lain" };
  assert.equal(sharedSources(changed), "");
  assert.ok(!debaterPrompt(changed, [], turns[0]).prompt.includes(material));
  assert.ok(!JSON.stringify(createDebate(changed)).includes("Catatan sampel"));
  assert.ok(!toMarkdown(createDebate(changed)).includes("Rujukan bersama"));
});

test("transcript preserves current arguments, skips drafts and never exposes ratings or revisions", () => {
  const cfg = defaultConfig();
  const turns = speeches(cfg);
  turns[1].judgements = [{ judgeId: "j", scores: {}, average: 30, comment: "Secret" }];
  const revised = reviseArgument(turns[1], "Updated text");
  const prior: Turn[] = [turns[0], revised, { ...turns[2], status: "streaming" }, { ...turns[3], status: "error" }];
  const p = fullManualDebaterPrompt(cfg, prior, turns[4]);
  const j = fullManualJudgePrompt(cfg, prior, turns[4], "Juri");
  for (const text of [p, j]) {
    assert.doesNotMatch(text, /Secret|Speech-[123]\./);
    assert.match(text, /Speech-0\./);
    assert.match(text, /GILIRAN TERAKHIR LAWAN\]\n> Updated text/);
  }
});

test("actual API dispatch matches the manual prompt for a rebuttal and its judge, without extra provider calls", async (t) => {
  const endpoint: CustomEndpoint = {
    id: "offline", name: "Test", format: "openai", baseUrl: "https://example.invalid/v1",
    model: "dummy", apiKey: "local-mock-key", maxPerMinute: 0, maxConcurrent: 0,
  };
  const cfg = defaultConfig("api", "id", [endpoint]);
  cfg.sources = { topic: cfg.topic, text: "Kutipan untuk kedua pihak" };
  const turns = speeches(cfg);
  const prior = turns.slice(0, 4);
  const turn = turns[4];
  const prompts: string[] = [];
  const vote = { scores: { logic: 81, evidence: 82, rebuttal: 83, clarity: 84, persuasion: 85 }, comment: "Tes" };
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    prompts.push(body.messages.map((m: { content: string }) => m.content).join("\n\n===\n\n"));
    const content = body.stream ? turn.content : JSON.stringify(vote);
    return Response.json({ choices: [{ message: { content } }] });
  });
  const stream = await streamDebaterTurn(cfg, prior, turn, [endpoint]);
  let speech = "";
  for await (const chunk of stream) speech += chunk;
  assert.equal(speech, turn.content);
  const judge = cfg.judges[0];
  const result = await evaluateJudgeTurn(cfg, prior, turn, judge.id, [endpoint]);
  assert.deepEqual(result.scores, vote.scores);
  assert.deepEqual(prompts, [
    fullManualDebaterPrompt(cfg, prior, turn),
    fullManualJudgePrompt(cfg, prior, turn, judge.name),
  ]);
  assert.ok(!prompts.join("").includes(endpoint.apiKey));
});

import { preparationPrompt, parseModerator } from "../src/lib/preparation";
import { evidenceError, splitSpeech } from "../src/lib/speech";

test("research, moderator and evidence requirements in every mode", () => {
  for (const mode of ["qa", "manual", "api"] as const) {
    const cfg = defaultConfig(mode);
    cfg.topic = "Uji industri";
    cfg.sources = {topic: cfg.topic, text: "Tabel industri uji"};
    assert.match(preparationPrompt(cfg, false).prompt, /poin persentase/);
    assert.match(preparationPrompt(cfg, true).prompt, /Tabel industri uji/);
    const questions = mode === "qa" ? ["A?", "B?", "C?"] : [];
    Object.assign(cfg, parseModerator(cfg, JSON.stringify({opening: "Pengantar uji", questions})));
    assert.match(toMarkdown(createDebate(cfg)), /Pengantar uji/);
    const step = buildSchedule(cfg).find(s => s.phase === "rebuttal")!;
    const {system,prompt} = debaterPrompt(cfg, [], step);
    assert.match(system, /statistik relevan/);
    assert.match(prompt, /Wajib: setelah ucapan tulis \[\[REFERENSI\]\]/);
    assert.match(prompt, /Tabel industri uji/);
    if (mode === "qa") assert.throws(()=>parseModerator(cfg, '{"opening":"X","questions":[]}'));
  }
  assert.ok(evidenceError(splitSpeech("Bandingkan sendiri.")));
  assert.ok(evidenceError(splitSpeech("Klaim.\n[[REFERENSI]]\nTidak ada.")));
  assert.equal(evidenceError(splitSpeech("Klaim.\n[[REFERENSI]]\nTabel dan temuan uji.")), "");
});
