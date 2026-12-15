// Run with npm run test:scoring. No provider credentials or network required.
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { buildSchedule, createDebate, defaultConfig } from "../src/lib/debate";
import { toMarkdown } from "../src/lib/export";
import { judgePrompt } from "../src/lib/prompts";
import { needsReassessment, recordJudgement, restoreDebate, reviseArgument } from "../src/lib/revisions";
import {
  fmt, parseJudgementText, phaseWeights, reconcileResult, scoringProgress, sideStats, turnScore, validateJudgement,
} from "../src/lib/scoring";
import type { DebateConfig, JudgeScore, Phase, Turn } from "../src/lib/types";

const cfg = { ...defaultConfig(), rounds: 1 };
const all = (n: number) => ({ logic: n, evidence: n, rebuttal: n, clarity: n, persuasion: n });

function makeTurn(index: number, config: DebateConfig = cfg): Turn {
  const step = buildSchedule(config)[index];
  return {
    ...step, id: "t" + index, content: "Argumen " + index, status: "done", judging: false,
    judgements: config.judges.map((j) => ({
      judgeId: j.id, ...validateJudgement(all(step.side ? 70 : 82), "Asli", config, step.phase),
    })),
  };
}

function finished() {
  return reconcileResult({ ...createDebate(cfg), turns: buildSchedule(cfg).map((_, i) => makeTurn(i)) });
}

test("partial, fractional, out-of-range and ambiguous scores are rejected in all input modes", () => {
  assert.throws(() => parseJudgementText('{"scores":{"logic":99}}', cfg, "opening"), /Bukti/);
  for (const bad of [undefined, null, true, "", " ", -1, 101, 85.5, "85.5", "85,5", "88abc", "1e2", [88]]) {
    const data = { ...all(75), evidence: bad };
    assert.throws(() => validateJudgement(data, "", cfg, "closing"), /Bukti/);
    assert.throws(() => parseJudgementText(JSON.stringify({ scores: data }), cfg, "closing"), /Bukti/);
  }
  const text = "logic: 90\nevidence: 80\nrebuttal: 10\nclarity: 85\npersuasion: 100\nKomentar: Mantap";
  assert.equal(parseJudgementText(text, cfg, "opening").comment, "Mantap");
  for (const bad of ["-5", "90.1", "90,1", "80abc", "1001"]) {
    assert.throws(() => parseJudgementText(text.replace("90", bad), cfg, "opening"), /Logika/);
  }
  assert.equal(parseJudgementText(JSON.stringify(all(0)), cfg, "closing").average, 0);
  assert.equal(parseJudgementText(JSON.stringify(all(100)), cfg, "closing").average, 100);
});

test("the same rubric is used for pasted scores, prompts and direct inputs", () => {
  const examples: Record<Phase, number[]> = {
    answer: [30, 30, 0, 20, 20],
    opening: [30, 30, 0, 20, 20], rebuttal: [25, 25, 30, 10, 10], closing: [25, 20, 20, 15, 20],
  };
  for (const phase of ["answer", "opening", "rebuttal", "closing"] as const) {
    cfg.criteria.forEach((c, i) => {
      const scores = { ...all(0), [c.id]: 100 };
      assert.equal(validateJudgement(scores, "", cfg, phase).average, examples[phase][i]);
      assert.equal(parseJudgementText(JSON.stringify({ scores }), cfg, phase).average, examples[phase][i]);
      const { prompt } = judgePrompt(cfg, [], { ...makeTurn(0), phase }, cfg.judges[0]);
      assert.ok(prompt.includes(c.name + " (" + examples[phase][i] + "%)"));
    });
  }
  const custom = { ...cfg, criteria: cfg.criteria.slice(0, 2) };
  assert.equal(phaseWeights(custom.criteria, "opening"), null);
  assert.equal(validateJudgement({ logic: "72", evidence: "77" }, "", custom, "opening").average, 75);
});

test("only a complete panel on every scheduled turn may finalize a debate", () => {
  const d = finished();
  assert.equal(d.status, "finished");
  assert.equal(scoringProgress(d).received, 18);
  for (const t of d.turns.slice(2)) t.judgements = [];
  assert.equal(restoreDebate(d).status, "running");
  assert.equal(scoringProgress(d).completeTurns, 2);
  assert.equal(scoringProgress(d).firstMissing?.id, "t2");
  assert.equal(sideStats(d, 0).total, 82);
  assert.equal(sideStats(d, 1).total, 70);
  assert.match(toMarkdown(d), /Skor sementara/);
  assert.doesNotMatch(toMarkdown(d), /Skor akhir/);
  const partial = finished();
  partial.turns[0].judgements.pop();
  assert.ok(Number.isNaN(turnScore(partial.turns[0], cfg)));
  assert.equal(scoringProgress(partial).complete, false);
  const wrongStep = finished();
  wrongStep.turns[0].side = 1;
  assert.equal(scoringProgress(wrongStep).complete, false);
});

