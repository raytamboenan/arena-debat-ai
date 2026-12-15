import { buildSchedule } from "./debate";
import type { Criterion, Debate, DebateConfig, JudgeScore, Phase, Turn } from "./types";

const WEIGHTS: Record<Phase, Record<string, number>> = {
  answer:   { logic: 30, evidence: 30, rebuttal:  0, clarity: 20, persuasion: 20 },
  opening:  { logic: 30, evidence: 30, rebuttal:  0, clarity: 20, persuasion: 20 },
  rebuttal: { logic: 25, evidence: 25, rebuttal: 30, clarity: 10, persuasion: 10 },
  closing:  { logic: 25, evidence: 20, rebuttal: 20, clarity: 15, persuasion: 20 },
};

/** Only the five built-in indicators have a phase rubric. Custom sets retain equal weights. */
export function phaseWeights(criteria: Criterion[], phase: Phase) {
  const weights = WEIGHTS[phase];
  if (!weights || criteria.length !== 5) return null;
  const keys = new Set(criteria.map((c) => c.id));
  return Object.keys(weights).every((id) => keys.has(id)) ? weights : null;
}

export function fmt(n: number) {
  return Number.isFinite(n) ? String(Math.round(n)) : "–";
}

function isScore(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 100;
}

// Accumulate integer units, so the turn and the final result never use rounded subtotals.
function scoreUnits(scores: Record<string, number>, cfg: DebateConfig, phase: Phase) {
  const weights = phaseWeights(cfg.criteria, phase);
  return cfg.criteria.reduce((sum, c) => sum + scores[c.id] * (weights?.[c.id] ?? 1), 0);
}

function divisor(cfg: DebateConfig) {
  return phaseWeights(cfg.criteria, "opening") ? 100 : cfg.criteria.length;
}

export function validateJudgement(
  values: Record<string, unknown>,
  comment: string,
  cfg: DebateConfig,
  phase: Phase,
): Omit<JudgeScore, "judgeId"> {
  const scores: Record<string, number> = {};
  const invalid: string[] = [];
  for (const c of cfg.criteria) {
    const raw = values[c.id];
    const n = typeof raw === "string" && /^\d{1,3}$/.test(raw.trim()) ? Number(raw) : raw;
    if (isScore(n)) scores[c.id] = n;
    else invalid.push(c.name || c.id);
  }
  if (!cfg.criteria.length || invalid.length) {
    const msg = cfg.language === "id"
      ? "Isi semua skor dengan bilangan bulat 0–100."
      : "Enter whole numbers from 0 to 100 for all scores.";
    const detail = invalid.length ? ` ${cfg.language === "id" ? "Periksa" : "Check"} ${invalid.join(", ")}.` : "";
    throw new Error(msg + detail);
  }
  return { scores, comment: comment.trim(), average: Math.round(scoreUnits(scores, cfg, phase) / divisor(cfg)) };
}

export function parseJudgementText(raw: string, cfg: DebateConfig, phase: Phase) {
  const text = raw.trim().replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  const fields = new Map<string, unknown>();
  let comment = "";
  const start = text.indexOf("{");
  if (start !== -1) {
    let json;
    try {
      json = JSON.parse(text.slice(start, text.lastIndexOf("}") + 1));
    } catch {
      throw new Error(cfg.language === "id" ? "JSON penilaian tidak valid." : "Invalid judgement JSON.");
    }
    for (const [key, value] of Object.entries(json.scores ?? json)) fields.set(key.toLowerCase(), value);
    comment = String(json.comment ?? json.komentar ?? json.reason ?? json.alasan ?? json.feedback ?? "");
  } else {
    // A line must match in full. Never accept the integer prefix of "85.7", "85,7" or "85abc".
    for (const line of text.split(/\r?\n|,\s*(?=[a-zA-Z][^,\n]*[:=])/)) {
      const note = line.match(/^\s*(?:comment|komentar|alasan|catatan)\s*[:=–-]\s*(.*)$/i);
      if (note) comment = note[1];
      const pair = line.match(/^\s*(?:[-*•]\s+)?(.+?)\s*(?:[:=–]|\s-\s)\s*(\d{1,3})(?:\s*\/\s*100)?\s*$/);
      if (pair) fields.set(pair[1].trim().toLowerCase(), pair[2]);
    }
  }
  const ids = new Set(cfg.criteria.map((c) => c.id.toLowerCase()));
  const values = Object.fromEntries(cfg.criteria.map((c) => {
    const id = c.id.toLowerCase();
    const name = c.name.trim().toLowerCase();
    const unique = name && !ids.has(name) && cfg.criteria.filter((item) => item.name.trim().toLowerCase() === name).length === 1;
    return [c.id, fields.has(id) ? fields.get(id) : unique ? fields.get(name) : undefined];
  }));
  return validateJudgement(values, comment.slice(0, 600), cfg, phase);
}

