"use client";

import { spokenWords, spokenText } from "@/lib/spoken";
import { useEffect, useState } from "react";
import { IconCheck, IconChevron, IconCopy, IconPlay, IconRefresh, IconStop } from "@/components/icons";
import {
  countWords,
  estimateSpeakingSeconds,
  formatClock,
  phaseLabel,
  turnSeconds,
  wordRange,
} from "@/lib/debate";
import { fullManualDebaterPrompt, turnFocus } from "@/lib/prompts";
import { evidenceError, referenceMarker, splitSpeech } from "@/lib/speech";
import type { DebateConfig, ScheduleStep, Speech, Turn } from "@/lib/types";

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fallback below for cross-site iframes */
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

interface Props {
  config: DebateConfig;
  prior: Turn[];
  step: ScheduleStep;
  stepIndex: number;
  totalSteps: number;
  onSubmitTurn: (speech: Speech) => void;
}

export default function ManualWorkbench({ config, prior, step, stepIndex, totalSteps, onSubmitTurn }: Props) {
  const allotSec = turnSeconds(config, step.phase);
  const [reply, setReply] = useState("");
  const [copied, setCopied] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const [err, setErr] = useState("");
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerRemain, setTimerRemain] = useState(allotSec);

  useEffect(() => {
    if (!timerRunning) return;
    const id = setInterval(() => {
      setTimerRemain((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [timerRunning]);

  const debater = config.debaters[step.side];
  const side = step.side === 0 ? "a" : "b";
  const promptText = fullManualDebaterPrompt(config, prior, step);
  const speech = splitSpeech(reply);
  const words = countWords(speech.content);
  const estSec = estimateSpeakingSeconds(speech.content, config.language);
  const spoken = spokenWords(speech.content, config.language);

  const handleCopy = async () => {
    const ok = await copyToClipboard(promptText);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2400);
    } else {
      setShowPrompt(true);
    }
  };

  const handleSave = () => {
    if (!speech.content) {
      setErr("Isi naskah lisan sebelum menyimpan giliran. Referensi saja belum cukup.");
      return;
    }
    if (step.phase !== "closing" && evidenceError(speech)) { setErr(evidenceError(speech)); return; }
    setErr("");
    setTimerRunning(false);
    onSubmitTurn(speech);
    setReply("");
    setCopied(false);
  };

  return (
    <section className={`card workbench workbench--${side}`} id="manual-workbench">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="row" style={{ gap: 10 }}>
          <div className={`avatar avatar--sm avatar--${side}`}>{debater.name.charAt(0).toUpperCase()}</div>
          <div>
            <div className={`side-label side-label--${side}`}>
              Giliran {stepIndex + 1} dari {totalSteps} · {phaseLabel(step, config.language)}
            </div>
            <div style={{ fontWeight: 600, fontSize: 16 }}>
              {debater.name}
              {debater.aiLabel?.trim() ? (
                <span className="faint" style={{ fontWeight: 400, fontSize: 13 }}>
                  {" "}
                  · buka di {debater.aiLabel.trim()}
                </span>
              ) : null}
            </div>
          </div>
        </div>
        <div className="row" style={{ gap: 6 }}>
          <span className={timerRemain <= 10 ? "tag tag--warn mono" : "tag tag--gold mono"}>
            ⏱ {formatClock(timerRemain)}
          </span>
          <button
            id="btn-manual-timer-toggle"
            type="button"
            className="btn btn--sm"
            onClick={() => {
              if (timerRemain === 0) setTimerRemain(allotSec);
              setTimerRunning((r) => !r);
            }}
          >
            {timerRunning ? <IconStop size={12} /> : <IconPlay size={12} />}
            {timerRunning ? "Jeda" : timerRemain < allotSec && timerRemain > 0 ? "Lanjut" : "Mulai timer"}
          </button>
          {timerRemain < allotSec && (
            <button
              id="btn-manual-timer-reset"
              type="button"
              className="btn btn--sm btn--ghost"
              aria-label="Atur ulang timer"
              onClick={() => {
                setTimerRunning(false);
                setTimerRemain(allotSec);
              }}
            >
              <IconRefresh size={13} />
            </button>
          )}
        </div>
      </div>

      {/* Step 1: Copy prompt */}
      <div className="field">
        <span className="label">Langkah 1 — Salin prompt giliran ini ({wordRange(allotSec)} kata lisan)</span>
        <span className="hint">{turnFocus(step, config.language, config.mode === "qa")}</span>
        <div className="row">
          <button id="btn-copy-debater-prompt" type="button" className="btn" onClick={handleCopy}>
            {copied ? <IconCheck size={15} /> : <IconCopy size={15} />}
            {copied ? "Prompt Tersalin!" : `Salin Prompt untuk ${debater.name}`}
          </button>
          <button
            id="btn-toggle-prompt"
            type="button"
            className="btn btn--sm btn--ghost"
            onClick={() => setShowPrompt((s) => !s)}
          >
            {showPrompt ? "Sembunyikan isi prompt" : "Lihat isi prompt"}
            <IconChevron size={14} style={{ transform: showPrompt ? "rotate(180deg)" : undefined }} />
          </button>
        </div>
        {showPrompt && <pre className="prompt-preview">{promptText}</pre>}
      </div>

      {/* Step 2: Paste AI answer */}
      <div className="field">
        <label htmlFor="manual-turn-input" style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
          <span>Langkah 2 — Tempel jawaban dari AI</span>
          <span className="mono faint">
            Estimasi bicara ~{estSec} dtk / {formatClock(allotSec)} ({words} kata tertulis · {spoken} kata lisan)
          </span>
        </label>
        <textarea
          id="manual-turn-input"
          className="textarea"
          rows={5}
          placeholder={`Tempel hasil ${phaseLabel(step, config.language).toLowerCase()} dari ${debater.name} di sini…`}
          value={reply}
          onChange={(e) => { setReply(e.target.value); setErr(""); }}
        />
        <span className="hint">
          Tempel jawaban lengkap. Bagian setelah <code>{referenceMarker[config.language]}</code> disimpan sebagai referensi dan tidak dibacakan.
        </span>
        {estSec > allotSec && <div role="status" className="warn-box">
          Estimasi melebihi jatah {estSec - allotSec} detik. Ringkas pengulangan tanpa menghapus data. Naskah tetap bisa disimpan utuh.
        </div>}
        {config.language === "id" && /\d/.test(speech.content) && (
          <details className="speech-notes">
            <summary>Pratinjau pengucapan angka</summary>
            <p>{spokenText(speech.content)}</p>
          </details>
        )}
        {speech.references && (
          <details className="speech-notes">
            <summary>Referensi terpisah · lihat pratinjau naskah</summary>
            <b>Naskah untuk suara</b>
            <p>{speech.content || "Naskah masih kosong."}</p>
            <b>Referensi untuk juri dan editor</b>
            <p>{speech.references}</p>
          </details>
        )}
      </div>

      {err && <div className="turn__error" style={{ marginTop: 0 }}>{err}</div>}

      <div className="row" style={{ justifyContent: "space-between" }}>
        <span className="hint">
          Setelah giliran terakhir tersimpan, cukup salin satu prompt dan tempel satu jawaban untuk tiap juri.
        </span>
        <button id="btn-submit-manual-turn" type="button" className="btn btn--primary" style={{ padding: "11px 20px" }} onClick={handleSave}>
          <IconPlay size={14} /> {stepIndex + 1 === totalSteps ? "Simpan & lanjut ke penilaian" : "Simpan argumen"}
        </button>
      </div>
    </section>
  );
}
