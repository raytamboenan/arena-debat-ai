"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  cleanDebaterSpeech,
  evaluateJudgeTurn,
  finishCutOffSpeech,
  isSpeechCutOff,
  streamDebaterTurn,
} from "./clientLlm";
import { buildSchedule, uid } from "./debate";
import { toSnapshot } from "./providers";
import { getEndpoints, saveDebate } from "./storage";
import type { Debate, Debater, JudgeScore, Turn } from "./types";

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
    ref.current = fn(ref.current);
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
      if (!d || d.config.mode === "manual") return;
      const idx = d.turns.findIndex((t) => t.id === turnId);
      const turn = d.turns[idx];
      if (!turn || turn.status !== "done") return;
      const prior = d.turns.slice(0, idx).filter((t) => t.status === "done");
      const ids = judgeIds ?? d.config.judges.map((j) => j.id);
      if (!ids.length) return;
      const endpoints = getEndpoints();

      patchTurn(turnId, (t) => ({
        ...t,
        judging: true,
        activeJudgeIds: (t.activeJudgeIds ?? []).filter((id) => !ids.includes(id)),
        judgements: t.judgements.filter((j) => !ids.includes(j.judgeId)),
      }));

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
            ...t,
            activeJudgeIds: (t.activeJudgeIds ?? []).filter((id) => id !== judgeId),
            judgements: [...t.judgements.filter((x) => x.judgeId !== judgeId), result],
          }));
        }),
      );
      patchTurn(turnId, (t) => ({ ...t, judging: false, activeJudgeIds: [] }), true);
    },
    [patchTurn],
  );

  const start = useCallback(async () => {
    if (runningRef.current || !ref.current || ref.current.config.mode === "manual") return;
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
      const missing = cfg.judges
        .filter((j) => !t.judgements.some((x) => x.judgeId === j.id && !x.error))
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
          const snapshot = text;
          patchTurn(turn.id, (t) => ({ ...t, queued: false, statusNote: undefined, content: snapshot }));
        }
        if (ac.signal.aborted) throw new Error("Dihentikan.");
        let finalSpeech = cleanDebaterSpeech(text);
        if (!finalSpeech) throw new Error("Model tidak mengembalikan teks.");
        if (isSpeechCutOff(finalSpeech) && !ac.signal.aborted) {
          patchTurn(turn.id, (t) => ({
            ...t,
            statusNote: "Menuntaskan kalimat terakhir agar utuh…",
          }));
          finalSpeech = await finishCutOffSpeech(cfg, step, finalSpeech, endpoints, ac.signal);
          patchTurn(turn.id, (t) => ({ ...t, content: finalSpeech }));
        }
        if (ac.signal.aborted) throw new Error("Dihentikan.");
        patchTurn(turn.id, (t) => ({ ...t, queued: false, statusNote: undefined, content: finalSpeech, status: "done" }), true);
        currentId = null;
        pending.push(judgeTurn(turn.id, undefined, ac.signal));
      }
      await Promise.all(pending);
      if (!ac.signal.aborted) update((d) => ({ ...d, status: "finished" }), true);
      else update((d) => ({ ...d, status: "stopped" }), true);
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
    (turnId: string, judgeId: string) => judgeTurn(turnId, [judgeId]),
    [judgeTurn],
  );

  /* ------------------------------------------------------------------ */
  /* Manual Copy-Paste Mode                                              */
  /* ------------------------------------------------------------------ */

  const submitManualTurn = useCallback(
    (content: string): string | null => {
      const trimmed = content.trim();
      if (!trimmed) return null;
      const d = ref.current;
      const schedule = buildSchedule(d.config);
      const step = schedule[d.turns.length];
      if (!step) return null;
      const turn: Turn = {
        id: uid("t_"),
        ...step,
        content: trimmed,
        status: "done",
        judgements: [],
        judging: false,
      };
      const allTurnsDone = d.turns.length + 1 >= schedule.length;
      const noJudges = d.config.judges.length === 0;
      update(
        (cur) => ({
          ...cur,
          turns: [...cur.turns, turn],
          status: allTurnsDone && noJudges ? "finished" : cur.status,
        }),
        true,
      );
      return turn.id;
    },
    [update],
  );

  const editManualTurn = useCallback(
    (turnId: string, content: string) => {
      const trimmed = content.trim();
      if (!trimmed) return;
      patchTurn(turnId, (t) => ({ ...t, content: trimmed }), true);
    },
    [patchTurn],
  );

  const setManualJudgement = useCallback(
    (turnId: string, score: JudgeScore) => {
      update((cur) => {
        const turns = cur.turns.map((t) =>
          t.id === turnId
            ? {
                ...t,
                judgements: [...t.judgements.filter((x) => x.judgeId !== score.judgeId), score],
              }
            : t,
        );
        const schedule = buildSchedule(cur.config);
        const allTurnsDone = turns.length >= schedule.length;
        const allScored =
          allTurnsDone &&
          cur.config.judges.length > 0 &&
          turns.every((t) => cur.config.judges.every((j) => t.judgements.some((x) => x.judgeId === j.id && !x.error)));
        return {
          ...cur,
          turns,
          status: allScored ? "finished" : cur.status,
        };
      }, true);
    },
    [update],
  );

  const setDebateStatus = useCallback(
    (status: Debate["status"]) => {
      update((cur) => ({ ...cur, status }), true);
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
    editManualTurn,
    setManualJudgement,
    setDebateStatus,
    changeDebaterEndpoint,
  };
}
