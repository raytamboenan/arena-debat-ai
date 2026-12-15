"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  cleanDebaterSpeech,
  evaluateJudgeTurn,
  finalizeDebaterSpeech,
  streamDebaterTurn,
} from "./clientLlm";
import { buildSchedule, uid } from "./debate";
import { saveFinalReview } from "./finalReview";
import { applyManualBatch, canJudgeManual } from "./manualScoring";
import { DEMO_ENDPOINT_ID, toSnapshot } from "./providers";
import { recordJudgement, reviseArgument } from "./revisions";
import { reconcileResult, validJudgements } from "./scoring";
import { evidenceError, previewSpeech } from "./speech";
import { getEndpoints, saveDebate } from "./storage";
import type { Debate, Debater, JudgeScore, Speech, Turn } from "./types";

export function useDebateRunner(initial: Debate) {
  const [debate, setDebate] = useState<Debate>(initial);
  const [running, setRunning] = useState(false);
  const ref = useRef<Debate>(initial);
  const runningRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      setTimeout(() => {
        if (!mountedRef.current) abortRef.current?.abort();
      }, 0);
    };
  }, []);

  const update = useCallback((fn: (d: Debate) => Debate, persist = false) => {
    const next = fn(ref.current);
    ref.current = persist ? reconcileResult(next) : next;
    setDebate(ref.current);
    if (persist) saveDebate(ref.current);
  }, []);

  const patchTurn = useCallback(
    (turnId: string, fn: (t: Turn) => Turn, persist = false) =>
      update((d) => ({ ...d, turns: d.turns.map((t) => (t.id === turnId ? fn(t) : t)) }), persist),
    [update],
  );

  /* ------------------------------------------------------------------ */
  /* Automated API Mode (Queue-managed per API key)                      */
  /* ------------------------------------------------------------------ */

  const judgeTurn = useCallback(
    async (turnId: string, judgeIds?: string[], signal?: AbortSignal) => {
      const d = ref.current;
      if (!d || d.config.mode !== "api") return;
      const idx = d.turns.findIndex((t) => t.id === turnId);
      const turn = d.turns[idx];
      if (!turn || turn.status !== "done" || turn.judging) return;
      const prior = d.turns.slice(0, idx).filter((t) => t.status === "done");
      const ids = judgeIds ?? d.config.judges.map((j) => j.id);
      if (!ids.length) return;
      const endpoints = getEndpoints();

      patchTurn(turnId, (t) => ({
        ...t,
        judging: true,
        activeJudgeIds: (t.activeJudgeIds ?? []).filter((id) => !ids.includes(id)),
      }), true);

      await Promise.all(
        ids.map(async (judgeId) => {
          let result: JudgeScore;
          try {
            result = await evaluateJudgeTurn(d.config, prior, turn, judgeId, endpoints, signal, {
              onQueued: () => {
                patchTurn(turnId, (t) => ({
                  ...t,
                  activeJudgeIds: (t.activeJudgeIds ?? []).filter((id) => id !== judgeId),
                }));
              },
              onActive: () => {
                patchTurn(turnId, (t) => ({
                  ...t,
                  activeJudgeIds: [...new Set([...(t.activeJudgeIds ?? []), judgeId])],
                }));
              },
            });
          } catch (e) {
            if (signal?.aborted) return;
            result = { judgeId, scores: {}, comment: "", average: NaN, error: (e as Error).message };
          }
          patchTurn(turnId, (t) => ({
            ...recordJudgement(t, result, d.config),
            activeJudgeIds: (t.activeJudgeIds ?? []).filter((id) => id !== judgeId),
          }));
        }),
      );
      patchTurn(turnId, (t) => ({ ...t, judging: false, activeJudgeIds: [] }), true);
    },
    [patchTurn],
  );

  const start = useCallback(async () => {
    if (runningRef.current || ref.current.config.mode !== "api" || ref.current.turns.some((t) => t.judging)) return;
    runningRef.current = true;
    setRunning(true);
    const ac = new AbortController();
    abortRef.current = ac;
    const endpoints = getEndpoints();

    update((d) => ({ ...d, status: "running", turns: d.turns.filter((t) => t.status === "done") }), true);
    const cfg = ref.current.config;
    const schedule = buildSchedule(cfg);
    const pending: Promise<void>[] = [];

    for (const t of ref.current.turns) {
      const votes = validJudgements(t, cfg);
      const missing = cfg.judges
        .filter((j) => !votes.some((x) => x.judgeId === j.id))
        .map((j) => j.id);
      if (missing.length) pending.push(judgeTurn(t.id, missing, ac.signal));
    }

    let currentId: string | null = null;
    try {
      for (let i = ref.current.turns.length; i < schedule.length; i++) {
        if (ac.signal.aborted) break;
        const step = schedule[i];
        const prior = ref.current.turns.filter((t) => t.status === "done");
        const turn: Turn = {
          id: uid("t_"),
          ...step,
          content: "",
          status: "streaming",
          queued: false,
          activeJudgeIds: [],
          judgements: [],
          judging: false,
        };
        currentId = turn.id;
        update((d) => ({ ...d, turns: [...d.turns, turn] }));

        const stream = await streamDebaterTurn(cfg, prior, step, endpoints, ac.signal, {
          onQueued: () => patchTurn(turn.id, (t) => ({ ...t, queued: true, statusNote: "Menunggu giliran antrian API…" })),
          onActive: () => patchTurn(turn.id, (t) => ({ ...t, queued: false })),
          onStatusNote: (note) => patchTurn(turn.id, (t) => ({ ...t, statusNote: note })),
        });
        let text = "";
        for await (const chunk of stream) {
          if (ac.signal.aborted) break;
          text += chunk;
          const snapshot = previewSpeech(cleanDebaterSpeech(text));
          patchTurn(turn.id, (t) => ({ ...t, queued: false, statusNote: undefined, content: snapshot }));
        }
        if (ac.signal.aborted) throw new Error("Dihentikan.");
        const speech = await finalizeDebaterSpeech(cfg, step, text, endpoints, ac.signal, () => {
          patchTurn(turn.id, (t) => ({
            ...t,
            statusNote: "Menuntaskan kalimat terakhir agar utuh…",
          }));
        });
        if (ac.signal.aborted) throw new Error("Dihentikan.");
        if (step.phase !== "closing" && cfg.debaters[step.side].endpointId !== DEMO_ENDPOINT_ID && evidenceError(speech)) {
          throw new Error(evidenceError(speech) + " Klik Lanjutkan untuk meminta ulang giliran ini.");
        }
        patchTurn(turn.id, (t) => ({ ...t, queued: false, statusNote: undefined, ...speech, status: "done" }), true);
        currentId = null;
        pending.push(judgeTurn(turn.id, undefined, ac.signal));
      }
      await Promise.all(pending);
      // reconcileResult promotes only a complete schedule and panel to "finished".
      update((d) => ({ ...d, status: "stopped" }), true);
    } catch (e) {
      const aborted = ac.signal.aborted;
      const msg = aborted ? "Dihentikan." : (e as Error).message;
      if (currentId) patchTurn(currentId, (t) => ({ ...t, queued: false, status: "error", error: msg }));
      update((d) => ({ ...d, status: "stopped" }), true);
    } finally {
      runningRef.current = false;
      setRunning(false);
    }
  }, [judgeTurn, patchTurn, update]);

  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const retryJudge = useCallback(
    (turnId: string, judgeId: string) => {
      if (!runningRef.current) return judgeTurn(turnId, [judgeId]);
    },
    [judgeTurn],
  );

  /* ------------------------------------------------------------------ */
  /* Manual Copy-Paste Mode                                              */
  /* ------------------------------------------------------------------ */

  const submitManualTurn = useCallback(
    (speech: Speech): string | null => {
      if (!speech.content.trim()) return null;
      const d = ref.current;
      const schedule = buildSchedule(d.config);
      const step = schedule[d.turns.length];
      if (!step) return null;
      const turn: Turn = {
        id: uid("t_"),
        ...step,
        content: speech.content,
        references: speech.references,
        status: "done",
        judgements: [],
        judging: false,
      };
      update((cur) => ({ ...cur, turns: [...cur.turns, turn] }), true);
      return turn.id;
    },
    [update],
  );

  const editTurn = useCallback(
    (turnId: string, speech: Speech) => {
      if (runningRef.current || ref.current.turns.some((t) => t.judging)) return;
      patchTurn(turnId, (t) => reviseArgument(t, speech), true);
    },
    [patchTurn],
  );

  const setManualJudgement = useCallback(
    (turnId: string, score: JudgeScore) => {
      const cfg = ref.current.config;
      if (!canJudgeManual(ref.current)) return;
      patchTurn(turnId, (t) => recordJudgement(t, score, cfg), true);
    },
    [patchTurn],
  );

  const applyManualJudgeBatch = useCallback(
    (judgeId: string, raw: string, replace: boolean) => {
      update((d) => applyManualBatch(d, judgeId, raw, replace), true);
    },
    [update],
  );

  const setFinalReview = useCallback(
    (raw: string, version: string) => {
      update((d) => saveFinalReview(d, raw, version), true);
      // A same-click download must use the saved review before React re-renders.
      return ref.current;
    },
    [update],
  );

  const changeDebaterEndpoint = useCallback(
    (side: 0 | 1, endpointId: string) => {
      const endpoints = getEndpoints();
      const ep = endpoints.find((e) => e.id === endpointId);
      update((cur) => {
        const nextDebaters = [...cur.config.debaters] as [Debater, Debater];
        nextDebaters[side] = {
          ...nextDebaters[side],
          endpointId,
          endpointSnapshot: toSnapshot(ep, endpointId),
        };
        return {
          ...cur,
          config: { ...cur.config, debaters: nextDebaters },
        };
      }, true);
    },
    [update],
  );

  return {
    debate,
    running,
    start,
    stop,
    retryJudge,
    submitManualTurn,
    editTurn,
    setManualJudgement,
    applyManualJudgeBatch,
    setFinalReview,
    changeDebaterEndpoint,
  };
}