test("failed, duplicate or invalid saved votes cannot be counted, and API retries can finish", () => {
  for (const bad of [{ error: "API" }, { scores: { logic: 99 } }, { scores: all(81.2) }, { judgeId: cfg.judges[1].id }]) {
    const d = finished();
    d.config = { ...cfg, mode: "api" };
    Object.assign(d.turns[0].judgements[0], bad);
    assert.equal(restoreDebate(d).status, "stopped");
    assert.equal(scoringProgress(d).complete, false);
  }
  const d = finished();
  d.config = { ...cfg, mode: "api" };
  const t = d.turns[0];
  const original = t.judgements[0];
  const failed: JudgeScore = { ...original, scores: {}, average: NaN, error: "Timeout" };
  d.turns[0] = recordJudgement(t, failed, cfg);
  assert.equal(reconcileResult(d).status, "stopped");
  d.turns[0] = recordJudgement(d.turns[0], original, cfg);
  assert.equal(reconcileResult(d).status, "finished");
  assert.equal(d.turns[0].revisions?.length, 1);
});

test("integers come from raw votes, with no intermediate rounding or hidden decimal winner", () => {
  const d = finished();
  for (const t of d.turns) {
    for (const j of t.judgements) {
      j.average = 99.1;
      j.scores = { ...all(75), logic: 75 + (t.side || t.phase === "opening" ? 0 : 2) };
    }
  }
  const restored = restoreDebate(d);
  assert.equal(turnScore(restored.turns[2], cfg), 76);
  assert.equal(sideStats(restored, 0).total, 75);
  assert.equal(sideStats(restored, 1).total, 75);
  assert.equal(restored.turns[0].judgements[0].average, 75);
  assert.equal(fmt(NaN), "–");
  assert.doesNotMatch(toMarkdown(restored), /\d+\.\d+\*\*/);
  const openingOnly = { ...d, turns: [d.turns[0]] };
  assert.ok(Number.isNaN(sideStats(openingOnly, 0).perCriterion.rebuttal));
});

test("argument revisions archive all votes, reopen results and survive a JSON round trip", () => {
  const d = finished();
  const old = d.turns[0];
  assert.equal(reviseArgument(old, "  " + old.content + "  "), old);
  assert.equal(reviseArgument(old, "   "), old);
  const edited = reviseArgument(old, "Baru", 100);
  d.turns[0] = edited;
  assert.ok(needsReassessment(edited, cfg));
  assert.equal(reconcileResult(d).status, "running");
  assert.equal(edited.judgements.length, 0);
  assert.equal(scoringProgress(d).received, 15);
  const restored = restoreDebate(JSON.parse(JSON.stringify(d)));
  assert.deepEqual(restored.turns[0].revisions, [
    { kind: "argument", at: 100, content: old.content, judgements: old.judgements },
  ]);
  for (const vote of old.judgements) restored.turns[0] = recordJudgement(restored.turns[0], vote, cfg);
  assert.equal(needsReassessment(restored.turns[0], cfg), false);
  assert.equal(reconcileResult(restored).status, "finished");
  assert.equal(restored.turns[1].content, "Argumen 1");
});

test("score and comment changes preserve both versions without duplicate or unrelated revisions", () => {
  const t = makeTurn(0);
  const vote = t.judgements[0];
  assert.equal(recordJudgement(t, vote, cfg), t);
  const next = { ...vote, comment: "Koreksi" };
  const changed = recordJudgement(t, next, cfg, 123);
  assert.deepEqual(changed.revisions, [{ kind: "score", at: 123, before: vote, after: next }]);
  const again = recordJudgement(changed, { ...next, scores: all(95) }, cfg, 456);
  assert.equal(again.revisions?.length, 2);
  assert.equal(again.judgements.find((j) => j.judgeId === vote.judgeId)?.average, 95);
  assert.equal(again.judgements.length, cfg.judges.length);
  assert.equal(t.judgements[0].average, 82);
});
