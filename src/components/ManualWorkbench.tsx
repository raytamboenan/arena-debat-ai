"use client";

import { useState } from "react";
import { IconCheck, IconChevron, IconCopy, IconPlay } from "@/components/icons";
import { phaseLabel } from "@/lib/debate";
import { fullManualDebaterPrompt } from "@/lib/prompts";
import type { DebateConfig, ScheduleStep, Turn } from "@/lib/types";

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
  onSubmitTurn: (content: string) => void;
}

export default function ManualWorkbench({ config, prior, step, stepIndex, totalSteps, onSubmitTurn }: Props) {
  const [reply, setReply] = useState("");
  const [copied, setCopied] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const [err, setErr] = useState("");

  const debater = config.debaters[step.side];
  const side = step.side === 0 ? "a" : "b";
  const promptText = fullManualDebaterPrompt(config, prior, step);
  const words = reply.trim() ? reply.trim().split(/\s+/).length : 0;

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
    if (!reply.trim()) {
      setErr("Tempel atau ketik dulu jawaban argumen dari AI sebelum menyimpan giliran.");
      return;
    }
    setErr("");
    onSubmitTurn(reply);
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
        <span className="tag tag--gold">Mode Manual (Copy-Paste)</span>
      </div>

      {/* Step 1: Copy prompt */}
      <div className="field">
        <span className="label">Langkah 1 — Salin prompt giliran ini ke chat AI pilihanmu</span>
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
        <label htmlFor="manual-turn-input" style={{ display: "flex", justifyContent: "space-between" }}>
          <span>Langkah 2 — Tempel jawaban dari AI</span>
          <span className="mono faint">
            {words} / {config.wordLimit} kata
          </span>
        </label>
        <textarea
          id="manual-turn-input"
          className="textarea"
          rows={5}
          placeholder={`Tempel hasil argumen ${phaseLabel(step, config.language).toLowerCase()} dari ${debater.name} di sini…`}
          value={reply}
          onChange={(e) => setReply(e.target.value)}
        />
      </div>

      {err && <div className="turn__error" style={{ marginTop: 0 }}>{err}</div>}

      <div className="row" style={{ justifyContent: "space-between" }}>
        <span className="hint">
          Setelah disimpan, kamu bisa langsung menilai giliran ini dengan prompt juri atau lanjut ke giliran berikutnya.
        </span>
        <button id="btn-submit-manual-turn" type="button" className="btn btn--primary" style={{ padding: "11px 20px" }} onClick={handleSave}>
          <IconPlay size={14} /> Simpan Argumen Giliran Ini
        </button>
      </div>
    </section>
  );
}
