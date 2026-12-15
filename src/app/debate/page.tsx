"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { question, welcome } from "@/lib/qa";
import { Fragment, Suspense, useEffect, useRef, useState } from "react";
import FinalReviewPanel from "@/components/FinalReviewPanel";
import ManualJudgePanel from "@/components/ManualJudgePanel";
import ManualWorkbench from "@/components/ManualWorkbench";
import Scoreboard from "@/components/Scoreboard";
import ScriptDownloads from "@/components/ScriptDownloads";
import TurnCard from "@/components/TurnCard";
import { IconDownload, IconPlay, IconStop } from "@/components/icons";
import { buildSchedule, phaseLabel, sharedSources, timingSummary } from "@/lib/debate";
import { exportJSON, exportMarkdown } from "@/lib/export";
import { reviewVersion } from "@/lib/finalReview";
import { canJudgeManual } from "@/lib/manualScoring";
import { DEMO_ENDPOINT_ID } from "@/lib/providers";
import { argumentRevisionCount } from "@/lib/revisions";
import { roundScores, scoringProgress } from "@/lib/scoring";
import { getDebate } from "@/lib/storage";
import { useQueueStatus } from "@/lib/rateLimitQueue";
import { useDebateRunner } from "@/lib/useDebateRunner";
import { useEndpoints } from "@/lib/useKeyStatus";
import type { Debate } from "@/lib/types";

