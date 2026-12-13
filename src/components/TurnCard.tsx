"use client";

import { useEffect, useState } from "react";
import RevisionHistory from "@/components/RevisionHistory";
import { copyToClipboard } from "@/components/ManualWorkbench";
import { IconCheck, IconChevron, IconCopy, IconEdit, IconRefresh } from "@/components/icons";
import {
  estimateSpeakingSeconds,
  formatClock,
  phaseLabel,
  turnSeconds,
} from "@/lib/debate";
import { fullManualJudgePrompt } from "@/lib/prompts";
import { participantSubtitle } from "@/lib/providers";
import { needsReassessment } from "@/lib/revisions";
import { fmt, parseJudgementText, phaseWeights, turnScore, validateJudgement } from "@/lib/scoring";
import { speechOf, splitSpeech } from "@/lib/speech";
import type { DebateConfig, JudgeScore, Speech, Turn } from "@/lib/types";

interface Props {
  turn: Turn;
  prior: Turn[];
  config: DebateConfig;
  defaultOpen?: boolean;
  onRetryJudge?: (turnId: string, judgeId: string) => void;
  onEditTurn?: (turnId: string, speech: Speech) => void;
  onSaveManualJudge?: (turnId: string, score: JudgeScore) => void;
  canRetry: boolean;
}

