import { buildSchedule, contentVersion, sharedSources, turnSeconds } from "./debate";
import { roundQuestions, validQA } from "./qa";
import { argumentRevisionCount, recordJudgement } from "./revisions";
import { reconcileResult, validateJudgement, validJudgements } from "./scoring";
import type { Debate, JudgeScore, ScheduleStep } from "./types";

export function canJudgeManual({ config, turns }: Debate) {
  if (config.mode === "api" || (config.mode === "qa" && !validQA(config)) || !config.judges.length || !config.criteria.length) return false;
  const schedule = buildSchedule(config);
  return schedule.length === turns.length &&
    [turns, config.judges, config.criteria].every((items) =>
      new Set(items.map(({ id }) => id)).size === items.length) &&
    schedule.every((step, i) => {
      const t = turns[i];
      return t.status === "done" && !t.judging && !!t.content.trim() &&
        t.phase === step.phase && t.side === step.side && t.round === step.round;
    });
}

// Short, readable IDs stay unambiguous even when both participants have the same name.
export function turnCode(step: ScheduleStep) {
  const phase = step.phase === "answer" ? `Q${step.round}` : step.phase === "opening" ? "OPEN" : step.phase === "closing" ? "CLOSE" : `R${step.round}`;
  return `${phase}-${step.side ? "B" : "A"}`;
}

// Detect accidental reuse after an edit or across debates. Votes are deliberately excluded
// so prompts for different judges can be copied together and submitted in any order.
export function transcriptVersion({ id, config, turns }: Debate) {
  return contentVersion([
    ...(config.mode === "qa" ? [roundQuestions(config)] : []),
    id, config.topic, config.language, sharedSources(config),
    config.debaters.map((d) => [d.name, d.stance]),
    config.criteria.map((c) => [c.id, c.name, c.description]),
    turns.map((t) => [t.id, turnCode(t), turnSeconds(config, t.phase), t.content, t.references,
      argumentRevisionCount(t)]),
  ]);
}

export function manualJudgeTemplate(debate: Debate, judgeId: string) {
  const { config, turns } = debate;
  const id = config.language === "id";
  if (!canJudgeManual(debate)) {
    throw new Error(id ? "Lengkapi semua giliran Debat Manual terlebih dahulu." : "Complete all manual turns first.");
  }
  if (!config.judges.some((j) => j.id === judgeId)) {
    throw new Error(id ? "Juri tidak ditemukan." : "Unknown judge.");
  }
  return {
    version: transcriptVersion(debate),
    judgeId,
    ratings: turns.map((t) => ({
      turnId: turnCode(t),
      scores: Object.fromEntries(config.criteria.map((c) => [c.id, null])),
      comment: "",
    })),
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** Validate the entire reply before touching even one vote. Never infer a turn from array order. */
export function parseManualBatch(debate: Debate, judgeId: string, raw: string) {
  const { config, turns } = debate;
  const id = config.language === "id";
  const expected = manualJudgeTemplate(debate, judgeId);
  let reply: unknown;
  try {
    reply = JSON.parse(raw.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1"));
  } catch {
    throw new Error(id ? "JSON tidak valid atau terpotong. Tempel jawaban lengkap juri." : "Invalid or truncated JSON. Paste the full reply.");
  }
  if (!isObject(reply) || !Array.isArray(reply.ratings)) {
    throw new Error(id ? "Gunakan format JSON dari prompt penilaian akhir." : "Use the JSON format from the final judging prompt.");
  }
  if (reply.version !== expected.version) {
    throw new Error(id ? "Versi transkrip berbeda. Salin ulang prompt terbaru untuk debat ini." : "Transcript mismatch. Copy the latest prompt for this debate.");
  }
  if (reply.judgeId !== judgeId) {
    throw new Error(id ? "Jawaban ini untuk juri lain. Periksa pilihan juri." : "Wrong judge. Check the selected judge.");
  }
  const byCode = new Map(turns.map((turn) => [turnCode(turn), turn]));
  const votes = new Map<string, JudgeScore>();
  const keys = new Set(config.criteria.map((c) => c.id));
  for (const row of reply.ratings) {
    if (!isObject(row) || typeof row.turnId !== "string") {
      throw new Error(id ? "Setiap penilaian harus memiliki turnId." : "Each rating needs a turnId.");
    }
    const code = row.turnId;
    const turn = byCode.get(code);
    if (!turn) throw new Error(id ? `Kode giliran tidak dikenal — ${code}.` : `Unknown turn — ${code}.`);
    if (votes.has(code)) throw new Error(id ? `Giliran ${code} dinilai dua kali.` : `Duplicate rating for ${code}.`);
    if (!isObject(row.scores) || Object.keys(row.scores).some((key) => !keys.has(key))) {
      throw new Error(`${code} — ${id ? "Periksa indikator penilaian." : "Check scoring criteria."}`);
    }
    if (typeof row.comment !== "string" || !row.comment.trim()) {
      throw new Error(`${code} — ${id ? "Komentar juri wajib diisi." : "A judge comment is required."}`);
    }
    try {
      votes.set(code, { judgeId, ...validateJudgement(row.scores, row.comment, config, turn.phase) });
    } catch (error) {
      throw new Error(`${code} — ${(error as Error).message}`);
    }
  }
  const missing = expected.ratings.map((r) => r.turnId).filter((code) => !votes.has(code));
  if (missing.length) {
    throw new Error(`${id ? "Nilai belum lengkap untuk" : "Missing ratings for"} ${missing.join(", ")}.`);
  }
  return turns.map((turn) => votes.get(turnCode(turn))!);
}

export function applyManualBatch(debate: Debate, judgeId: string, raw: string, replace = false, at = Date.now()): Debate {
  const votes = parseManualBatch(debate, judgeId, raw);
  const turns = debate.turns.map((turn, i) => {
    if (!replace && validJudgements(turn, debate.config).some((vote) => vote.judgeId === judgeId)) return turn;
    return recordJudgement(turn, votes[i], debate.config, at);
  });
  return reconcileResult({ ...debate, turns });
}
