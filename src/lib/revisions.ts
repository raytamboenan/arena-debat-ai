import { reconcileResult, validateJudgement, validJudgements } from "./scoring";
import { speechOf, splitSpeech } from "./speech";
import type { Debate, DebateConfig, JudgeScore, Speech, Turn, TurnRevision } from "./types";

export function reviseArgument(turn: Turn, value: Speech | string, at = Date.now()): Turn {
  const current = speechOf(turn);
  const next = typeof value === "string" ? splitSpeech(value, current.references) : speechOf(value);
  if (!next.content || turn.status !== "done" || turn.judging) return turn;
  if (next.content === current.content && next.references === current.references) return turn;
  const revision: TurnRevision = {
    kind: "argument", at, content: turn.content, references: turn.references, judgements: turn.judgements,
  };
  return {
    ...turn,
    ...next,
    judgements: [],
    revisions: [...(turn.revisions ?? []), revision],
  };
}

export function argumentRevisionCount(turn: Turn) {
  return turn.revisions?.filter((r) => r.kind === "argument").length ?? 0;
}

export function needsReassessment(turn: Turn, cfg: DebateConfig) {
  return !!turn.revisions?.some((r) => r.kind === "argument") &&
    validJudgements(turn, cfg).length < cfg.judges.length;
}

/** Shared by manual entry, API responses and retries. A new vote only replaces its own judge. */
export function recordJudgement(turn: Turn, vote: JudgeScore, cfg: DebateConfig, at = Date.now()): Turn {
  if (turn.status !== "done" || !cfg.judges.some((j) => j.id === vote.judgeId)) return turn;
  const next = vote.error ? vote : {
    judgeId: vote.judgeId,
    ...validateJudgement(vote.scores, vote.comment, cfg, turn.phase),
  };
  const previous = turn.judgements.find((j) => j.judgeId === next.judgeId);
  const revisions = [...(turn.revisions ?? [])];
  if (previous && (!previous.error || Object.keys(previous.scores).length)) {
    if (!next.error && !previous.error && previous.comment === next.comment &&
        cfg.criteria.every((c) => previous.scores[c.id] === next.scores[c.id])) return turn;
    revisions.push({ kind: "score", at, before: previous, after: next });
  }
  return {
    ...turn,
    judgements: [...turn.judgements.filter((j) => j.judgeId !== next.judgeId), next],
    revisions,
  };
}

/** Rebuild derived values on load. An old "finished" flag or cached average is never proof of a valid result. */
export function restoreDebate(debate: Debate): Debate {
  const { config } = debate;
  const turns = debate.turns.map((t) => {
    const stored = Array.isArray(t.judgements) ? t.judgements : [];
    const judgements: JudgeScore[] = [];
    for (const judge of config.judges) {
      const matches = stored.filter((j) => j?.judgeId === judge.id);
      const vote = matches[0];
      if (!vote) continue;
      const comment = typeof vote.comment === "string" ? vote.comment : "";
      try {
        if (matches.length !== 1) throw new Error("Penilaian ganda. Nilai ulang giliran ini.");
        if (vote.error) throw new Error(String(vote.error));
        judgements.push({ judgeId: judge.id, ...validateJudgement(vote.scores ?? {}, comment, config, t.phase) });
      } catch (error) {
        // Keep the original inputs for correction, but exclude them from all totals.
        judgements.push({ judgeId: judge.id, scores: vote.scores ?? {}, comment, average: NaN, error: (error as Error).message });
      }
    }
    return { ...t, judgements, judging: false, activeJudgeIds: [] };
  });
  return reconcileResult({ ...debate, turns });
}