export default function TurnCard({
  turn,
  prior,
  config,
  defaultOpen = false,
  onRetryJudge,
  onEditTurn,
  onSaveManualJudge,
  canRetry,
}: Props) {
  const isManual = config.mode === "manual";
  const [open, setOpen] = useState(defaultOpen);
  const [editingText, setEditingText] = useState(false);
  const speech = speechOf(turn);
  const [draftText, setDraftText] = useState(speech.content);
  const [draftRefs, setDraftRefs] = useState(speech.references ?? "");
  const [copyStatus, setCopyStatus] = useState("");
  const draft = splitSpeech(draftText, draftRefs);
  const changed = draft.content !== speech.content || draft.references !== speech.references;

  // Manual judge entry state
  const firstUnscoredJudge =
    config.judges.find((j) => !turn.judgements.some((x) => x.judgeId === j.id && !x.error))?.id ??
    config.judges[0]?.id ??
    "";
  const [activeJudgeId, setActiveJudgeId] = useState(firstUnscoredJudge);
  const [pasteBox, setPasteBox] = useState("");
  const [copiedJudge, setCopiedJudge] = useState(false);
  const [showJudgePrompt, setShowJudgePrompt] = useState(false);
  const [manualErr, setManualErr] = useState("");

  const activeJudge = config.judges.find((j) => j.id === activeJudgeId) ?? config.judges[0];
  const existingForActive = turn.judgements.find((x) => x.judgeId === activeJudge?.id);

  const [directScores, setDirectScores] = useState<Record<string, string>>(() =>
    Object.fromEntries(config.criteria.map((c) => [c.id, String(existingForActive?.scores?.[c.id] ?? "")])),
  );
  const [directComment, setDirectComment] = useState(existingForActive?.comment ?? "");

  const selectJudgeTab = (jid: string) => {
    setActiveJudgeId(jid);
    setManualErr("");
    setPasteBox("");
    const ex = turn.judgements.find((x) => x.judgeId === jid);
    setDirectScores(Object.fromEntries(config.criteria.map((c) => [c.id, String(ex?.scores?.[c.id] ?? "")])));
    setDirectComment(ex?.comment ?? "");
  };

  const weights = phaseWeights(config.criteria, turn.phase);
  const side = turn.side === 0 ? "a" : "b";
  const d = config.debaters[turn.side];
  const score = turnScore(turn, config);
  const streaming = turn.status === "streaming";
  const thinking = streaming && !turn.content;
  const speaking = streaming && Boolean(turn.content);
  const doneJudges = turn.judgements.length;
  const showFoot = turn.status === "done" && config.judges.length > 0;
  const allotSec = turnSeconds(config, turn.phase);

  const [elapsedSec, setElapsedSec] = useState(0);
  useEffect(() => {
    if (!thinking) return;
    const t0 = Date.now();
    const timer = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - t0) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [thinking]);

  const [speakElapsedSec, setSpeakElapsedSec] = useState(0);
  useEffect(() => {
    if (!speaking) return;
    const t0 = Date.now();
    const timer = setInterval(() => {
      setSpeakElapsedSec(Math.floor((Date.now() - t0) / 1000));
    }, 250);
    return () => clearInterval(timer);
  }, [speaking]);

  const remainingSec = Math.max(0, allotSec - speakElapsedSec);
  const pctRemaining = Math.max(0, Math.min(100, ((allotSec - speakElapsedSec) / allotSec) * 100));
  const estSpokenSec = turn.status === "done" ? estimateSpeakingSeconds(speech.content) : 0;

  const handleCopyJudgePrompt = async () => {
    if (!activeJudge) return;
    const text = fullManualJudgePrompt(config, prior, turn, activeJudge.name);
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedJudge(true);
      setTimeout(() => setCopiedJudge(false), 2200);
    } else {
      setShowJudgePrompt(true);
    }
  };

  const saveScores = (fromPaste: boolean) => {
    if (!activeJudge || !onSaveManualJudge) return;
    setManualErr("");
    try {
      const result = fromPaste
        ? parseJudgementText(pasteBox, config, turn.phase)
        : validateJudgement(directScores, directComment, config, turn.phase);
      onSaveManualJudge(turn.id, { judgeId: activeJudge.id, ...result });
      const nextJudge = config.judges.find(
        (j) => j.id !== activeJudge.id && !turn.judgements.some((x) => x.judgeId === j.id && !x.error),
      );
      if (nextJudge) selectJudgeTab(nextJudge.id);
      else {
        setPasteBox("");
        setDirectScores(Object.fromEntries(config.criteria.map((c) => [c.id, String(result.scores[c.id])])));
        setDirectComment(result.comment);
      }
    } catch (e) {
      setManualErr((e as Error).message);
    }
  };

  return (
    <article className={`turn turn--${side}`} id={`turn-${turn.id}`}>
      <div className={`avatar avatar--sm avatar--${side}`} aria-hidden>
        {d.name.charAt(0).toUpperCase()}
      </div>
      <div className="turn__bubble">
        <div className="turn__meta">
          <span className="turn__name">{d.name}</span>
          <span className="tag">{phaseLabel(turn, config.language)}</span>
          <span className="faint" style={{ fontSize: 12 }}>
            {participantSubtitle(config.mode, d)}
          </span>
          {thinking && (
            <span className="tag mono" style={{ marginLeft: "auto" }}>
              ⏱ Jatah {formatClock(allotSec)}
            </span>
          )}
          {speaking && (
            <span
              className={remainingSec <= 10 ? "tag tag--warn mono" : "tag tag--gold mono"}
              style={{ marginLeft: "auto" }}
            >
              ⏱ {remainingSec > 0 ? `Waktu bicara ${formatClock(remainingSec)}` : "00:00 · Menuntaskan kalimat"}
            </span>
          )}
          {turn.status === "done" && estSpokenSec > 0 && (
            <span className="tag mono" title={`Estimasi durasi pidato lisan dari jatah ${formatClock(allotSec)}`}>
              ⏱ ~{estSpokenSec} dtk
            </span>
          )}
          {turn.status === "done" && !editingText && speech.content && (
            <button
              type="button"
              className="btn btn--sm btn--ghost"
              style={{ marginLeft: "auto", padding: "3px 8px", fontSize: 12 }}
              onClick={async () => {
                const copied = await copyToClipboard(speech.content);
                setCopyStatus(copied ? "Tersalin" : "Gagal menyalin");
                setTimeout(() => setCopyStatus(""), 2200);
              }}
            >
              <IconCopy size={13} /> {copyStatus || "Salin naskah"}
            </button>
          )}
          {turn.status === "done" && onEditTurn && !editingText && (
            <button
              type="button"
              className="btn btn--sm btn--ghost"
              style={{ padding: "3px 8px", fontSize: 12 }}
              onClick={() => {
                setDraftText(speech.content);
                setDraftRefs(speech.references ?? "");
                setEditingText(true);
              }}
            >
              <IconEdit size={13} /> Edit
            </button>
          )}
        </div>

        {speaking && (
          <div className="podium-timer" aria-hidden>
            <span
              className={`podium-timer__fill podium-timer__fill--${remainingSec <= 10 ? "warn" : side}`}
              style={{ width: `${pctRemaining}%` }}
            />
          </div>
        )}

        {editingText ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <label className="label" htmlFor={`speech-${turn.id}`}>Naskah lisan</label>
            <textarea
              id={`speech-${turn.id}`}
              className="textarea"
              rows={4}
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
            />
            <label className="label" htmlFor={`notes-${turn.id}`}>Referensi (tidak dibacakan)</label>
            <textarea
              id={`notes-${turn.id}`}
              className="textarea"
              rows={3}
              value={draftRefs}
              onChange={(e) => setDraftRefs(e.target.value)}
            />
            {doneJudges > 0 && (
              <p className="score-info">
                Mengubah naskah atau referensi akan mengarsipkan skor dan komentar lama. Semua juri perlu menilai ulang giliran ini.
              </p>
            )}
            <div className="row">
              <button
                type="button"
                className="btn btn--sm"
                disabled={!onEditTurn || !draft.content || !changed}
                onClick={() => {
                  onEditTurn?.(turn.id, draft);
                  setEditingText(false);
                }}
              >
                <IconCheck size={14} /> Simpan perubahan
              </button>
              <button type="button" className="btn btn--sm btn--ghost" onClick={() => setEditingText(false)}>
                Batal
              </button>
            </div>
          </div>
        ) : thinking ? (
          <div className="next-up" style={{ padding: 0 }}>
            <span className="spinner" />{" "}
            <span>
              {turn.statusNote || (turn.queued ? "Menunggu giliran antrian API…" : "Menyusun argumen…")}
              {elapsedSec > 0 ? <span className="mono faint"> ({elapsedSec} dtk)</span> : null}
            </span>
          </div>
        ) : (
          <>
            <div className={`turn__text${streaming ? " turn__text--streaming" : ""}`}>{speech.content}</div>
            {turn.status === "done" && speech.references && (
              <details className="speech-notes">
                <summary>Referensi · tidak dibacakan</summary>
                <p>{speech.references}</p>
                <span className="hint">Periksa sumber asli sebelum menerbitkan video.</span>
              </details>
            )}
            {speaking && turn.statusNote && (
              <div className="hint" style={{ marginTop: 8 }}>
                {turn.statusNote}
              </div>
            )}
          </>
        )}

        {turn.status === "error" && <div className="turn__error">⚠ {turn.error}</div>}

        {showFoot && !editingText && (
          <div className="turn__foot">
            {needsReassessment(turn, config) && (
              <div className="reassess-note" role="status">
                <b>Perlu dinilai ulang</b>
                <span>{isManual ? "Isi skor untuk versi terbaru." : "Klik Lengkapi penilaian atau Lanjutkan untuk meminta skor baru."}</span>
              </div>
            )}
            <button
              type="button"
              className="score-strip"
              id={`turn-${turn.id}-scores`}
              onClick={() => setOpen((o) => !o)}
              aria-expanded={open}
              disabled={!isManual && !doneJudges}
            >
              <span className={`score-strip__total ${Number.isFinite(score) ? "" : "faint"}`}>
                {turn.judging && !Number.isFinite(score) ? (
                  <span className="spinner" style={{ display: "inline-block" }} />
                ) : (
                  fmt(score)
                )}
              </span>
              <span className="score-strip__judges">
                {config.judges.map((j) => {
                  const r = turn.judgements.find((x) => x.judgeId === j.id);
                  if (!r) {
                    const isActive = turn.activeJudgeIds?.includes(j.id);
                    return (
                      <span key={j.id} className="jpill jpill--pending">
                        {j.name}{" "}
                        <b style={isActive ? { color: "var(--gold)" } : undefined}>
                          {turn.judging ? (isActive ? "Menilai…" : "Antre") : isManual ? "Nilai" : "–"}
                        </b>
                      </span>
                    );
                  }
                  if (r.error)
                    return (
                      <span key={j.id} className="jpill jpill--error" title={r.error}>
                        {j.name} <b style={{ color: "inherit" }}>!</b>
                      </span>
                    );
                  return (
                    <span key={j.id} className="jpill">
                      {j.name} <b>{fmt(r.average)}</b>
                    </span>
                  );
                })}
              </span>
              {(isManual || doneJudges > 0) && (
                <IconChevron
                  className="faint"
                  style={{ transform: open ? "rotate(180deg)" : undefined, transition: "transform .25s" }}
                />
              )}
            </button>

            {open && isManual && activeJudge && onSaveManualJudge && (
              <div className="manual-judge-box">
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <span className="label">Penilaian Juri Manual ({config.criteria.length} Indikator)</span>
                  <div className="segmented" role="tablist" aria-label="Pilih juri">
                    {config.judges.map((j) => {
                      const r = turn.judgements.find((x) => x.judgeId === j.id && !x.error);
                      return (
                        <button
                          key={j.id}
                          type="button"
                          id={`tab-${turn.id}-${j.id}`}
                          aria-pressed={activeJudge.id === j.id}
                          onClick={() => selectJudgeTab(j.id)}
                        >
                          {j.name} {r ? `(${fmt(r.average)})` : ""}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Copy judge prompt + Paste AI response */}
                <div className="row">
                  <button
                    id={`copy-judge-${turn.id}`}
                    type="button"
                    className="btn btn--sm"
                    onClick={handleCopyJudgePrompt}
                  >
                    {copiedJudge ? <IconCheck size={14} /> : <IconCopy size={14} />}
                    {copiedJudge ? "Prompt Juri Tersalin!" : `Salin Prompt Juri (${activeJudge.name})`}
                  </button>
                  <button
                    type="button"
                    className="btn btn--sm btn--ghost"
                    onClick={() => setShowJudgePrompt((s) => !s)}
                  >
                    {showJudgePrompt ? "Sembunyikan prompt" : "Lihat prompt juri"}
                  </button>
                </div>

                {showJudgePrompt && (
                  <pre className="prompt-preview">
                    {fullManualJudgePrompt(config, prior, turn, activeJudge.name)}
                  </pre>
                )}

                <div className="field">
                  <label htmlFor={`paste-judge-${turn.id}`}>
                    Cara 1 — Tempel balasan JSON / skor dari AI Juri ({activeJudge.name})
                  </label>
                  <div className="row" style={{ alignItems: "stretch" }}>
                    <textarea
                      id={`paste-judge-${turn.id}`}
                      className="textarea mono"
                      rows={2}
                      style={{ flex: 1, fontSize: 12.5, minHeight: 54 }}
                      placeholder='Tempel jawaban AI juri di sini (mis. {"scores": {...}, "comment": "..."})'
                      value={pasteBox}
                      onChange={(e) => setPasteBox(e.target.value)}
                    />
                    <button
                      id={`apply-paste-${turn.id}`}
                      type="button"
                      className="btn"
                      onClick={() => saveScores(true)}
                    >
                      Terapkan Skor
                    </button>
                  </div>
                </div>

                <div className="field">
                  <span className="label">Cara 2 — Isi atau ubah semua skor dengan bilangan bulat 0–100</span>
                  <span className="weight-note">
                    {weights
                      ? "Masukkan nilai asli. Bobot diterapkan otomatis." + (turn.phase === "opening" ? " Sanggahan tetap diisi, tetapi tidak dihitung saat pembukaan." : "")
                      : "Semua indikator berbobot sama."}
                  </span>
                  <div className="manual-crit-inputs">
                    {config.criteria.map((c) => (
                      <div key={c.id} className="manual-crit-field">
                        <label htmlFor={`direct-${turn.id}-${c.id}`}>
                          <span>{c.name}</span>
                          {weights && <b className="mono">{weights[c.id]}%</b>}
                        </label>
                        <input
                          id={`direct-${turn.id}-${c.id}`}
                          type="number"
                          min={0}
                          max={100}
                          step={1}
                          required
                          inputMode="numeric"
                          placeholder="0–100"
                          className="input mono"
                          style={{ padding: "6px 9px", fontSize: 13.5 }}
                          value={directScores[c.id] ?? ""}
                          onChange={(e) => setDirectScores({ ...directScores, [c.id]: e.target.value })}
                        />
                      </div>
                    ))}
                  </div>
                  <div className="row" style={{ marginTop: 6 }}>
                    <input
                      id={`comment-${turn.id}`}
                      className="input"
                      style={{ flex: 1 }}
                      placeholder={`Komentar singkat ${activeJudge.name} (opsional)`}
                      value={directComment}
                      onChange={(e) => setDirectComment(e.target.value)}
                    />
                    <button
                      id={`save-direct-${turn.id}`}
                      type="button"
                      className="btn"
                      onClick={() => saveScores(false)}
                    >
                      <IconCheck size={14} /> Simpan Skor {activeJudge.name}
                    </button>
                  </div>
                </div>

                {manualErr && <div role="alert" className="turn__error" style={{ marginTop: 0 }}>{manualErr}</div>}
              </div>
            )}

            {open && doneJudges > 0 && (
              <div className="judge-detail">
                {config.judges.map((j) => {
                  const r = turn.judgements.find((x) => x.judgeId === j.id);
                  if (!r) return null;
                  return (
                    <div key={j.id} className="judge-detail__item">
                      <header>
                        <span>
                          <b>{j.name}</b>{" "}
                          <span className="faint">· {participantSubtitle(config.mode, j)}</span>
                        </span>
                        <div className="row">
                          {!r.error && <b className="mono" style={{ fontSize: 15 }}>{fmt(r.average)}</b>}
                          {canRetry && !isManual && onRetryJudge && (
                            <button
                              type="button"
                              className="btn btn--sm"
                              onClick={() => onRetryJudge(turn.id, j.id)}
                              id={`retry-${turn.id}-${j.id}`}
                            >
                              <IconRefresh size={14} /> Nilai ulang
                            </button>
                          )}
                        </div>
                      </header>
                      {r.error ? (
                        <p style={{ color: "var(--danger)" }}>{r.error}</p>
                      ) : (
                        <>
                          {r.comment && <p>{r.comment}</p>}
                          <div className="crit-grid">
                            {config.criteria.map((c) => {
                              const v = r.scores[c.id];
                              return (
                                <div key={c.id} className="crit">
                                  <div className="crit__row">
                                    <span>{c.name}{weights && ` · ${weights[c.id]}%`}</span>
                                    <b>{typeof v === "number" ? v : "–"}</b>
                                  </div>
                                  <div className={`bar bar--${side}`}>
                                    <span style={{ width: `${typeof v === "number" ? v : 0}%` }} />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
        <RevisionHistory turn={turn} config={config} />
      </div>
    </article>
  );
}
