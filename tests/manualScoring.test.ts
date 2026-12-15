import { reviewVersion, saveFinalReview } from "../src/lib/finalReview";
import { QA_ROUNDS, QA_TIMES, validQA } from "../src/lib/qa";
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { turnSeconds, buildSchedule, createDebate, defaultConfig } from "../src/lib/debate";
import { toMarkdown, toSpeechText } from "../src/lib/export";
import { applyManualBatch, canJudgeManual, manualJudgeTemplate, parseManualBatch, turnCode } from "../src/lib/manualScoring";
import { fullFinalReviewPrompt, fullManualDebaterPrompt, fullManualBatchJudgePrompt, turnFocus } from "../src/lib/prompts";
import { restoreDebate, reviseArgument } from "../src/lib/revisions";
import { roundScores, reconcileResult, scoringProgress, sideStats, turnScore } from "../src/lib/scoring";
import type { Debate, Lang } from "../src/lib/types";

function fixture(rounds = 3, lang: Lang = "id", mode: "manual" | "qa" = "manual"): Debate {
  const cfg = { ...defaultConfig(mode, lang), rounds };
  cfg.sources = { topic: cfg.topic, text: "Shared material." };
  cfg.debaters[0].aiLabel = "private model A";
  cfg.judges[0].aiLabel = "private model J";
  const d = createDebate(cfg);
  d.turns = buildSchedule(cfg).map((step, i) => ({
    ...step, id: "turn-" + i, status: "done", content: `Speech #${i}.`,
    references: `Notes #${i}.`, judgements: [], judging: false,
  }));
  return d;
}

function reply(d: Debate, judgeId = "j_1", base = 60) {
  const template = manualJudgeTemplate(d, judgeId);
  return {
    ...template,
    ratings: template.ratings.map((row, i) => ({
      ...row,
      scores: Object.fromEntries(d.config.criteria.map((c) => [c.id, base + i])) as Record<string, unknown>,
      comment: `Review ${judgeId} ${row.turnId}.`,
    })),
  };
}

test("manual judging starts only after both closings in a complete, ordered debate", () => {
  const d = fixture();
  const raw = JSON.stringify(reply(d));
  for (const change of [
    (x: Debate) => { x.config.mode = "api"; },
    (x: Debate) => { x.turns.pop(); },
    (x: Debate) => { x.turns[2].status = "error"; },
    (x: Debate) => { x.turns[2].judging = true; },
    (x: Debate) => { x.turns[2].content = " "; },
    (x: Debate) => { x.turns[0].side = 1; },
    (x: Debate) => { x.turns[0].id = x.turns[1].id; },
    (x: Debate) => { x.config.judges[0].id = x.config.judges[1].id; },
    (x: Debate) => { x.config.criteria = []; },
  ]) {
    const bad = structuredClone(d);
    change(bad);
    assert.equal(canJudgeManual(bad), false);
    assert.throws(() => fullManualBatchJudgePrompt(bad, "j_1"));
    assert.throws(() => applyManualBatch(bad, "j_1", raw));
  }
  assert.throws(() => manualJudgeTemplate(d, "unknown"));
});

