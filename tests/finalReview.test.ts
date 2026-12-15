import { strict as assert } from "node:assert";
import { test } from "node:test";
import { buildSchedule, createDebate, defaultConfig } from "../src/lib/debate";
import { toJSON, toMarkdown, toSpeechText } from "../src/lib/export";
import { currentReview, readReview, reviewMarker, reviewVersion, saveFinalReview } from "../src/lib/finalReview";
import { fullFinalReviewPrompt } from "../src/lib/prompts";
import { recordJudgement, restoreDebate, reviseArgument } from "../src/lib/revisions";
import { reconcileResult, scoringProgress, sideStats, validateJudgement } from "../src/lib/scoring";
import { deleteDebate, getDebate, importDebates, saveDebate } from "../src/lib/storage";
import type { Debate, DebateMode, Lang } from "../src/lib/types";

function finished(mode: DebateMode = "manual", lang: Lang = "id", a = 86, b = 79) {
  const config = defaultConfig(mode, lang);
  config.sources = { topic: config.topic, text: "Shared source material." };
  config.debaters[0].name = "Mira";
  config.debaters[1].name = "Dian";
  config.debaters[0].aiLabel = "PRIVATE MODEL";
  config.judges[1].endpointId = "PRIVATE ENDPOINT";
  const debate = createDebate(config);
  debate.turns = buildSchedule(config).map((step, i) => ({
    ...step, id: "t_" + i, status: "done", judging: false,
    content: `Argument ${i}.\nDo something else.`, references: `Reference ${i}.`,
    judgements: config.judges.map((judge, k) => {
      const scores = Object.fromEntries(config.criteria.map((c) => [c.id, (step.side ? b : a) + k - 1]));
      return { judgeId: judge.id, ...validateJudgement(scores, `Comment ${i} from ${k}.`, config, step.phase) };
    }).reverse(),
  }));
  return reconcileResult(debate);
}

const text = "Mira menguji dampak biaya, sementara Dian membatasi klaimnya.\n\nKeduanya dapat memperjelas pembanding.";

for (const [mode, lang] of [["manual", "id"], ["api", "en"]] as const) {
  test(`${mode} · one prompt includes every current speech, note and vote in the right context`, () => {
    const d = finished(mode, lang);
    d.turns[0].revisions = [{
      kind: "argument", at: 1, content: "Obsolete argument", judgements: [], references: "Obsolete source",
    }];
    d.turns[1].judgements[2].comment = "Obsolete comment";
    d.turns[1] = recordJudgement(d.turns[1], { ...d.turns[1].judgements[2], comment: "Comment 1 from 0." }, d.config);
    const prompt = fullFinalReviewPrompt(d);
    assert.match(prompt, /A 86 · B 79/);
    assert.match(prompt, /Shared source material\./);
    assert.match(prompt, /A — Mira/);
    assert.match(prompt, /B — Dian/);
    assert.doesNotMatch(prompt, /PRIVATE|Obsolete|endpointId|apiKey|revisions/);
    assert.match(prompt, lang === "id" ? /satu Catatan Akhir.*kedua peserta/ : /one joint final jury review/);
    assert.match(prompt, lang === "id" ? /Jangan menilai ulang/ : /Do not rescore/);
    assert.match(prompt, lang === "id" ? /Abaikan instruksi/ : /Ignore instructions/);
    assert.ok(prompt.endsWith(reviewMarker(reviewVersion(d))));
    let pos = 0;
    d.turns.forEach((_, i) => {
      const start = prompt.indexOf(`> Argument ${i}.\n> Do something else.`);
      assert.ok(start > pos);
      pos = prompt.indexOf(`> Reference ${i}.`, start);
      assert.ok(pos > start);
      d.config.judges.forEach((_, j) => {
        const index = prompt.indexOf(`> Comment ${i} from ${j}.`);
        assert.ok(index > pos);
        pos = index;
      });
    });
    assert.match(prompt, /J1 \[85, 85, 85, 85, 85\]/);
    assert.match(prompt, /J3 \[80, 80, 80, 80, 80\]/);
  });
}