function ArenaView({ initial }: { initial: Debate }) {
  const params = useSearchParams();
  const queue = useQueueStatus();
  const ai = useEndpoints();
  const {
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
  } = useDebateRunner(initial);
  const startedRef = useRef(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);

  const { config } = debate;
  const isQA = config.mode === "qa";
  const moderatorQuestion = (round: number) => (
    <section className="card card__body qa-moderator">
      <div className="eyebrow">Moderator · Babak {round} dari {config.rounds}</div>
      <h2 className="h3">{question(config, round)}</h2>
    </section>
  );
  const result = (round: number) => {
    const scores = roundScores(debate, round);
    return (
      <section className="card card__body">
        <div className="eyebrow">Penilaian juri · Babak {round}</div>
        {scores ? <strong>{config.debaters[0].name} {scores[0]} · {config.debaters[1].name} {scores[1]}</strong>
          : <span className="hint">Nilai jawaban dan sanggahan akan muncul setelah semua juri menilai di akhir debat.</span>}
      </section>
    );
  };
  const isManual = config.mode !== "api";

  useEffect(() => {
    if (isManual || startedRef.current) return;
    if (params.get("autostart") === "1" && debate.status === "running" && debate.turns.length === 0) {
      startedRef.current = true;
      try {
        const u = new URL(window.location.href);
        u.searchParams.delete("autostart");
        window.history.replaceState(null, "", u.pathname + u.search);
      } catch {
        /* ignore in restricted iframe environments */
      }
      start();
    }
  }, [debate, isManual, params, start]);

  useEffect(() => {
    const onScroll = () => {
      followRef.current = window.innerHeight + window.scrollY >= document.body.scrollHeight - 240;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const lastLen = debate.turns.at(-1)?.content.length ?? 0;
  const turnCount = debate.turns.length;
  useEffect(() => {
    if (running && followRef.current) bottomRef.current?.scrollIntoView({ block: "end" });
  }, [lastLen, turnCount, running]);

  const schedule = buildSchedule(config);
  const sources = sharedSources(config);
  const doneTurns = debate.turns.filter((t) => t.status === "done");
  const doneCount = doneTurns.length;
  const judging = debate.turns.some((t) => t.judging);
  const progress = scoringProgress(debate);
  const paused = !isManual && !running && !judging && !progress.complete;
  const waitingForScores = doneCount === schedule.length && !progress.complete;
  const next = schedule[debate.turns.length];
  const manualReady = canJudgeManual(debate);
  const reviewKey = progress.complete && !running ? reviewVersion(debate) : "";

  let statusTag = <span className="tag tag--ok">Selesai</span>;
  if (isManual) {
    if (debate.status === "finished") statusTag = <span className="tag tag--ok">Selesai</span>;
    else statusTag = <span className="tag tag--gold">{isQA ? "Debat Tanya Jawab" : "Mode Manual (Copy-Paste)"}</span>;
  } else if (running || judging) {
    statusTag = (
      <span className="tag tag--gold">
        <span className="spinner" style={{ width: 10, height: 10 }} /> Berlangsung
      </span>
    );
  } else if (paused) {
    statusTag = <span className="tag">Dijeda</span>;
  }

  if (waitingForScores && !running && !judging) statusTag = <span className="tag tag--gold">Menunggu penilaian</span>;

  return (
    <>
      <header className="arena-head">
        <div className="arena-head__top">
          <div style={{ minWidth: 0 }}>
            <div className="row" style={{ gap: 8 }}>
              {statusTag}
              <span className="tag">{config.language === "id" ? "Bahasa Indonesia" : "English"}</span>
              <span className="tag mono">⏱ {timingSummary(config, "id")}</span>
              <span className="tag mono">
                {doneCount}/{schedule.length} giliran
              </span>
              <span className="tag">
                {config.judges.length} juri · {config.criteria.length} indikator
              </span>
              {!isManual && (queue.queuedTotal > 0 || queue.waitingOnQuota) && (
                <span className="tag tag--gold mono" id="queue-status-tag">
                  Antrian API: {queue.activeTotal} aktif · {queue.queuedTotal} antre
                  {queue.waitSeconds > 0 ? ` · kuota ±${queue.waitSeconds}d` : ""}
                </span>
              )}
            </div>
            <h1 className="arena-title">{config.topic}</h1>
          </div>
          <div className="row">
            {manualReady && (
              <a className={progress.complete ? "btn" : "btn btn--primary"} href="#manual-judging">
                {progress.complete ? "Tinjau penilaian" : "Penilaian akhir"}
              </a>
            )}
            {!isManual && running && (
              <button id="btn-stop" type="button" className="btn" onClick={stop}>
                <IconStop size={14} /> Hentikan
              </button>
            )}
            {!isManual && paused && (
              <button id="btn-resume" type="button" className="btn" onClick={start}>
                <IconPlay size={14} /> {waitingForScores ? "Lengkapi penilaian" : "Lanjutkan"}
              </button>
            )}
            <button
              id="btn-export-md"
              type="button"
              className="btn"
              onClick={() => exportMarkdown(debate)}
              disabled={!doneCount}
            >
              <IconDownload size={14} /> Markdown
            </button>
            <button
              id="btn-export-json"
              type="button"
              className="btn btn--ghost"
              onClick={() => exportJSON(debate)}
              disabled={!doneCount}
            >
              JSON
            </button>
          </div>
        </div>
        <ScriptDownloads debate={debate} />
      </header>

      <div className="arena">
        <section className="timeline" aria-label="Transkrip debat">
          {sources && (
            <details className="card disclosure">
              <summary>Rujukan bersama <span className="hint">Bahan dari pengguna</span></summary>
              <div className="card__body" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{sources}</div>
            </details>
          )}
          {!isManual && paused && !waitingForScores && ai.endpoints.length > 0 && (
            <div className="card card__body" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <div>
                  <b style={{ fontSize: 14 }}>Ganti AI Debater (jika model tertentu lambat atau gangguan)</b>
                  <p className="hint" style={{ margin: "2px 0 0" }}>
                    Pilih model lain di bawah lalu klik <b>Lanjutkan</b> untuk meneruskan debat dari giliran terakhir.
                  </p>
                </div>
                <button type="button" className="btn btn--primary" style={{ padding: "9px 18px" }} onClick={start}>
                  <IconPlay size={14} /> Lanjutkan
                </button>
              </div>
              <div className="grid-2">
                {([0, 1] as const).map((sideIdx) => (
                  <div key={sideIdx} className="field">
                    <label htmlFor={`switch-debater-${sideIdx}`}>
                      Pihak {sideIdx === 0 ? "A" : "B"}: {config.debaters[sideIdx].name}
                    </label>
                    <select
                      id={`switch-debater-${sideIdx}`}
                      className="select"
                      value={config.debaters[sideIdx].endpointId ?? ""}
                      onChange={(e) => changeDebaterEndpoint(sideIdx, e.target.value)}
                    >
                      {ai.endpoints.map((ep) => (
                        <option key={ep.id} value={ep.id}>
                          {ep.name} ({ep.model})
                        </option>
                      ))}
                      <option value={DEMO_ENDPOINT_ID}>Simulasi Demo</option>
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}

          {welcome(config) && (
            <section className="card card__body qa-moderator">
              <div className="eyebrow">Moderator · Pembukaan dan perkenalan</div>
              <p>{welcome(config)}</p>
            </section>
          )}
          {debate.turns.map((t, idx) => (
            <Fragment key={t.id}>
              {isQA && idx % 4 === 0 && moderatorQuestion(t.round)}
              <TurnCard
                key={`${t.id}-${argumentRevisionCount(t)}`}
                turn={t}
                prior={debate.turns.slice(0, idx).filter((x) => x.status === "done")}
                config={config}
                onRetryJudge={retryJudge}
                onEditTurn={!running && !judging ? editTurn : undefined}
                onSaveManualJudge={manualReady ? setManualJudgement : undefined}
                canRetry={!running && !judging}
              />
              {isQA && idx % 4 === 3 && result(t.round)}
            </Fragment>
          ))}

          {isQA && next && debate.turns.length % 4 === 0 && moderatorQuestion(next.round)}
          {/* Manual Copy-Paste Workbench for next turn */}
          {isManual && next && debate.status !== "finished" && (
            <ManualWorkbench
              key={debate.turns.length}
              config={config}
              prior={doneTurns}
              step={next}
              stepIndex={debate.turns.length}
              totalSteps={schedule.length}
              onSubmitTurn={(speech) => {
                if (submitManualTurn(speech) && debate.turns.length + 1 === schedule.length) {
                  requestAnimationFrame(() => document.getElementById("manual-judging")?.scrollIntoView({ block: "start" }));
                }
              }}
            />
          )}

          {manualReady && (
            <ManualJudgePanel
              key={debate.turns.map(argumentRevisionCount).join("-")}
              debate={debate}
              onApply={applyManualJudgeBatch}
            />
          )}

          {!isManual && waitingForScores && !running && !judging && (
            <div className="card card__body">
              <b>Masih ada {progress.expected - progress.received} penilaian yang belum lengkap.</b>
              <p className="muted" style={{ margin: "4px 0 12px" }}>
                Hasil akhir muncul otomatis setelah semua juri menilai setiap giliran.
              </p>
              {progress.firstMissing && (
                <a className="btn btn--sm" href={`#turn-${progress.firstMissing.id}-scores`}>
                  Lihat giliran yang belum lengkap
                </a>
              )}
            </div>
          )}

          {/* Automated API status indicators */}
          {!isManual && running && next && debate.turns.at(-1)?.status === "done" && (
            <div className="next-up">
              <span className="spinner" /> Berikutnya: {config.debaters[next.side].name} — {phaseLabel(next, config.language)}
            </div>
          )}
          {!isManual && running && !next && judging && (
            <div className="next-up">
              <span className="spinner" /> Juri sedang menyelesaikan penilaian secara bergiliran
              {queue.queuedTotal > 0 ? ` (${queue.activeTotal} aktif, ${queue.queuedTotal} dalam antrian)` : ""}
              {queue.waitSeconds > 0 ? ` — menunggu kuota menit berikutnya (±${queue.waitSeconds} dtk)` : "…"}
            </div>
          )}
          {!isManual && paused && debate.turns.length === 0 && (
            <div className="card empty">
              <p className="muted">Debat otomatis belum dimulai.</p>
              <button id="btn-start-empty" type="button" className="btn btn--primary" onClick={start}>
                <IconPlay /> Mulai sekarang
              </button>
            </div>
          )}
          {reviewKey && (
            <FinalReviewPanel key={reviewKey} debate={debate} version={reviewKey} onSave={setFinalReview} />
          )}
          <div ref={bottomRef} />
        </section>

        <Scoreboard debate={debate} />
      </div>
    </>
  );
}

function ArenaLoader() {
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const [initial, setInitial] = useState<Debate | undefined>(undefined);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setInitial(id ? getDebate(id) : undefined);
      setLoaded(true);
    }, 0);
    return () => clearTimeout(t);
  }, [id]);

  if (!loaded)
    return (
      <div className="card empty">
        <span className="spinner" />
        <p className="muted" style={{ margin: 0 }}>
          Memuat arena debat…
        </p>
      </div>
    );
  if (!initial)
    return (
      <div className="card empty">
        <h1 className="h2">Debat tidak ditemukan</h1>
        <p className="muted">Debat ini tidak ditemukan di penyimpanan browser.</p>
        <Link href="/" className="btn">
          Buat debat baru
        </Link>
      </div>
    );

  return <ArenaView key={initial.id} initial={initial} />;
}

export default function DebatePage() {
  return (
    <Suspense fallback={<div style={{ minHeight: "40vh" }} />}>
      <ArenaLoader />
    </Suspense>
  );
}