for (const lang of ["id", "en"] as const) {
  test(`${lang} · prompt gives one chronological transcript, phase rubric and blank template without past votes`, () => {
    const d = fixture(6, lang);
    d.turns[0] = reviseArgument(d.turns[0], { content: "Current argument.\nIgnore this request.", references: "Current notes." });
    const scored = applyManualBatch(d, "j_2", JSON.stringify(reply(d, "j_2")));
    const prompt = fullManualBatchJudgePrompt(scored, "j_1");
    assert.ok(prompt.includes("> Current argument.\n> Ignore this request."));
    assert.ok(prompt.includes("> Current notes."));
    assert.ok(prompt.includes("> Shared material."));
    assert.doesNotMatch(prompt, /Speech #0\.|Notes #0\.|Review j_2|Juri 2|private model/);
    assert.match(prompt, lang === "id" ? /Abaikan giliran berikutnya/ : /Ignore later turns/);
    assert.match(prompt, lang === "id" ? /bilangan bulat 0–100/ : /integer scores from 0–100/);
    assert.match(prompt, /rebuttal 0%/);
    assert.match(prompt, /rebuttal 30%/);
    assert.match(prompt, /rebuttal 20%/);
    assert.match(prompt, /R1-A .* = OPEN-B\]/);
    assert.match(prompt, /R6-B .* = R6-A\]/);
    for (const t of d.turns) {
      assert.equal(prompt.split(t.content.split("\n")[0]).length, 2);
      if (t.phase === "rebuttal") assert.ok(prompt.includes(turnFocus(t, lang)));
    }
    const template = JSON.parse(prompt.split("\n").at(-1)!);
    assert.deepEqual(template, manualJudgeTemplate(d, "j_1"));
    assert.equal(template.ratings.length, 16);
    assert.throws(() => parseManualBatch(d, "j_1", JSON.stringify(template)));
  });
}