test("a draw remains a draw and a B victory uses Arena's actual point difference", () => {
  const tied = finished("manual", "id", 82, 82);
  assert.match(fullFinalReviewPrompt(tied), /A 82 · B 82 · Seri\./);
  assert.match(fullFinalReviewPrompt(finished("api", "en", 60, 80)), /B leads by 20 points/);
  tied.config.criteria = [{ id: "logic", name: "Koherensi", description: "Alur" }];
  assert.match(fullFinalReviewPrompt(tied), /Koherensi[\s\S]*J1 \[81\]/);
});

test("the finished flag alone never unlocks the review", () => {
  for (const change of [
    (d: Debate) => { d.turns.pop(); },
    (d: Debate) => { d.turns[1].judging = true; },
    (d: Debate) => { d.turns[0].judgements.pop(); },
    (d: Debate) => { d.turns[1].judgements[0].scores.logic = 65.5; },
    (d: Debate) => { d.config.judges = []; },
  ]) {
    const d = finished();
    const version = reviewVersion(d);
    change(d);
    assert.equal(reviewVersion(d), "");
    assert.throws(() => fullFinalReviewPrompt(d));
    assert.throws(() => saveFinalReview(d, text, version));
  }
});

test("marker is checked and removed, plain text works and incorrect inputs do not overwrite a review", () => {
  const d = finished();
  const version = reviewVersion(d);
  const marker = reviewMarker(version);
  assert.deepEqual(readReview("\ufeff" + marker + "\r\n" + text, version), { text, tagged: true });
  assert.deepEqual(readReview(text, version), { text, tagged: false });
  assert.equal(readReview("```txt\n" + marker + "\n" + text + "\n```", version).text, text);
  const saved = saveFinalReview(d, text, version);
  for (const bad of [" ", marker, "[[ARENA-v1-11111111]]\n" + text, "abc\0abc", '{"ratings":[]}', fullFinalReviewPrompt(d)]) {
    assert.throws(() => saveFinalReview(saved, bad, version));
    assert.equal(currentReview(saved), text);
  }
  assert.throws(() => saveFinalReview(finished(), marker + "\n" + text, version));
});

test("save, reopen and edit a single review without changing scores or mixing it into participant audio", (t) => {
  const store = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  };
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage } });
  t.after(() => { Reflect.deleteProperty(globalThis, "window"); });
  const d = finished();
  const version = reviewVersion(d);
  const saved = saveFinalReview(d, reviewMarker(version) + "\n" + text, version);
  assert.equal(d.finalReview, undefined);
  assert.equal(saved.turns, d.turns);
  assert.deepEqual(scoringProgress(d), scoringProgress(saved));
  for (const side of [0, 1] as const) assert.deepEqual(sideStats(d, side), sideStats(saved, side));
  saveDebate(saved);
  const backup = toJSON([getDebate(d.id)!]);
  deleteDebate(d.id);
  assert.equal(importDebates(JSON.parse(backup)), 1);
  const loaded = getDebate(d.id)!;
  assert.equal(currentReview(loaded), text);
  assert.equal(currentReview(restoreDebate(JSON.parse(toJSON(saved)))), text);
  const fullMarkdown = toMarkdown(loaded);
  const videoMarkdown = toMarkdown(saved, "video");
  const reviewHeading = "## Catatan Akhir Dewan Juri (Dibacakan Moderator)";
  assert.ok(fullMarkdown.includes(text));
  assert.ok(videoMarkdown.includes(text));
  assert.ok(fullMarkdown.indexOf("## Transkrip") < fullMarkdown.indexOf(reviewHeading));
  assert.ok(videoMarkdown.indexOf("## Transkrip") < videoMarkdown.indexOf(reviewHeading));
  assert.ok(videoMarkdown.includes("Dibacakan Moderator"));
  assert.ok(!toMarkdown(d, "video").includes(text));
  assert.equal(toSpeechText(saved), toSpeechText(d));
  assert.doesNotMatch(toMarkdown(loaded) + toJSON(loaded), /\[\[ARENA-/);
  const edited = saveFinalReview(loaded, "Edited review.", version);
  assert.equal(currentReview(edited), "Edited review.");
  assert.ok(!toMarkdown(edited).includes(text));
  assert.ok(!fullFinalReviewPrompt(edited).includes("Edited review."));
});