export function validJudgements(turn: Turn, cfg: DebateConfig) {
  if (turn.status !== "done" || !turn.content.trim() || !cfg.criteria.length) return [];
  return cfg.judges.flatMap(({ id }) => {
    const matches = turn.judgements.filter((j) => j.judgeId === id);
    const j = matches[0];
    return matches.length === 1 && !j.error && cfg.criteria.every((c) => isScore(j.scores?.[c.id])) ? [j] : [];
  });
}

export function scoringProgress(debate: Debate) {
  const { config, turns } = debate;
  const schedule = buildSchedule(config);
  const expected = schedule.length * config.judges.length;
  let received = 0;
  let completeTurns = 0;
  let firstMissing: Turn | undefined;
  schedule.forEach((step, i) => {
    const t = turns[i];
    if (!t || t.status !== "done" || !t.content.trim() || t.judging) return;
    if (t.side !== step.side || t.phase !== step.phase || t.round !== step.round) return;
    const count = validJudgements(t, config).length;
    received += count;
    if (count === config.judges.length) completeTurns++;
    else firstMissing ??= t;
  });
  const complete = turns.length === schedule.length && completeTurns === schedule.length &&
    new Set(turns.map((t) => t.id)).size === turns.length &&
    new Set(config.judges.map((j) => j.id)).size === config.judges.length;
  return { complete, expected, received, completeTurns, firstMissing, totalTurns: schedule.length };
}

export function reconcileResult(debate: Debate): Debate {
  const complete = scoringProgress(debate).complete;
  if (complete) return { ...debate, status: "finished" };
  if (debate.status !== "finished") return debate;
  return { ...debate, status: debate.config.mode !== "api" ? "running" : "stopped" };
}

export function turnScore(turn: Turn, cfg: DebateConfig) {
  const votes = validJudgements(turn, cfg);
  if (!votes.length || votes.length !== cfg.judges.length || turn.judging) return NaN;
  const sum = votes.reduce((total, j) => total + scoreUnits(j.scores, cfg, turn.phase), 0);
  return Math.round(sum / (votes.length * divisor(cfg)));
}

function mean(values: number[], scale = 1) {
  return values.length ? Math.round(values.reduce((sum, v) => sum + v, 0) / (values.length * scale)) : NaN;
}

export function sideStats(debate: Debate, side: 0 | 1) {
  const { config } = debate;
  // A partly scored turn must not give one judge disproportionate influence.
  const rows = debate.turns.flatMap((t) => {
    if (t.side !== side || t.judging) return [];
    const votes = validJudgements(t, config);
    if (votes.length !== config.judges.length) return [];
    const weights = phaseWeights(config.criteria, t.phase);
    return votes.map((vote) => ({ vote, weights, units: scoreUnits(vote.scores, config, t.phase) }));
  });
  const scale = divisor(config);
  const perJudge = Object.fromEntries(config.judges.map(({ id }) => [
    id, mean(rows.filter(({ vote }) => vote.judgeId === id).map(({ units }) => units), scale),
  ]));
  const perCriterion = Object.fromEntries(config.criteria.map(({ id }) => [
    id, mean(rows.filter(({ weights }) => weights?.[id] !== 0).map(({ vote }) => vote.scores[id])),
  ]));
  return { total: mean(rows.map(({ units }) => units), scale), perJudge, perCriterion };
}

export function roundScores(debate: Debate, round: number) {
  const turns = debate.turns.filter(t => t.round === round);
  if (turns.length !== 4 || turns.some(t => t.status !== "done" || !Number.isFinite(turnScore(t, debate.config)))) return null;
  return ([0, 1] as const).map(side => sideStats({ ...debate, turns }, side).total);
}