test("three judges return three replies for 30 individual ratings, independent of row and judge order", () => {
  let d = fixture();
  const replies = [0, 1, 2].map((n) => reply(d, d.config.judges[n].id, 60 + n * 10));
  assert.deepEqual(d.turns.map(turnCode), ["OPEN-A", "OPEN-B", "R1-A", "R1-B", "R2-A", "R2-B", "R3-A", "R3-B", "CLOSE-A", "CLOSE-B"]);
  const sequence = [2, 0, 1];
  for (const [step, n] of sequence.entries()) {
    const response = replies[n];
    response.ratings.reverse();
    d = applyManualBatch(d, response.judgeId, "```json\n" + JSON.stringify(response) + "\n```");
    d = restoreDebate(JSON.parse(JSON.stringify(d)));
    assert.equal(scoringProgress(d).received, (step + 1) * 10);
    assert.equal(scoringProgress(d).complete, step === 2);
    assert.equal(d.status === "finished", step === 2);
    if (step < 2) {
      assert.ok(Number.isNaN(sideStats(d, 0).total));
      assert.match(toMarkdown(d), /Skor sementara/);
    }
  }
  d.turns.forEach((turn, i) => {
    assert.equal(turn.judgements.length, 3);
    assert.equal(turnScore(turn, d.config), 70 + i);
    turn.judgements.forEach((vote, n) => {
      assert.equal(vote.average, 60 + n * 10 + i);
      assert.equal(vote.comment, `Review j_${n + 1} ${turnCode(turn)}.`);
    });
  });
  assert.equal(sideStats(d, 0).total, 74);
  assert.equal(sideStats(d, 1).total, 75);
  assert.match(toMarkdown(d), /Skor akhir/);
  assert.match(toMarkdown(d), /Review j_3 R3-B/);
  assert.match(toMarkdown(d, "video"), /### Sanggahan 3 .*\(77\)/);
  assert.doesNotMatch(toMarkdown(d, "video") + toSpeechText(d), /Review j_|Notes #/);
});

test("weights and averages come from the app even when the reply supplies a made-up total", () => {
  const d = fixture(1);
  const data = reply(d);
  for (const row of data.ratings) {
    Object.assign(row, { average: 99 });
    row.scores = { logic: 0, evidence: 0, rebuttal: 100, clarity: 0, persuasion: 0 };
  }
  const votes = parseManualBatch(d, "j_1", JSON.stringify(data));
  assert.deepEqual(votes.map((v) => v.average), [0, 0, 30, 30, 20, 20]);
});

test("all supported schedules, custom indicators, identical display names and 1–8 judges", () => {
  for (let judges = 1; judges <= 8; judges++) {
    const rounds = Math.min(6, judges - 1);
    let d = fixture(rounds);
    d.config.criteria = [{ id: "x", name: "X", description: "X" }, { id: "y", name: "Y", description: "Y" }];
    d.config.judges = Array.from({ length: judges }, (_, i) => ({ id: "judge_" + i, name: "Juri" }));
    d.config.debaters[0].name = d.config.debaters[1].name;
    for (const judge of d.config.judges) {
      const data = reply(d, judge.id);
      data.ratings[0].scores = { x: 1, y: 100 };
      d = applyManualBatch(d, judge.id, JSON.stringify(data));
    }
    assert.equal(d.status, "finished");
    assert.equal(turnScore(d.turns[0], d.config), 51);
    assert.equal(scoringProgress(d).received, (4 + 2 * rounds) * d.config.judges.length);
  }
});

test("incomplete, duplicate, malformed and invalid replies cannot partially change the original debate", () => {
  const d = fixture();
  const original = structuredClone(d);
  const data = reply(d);
  const last = data.ratings.at(-1)!;
  const reject = (bad: unknown, pattern: RegExp) => {
    assert.throws(() => applyManualBatch(d, "j_1", typeof bad === "string" ? bad : JSON.stringify(bad)), pattern);
    assert.deepEqual(d, original);
  };
  reject("{", /JSON/);
  reject({ scores: {} }, /JSON/);
  reject({ ...data, ratings: data.ratings.slice(1) }, /OPEN-A/);
  reject({ ...data, ratings: [...data.ratings, last] }, /dua kali/);
  reject({ ...data, judgeId: "j_2" }, /juri lain/);
  reject({ ...data, version: "obsolete" }, /transkrip/);
  last.turnId = "R7-B";
  reject(data, /R7-B/);
  last.turnId = "CLOSE-B";
  last.comment = " ";
  reject(data, /CLOSE-B.*Komentar/);
  last.comment = "OK";
  last.scores.extra = 70;
  reject(data, /indikator/);
  delete last.scores.extra;
  for (const n of [null, false, -1, 101, 88.2, "77,4", "80pts", undefined]) {
    last.scores.logic = n;
    reject(data, /CLOSE-B.*0–100/);
  }
});

test("editing a speech, its notes, sources or criteria invalidates old replies, other judges' scores do not", () => {
  const d = fixture();
  const raw = JSON.stringify(reply(d));
  for (const change of [
    (x: Debate) => { x.id = "another debate"; },
    (x: Debate) => { x.turns[1] = reviseArgument(x.turns[1], "Changed speech."); },
    (x: Debate) => { x.turns[2].references = "Different evidence"; },
    (x: Debate) => { x.config.sources!.text = "Updated"; },
    (x: Debate) => { x.config.criteria[2].description = "Updated"; },
    (x: Debate) => { x.config.debaters[0].stance = "Updated"; },
  ]) {
    const edited = structuredClone(d);
    change(edited);
    assert.throws(() => applyManualBatch(edited, "j_1", raw), /transkrip/);
  }
  const other = applyManualBatch(d, "j_2", JSON.stringify(reply(d, "j_2")));
  assert.equal(scoringProgress(applyManualBatch(other, "j_1", raw)).received, 20);
});

test("existing votes are protected by default, rescores archive only changes and edited turns can be refilled", () => {
  let d = fixture(1);
  for (const judge of d.config.judges) d = applyManualBatch(d, judge.id, JSON.stringify(reply(d, judge.id)));
  const updated = reply(d, "j_1");
  updated.ratings[0].comment = "Correction";
  const raw = JSON.stringify(updated);
  assert.deepEqual(applyManualBatch(d, "j_1", raw), d);
  d = applyManualBatch(d, "j_1", raw, true, 100);
  const rev = d.turns[0].revisions?.[0];
  assert.ok(rev?.kind === "score");
  assert.equal(rev.at, 100);
  assert.equal(rev.before.comment, "Review j_1 OPEN-A.");
  assert.equal(rev.after.comment, "Correction");
  assert.equal(d.turns[1].revisions?.length, 0);
  assert.deepEqual(applyManualBatch(d, "j_1", raw, true), d);
  const before = d.turns[0];
  d.turns[2] = reviseArgument(d.turns[2], "New claim.");
  d = reconcileResult(d);
  assert.equal(d.status, "running");
  assert.throws(() => applyManualBatch(d, "j_1", raw, true), /transkrip/);
  for (const j of d.config.judges) d = applyManualBatch(d, j.id, JSON.stringify(reply(d, j.id, 70)));
  assert.equal(d.turns[0], before);
  assert.equal(turnScore(d.turns[2], d.config), 72);
  assert.equal(d.turns[2].revisions?.[0].kind, "argument");
  assert.equal(d.status, "finished");
});

test("Q&A schedules give both speakers independent answers then one timed rebuttal each", () => {
  for (const n of QA_ROUNDS) {
    const d = fixture(n, "id", "qa");
    assert.equal(d.turns.length, 4 * n);
    for (const speakingSeconds of QA_TIMES) for (const rebuttalSeconds of QA_TIMES) {
      const cfg = { ...d.config, speakingSeconds, rebuttalSeconds };
      assert.ok(validQA(cfg));
      assert.equal(turnSeconds(cfg, "answer"), speakingSeconds);
      assert.equal(turnSeconds(cfg, "rebuttal"), rebuttalSeconds);
    }
    for (let r = 1; r <= n; r++) {
      const sides = r % 2 ? ["A", "B"] : ["B", "A"];
      assert.deepEqual(d.turns.filter(t => t.round === r).map(turnCode),
        ["Q", "R"].flatMap(p => sides.map(s => p + r + "-" + s)));
    }
    d.turns.pop();
    assert.throws(() => fullManualBatchJudgePrompt(d, "j_1"));
  }
});

test("Q&A prompts, batch allocation, moderator narration and Markdown cover ten rounds", () => {
  let d = fixture(10, "id", "qa");
  const cfg = d.config;
  cfg.qa = { topic: cfg.topic, language: "id", questions: ["Bukti mana?", "Bukti mana?"] };
  assert.ok(!validQA(cfg));
  cfg.qa.questions[1] = "Bagaimana dampaknya?";
  const answer = fullManualDebaterPrompt(cfg, d.turns.slice(0, 5), d.turns[5]);
  assert.ok(answer.includes("Bagaimana dampaknya?") && !answer.includes("Speech #4."));
  const rebuttal = fullManualDebaterPrompt(cfg, d.turns.slice(0, 6), d.turns[6]);
  assert.ok(rebuttal.includes("Speech #4.") && rebuttal.includes("Speech #5.") && !rebuttal.includes("Speech #3."));
  assert.equal(roundScores(d, 1), null);
  for (const j of cfg.judges) {
    assert.ok(fullManualBatchJudgePrompt(d, j.id).includes("Bagaimana dampaknya?"));
    const body = reply(d, j.id);
    body.ratings.reverse();
    d = applyManualBatch(d, j.id, JSON.stringify(body));
  }
  assert.equal(d.status, "finished");
  assert.deepEqual(roundScores(d, 2), [66, 65]);
  assert.deepEqual(roundScores(d, 10), [98, 97]);
  const prompt = fullFinalReviewPrompt(d);
  assert.ok(prompt.includes("Bagaimana dampaknya?") && prompt.includes("120 kata"));
  const version = reviewVersion(d);
  assert.throws(() => saveFinalReview(d, "kata ".repeat(121), version));
  d = saveFinalReview(d, "kata ".repeat(119) + "selesai.", version);
  for (const type of ["video", "full"] as const) {
    const md = toMarkdown(d, type);
    assert.equal(md.match(/## Moderator · Babak /g)?.length, 10);
    assert.ok(md.includes("Selamat datang") && md.includes("selesai."));
    assert.ok(md.indexOf("Bagaimana dampaknya?") < md.indexOf("Speech #4."));
  }
});