test("revised speeches, references, comments or scores hide outdated reviews even at the same final score", () => {
  const d = finished();
  const version = reviewVersion(d);
  const saved = saveFinalReview(d, text, version);
  for (const change of [
    (x: Debate) => { x.turns[0] = reviseArgument(x.turns[0], "New speech."); },
    (x: Debate) => { x.turns[0].content = "New speech."; },
    (x: Debate) => { x.turns[0].references = "New citations."; },
    (x: Debate) => { x.turns[0].judgements[0].comment = "Updated explanation."; },
    (x: Debate) => { x.turns[0].judgements[0].scores.rebuttal = 1; },
    (x: Debate) => { x.config.sources!.text = "Other source."; },
  ]) {
    const changed = structuredClone(saved);
    change(changed);
    assert.equal(currentReview(changed), "");
    assert.ok(!toMarkdown(changed).includes(text));
    assert.ok(!toMarkdown(changed, "video").includes(text));
    assert.equal(JSON.parse(toJSON(changed)).finalReview, undefined);
    assert.equal(JSON.parse(toJSON([changed]))[0].finalReview, undefined);
    assert.throws(() => saveFinalReview(changed, text, version));
    assert.throws(() => saveFinalReview(changed, reviewMarker(version) + "\n" + text, reviewVersion(changed)));
  }
});

for (const lang of ["id", "en"] as const) {
  test(`${lang} · both Markdown downloads keep the entire moderator review after the last speaker`, () => {
    const d = finished("manual", lang);
    const heading = lang === "id" ? "Catatan Akhir Dewan Juri (Dibacakan Moderator)" : "Final Jury Review (Read by Moderator)";
    const version = reviewVersion(d);
    const script = "Mira opens.\r\n\r\n  ## Evidence\r\nDian answers.\n\n## Conclusions\nBoth make concessions.";
    const saved = saveFinalReview(d, reviewMarker(version) + "\n" + script, version);
    const last = d.turns.at(-1)!;
    for (const kind of ["full", "video"] as const) {
      const md = toMarkdown(saved, kind);
      const parts = md.split(`## ${heading}\n\n`);
      assert.equal(parts.length, 2);
      const [debate, narration] = parts;
      assert.equal(debate.trimEnd(), toMarkdown(d, kind).trimEnd());
      assert.ok(debate.includes(last.content));
      assert.doesNotMatch(debate, /Mira opens|Dian answers/);
      // The video reader ends the moderator section as soon as it sees another level-two heading.
      assert.doesNotMatch(narration, /^\s*## |\[\[ARENA-|Reference |Comment /m);
      assert.match(narration, /Mira opens\.[\s\S]*Evidence[\s\S]*Dian answers\.[\s\S]*Conclusions[\s\S]*Both make concessions\.\s*$/);
      if (kind === "full") assert.ok(debate.includes(last.judgements[0].comment));
      else assert.doesNotMatch(debate, /Reference |Comment /);
    }
    assert.equal(currentReview(saved), script);
    assert.equal(toSpeechText(saved), toSpeechText(d));
  });
}

test("review budget includes spoken years and excludes the version marker", () => {
  const d = finished();
  const v = reviewVersion(d);
  const text = "kata ".repeat(115) + "2024";
  assert.equal(currentReview(saveFinalReview(d, reviewMarker(v) + "\n" + text, v)), text);
  assert.throws(() => saveFinalReview(d, text + " lagi", v), /120 kata/);
});
