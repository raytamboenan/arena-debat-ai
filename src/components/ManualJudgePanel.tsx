"use client";

import { useMemo, useState } from "react";
import { copyToClipboard } from "@/components/ManualWorkbench";
import { IconCheck, IconCopy } from "@/components/icons";
import { phaseLabel } from "@/lib/debate";
import { parseManualBatch, turnCode } from "@/lib/manualScoring";
import { fullManualBatchJudgePrompt } from "@/lib/prompts";
import { fmt, validJudgements } from "@/lib/scoring";
import type { Debate } from "@/lib/types";

interface Props {
  debate: Debate;
  onApply: (judgeId: string, raw: string, replace: boolean) => void;
}

export default function ManualJudgePanel({ debate, onApply }: Props) {
  const { config, turns } = debate;
  const [selected, setSelected] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [replace, setReplace] = useState(false);
  const [preview, setPreview] = useState(false);
  const [copied, setCopied] = useState("");
  const [notice, setNotice] = useState("");
  const [saveError, setSaveError] = useState("");

  const saved = turns.map((t) => validJudgements(t, config));
  const judges = config.judges.map((judge) => ({
    ...judge,
    count: saved.filter((votes) => votes.some((v) => v.judgeId === judge.id)).length,
  }));
  const pending = judges.filter((j) => j.count < turns.length);
  const judge = judges.find((j) => j.id === selected) ?? pending[0] ?? judges[0];
  const judgeId = judge.id;
  const raw = drafts[judgeId] ?? "";
  const count = replace ? turns.length : turns.length - judge.count;
  const prompt = useMemo(() => fullManualBatchJudgePrompt(debate, judgeId), [debate, judgeId]);
  const { votes, error } = useMemo(() => {
    if (!raw.trim()) return {};
    try {
      return { votes: parseManualBatch(debate, judgeId, raw) };
    } catch (err) {
      return { error: (err as Error).message };
    }
  }, [debate, judgeId, raw]);

  const selectJudge = (id: string | null) => {
    setSelected(id);
    setReplace(false);
    setPreview(false);
    setCopied("");
    setNotice("");
    setSaveError("");
  };

  const copy = async () => {
    if (await copyToClipboard(prompt)) {
      setCopied(judgeId);
      setTimeout(() => setCopied(""), 2200);
    } else {
      setPreview(true);
    }
  };

  const apply = () => {
    if (!votes || !count) return;
    try {
      onApply(judgeId, raw, replace);
      setDrafts((old) => ({ ...old, [judgeId]: "" }));
      const next = pending.find((j) => j.id !== judgeId);
      selectJudge(next?.id ?? judgeId);
      setNotice(`${judge.name} · ${count} penilaian diterapkan.${next ? ` Lanjut ke ${next.name}.` : ""}`);
    } catch (err) {
      setSaveError((err as Error).message);
    }
  };

  return (
    <section id="manual-judging" className="card workbench final-judging" aria-labelledby="manual-judging-title">
      <div className="row final-judging__head">
        <h2 id="manual-judging-title" className="h3">Penilaian akhir</h2>
        <span className={pending.length ? "tag tag--gold" : "tag tag--ok"}>
          {judges.length - pending.length}/{judges.length} juri selesai
        </span>
      </div>
      {pending.length > 0 ? (
        <p className="hint">
          Satu prompt mencakup {turns.length} giliran kedua peserta. Tempel prompt di percakapan AI baru untuk setiap juri.
          Arena menempatkan skor dan komentar pada giliran yang sesuai.
        </p>
      ) : (
        <div className="row final-judging__head">
          <span>Semua juri telah menilai {turns.length} giliran.</span>
          <a className="btn btn--sm" href="#debate-scoreboard">Lihat skor akhir</a>
        </div>
      )}

      <div className="final-judging__judges" role="group" aria-label="Pilih juri untuk penilaian akhir">
        {judges.map((j) => (
          <button
            type="button"
            key={j.id}
            id={`batch-judge-${j.id}`}
            aria-pressed={j.id === judgeId}
            onClick={() => { if (j.id !== judgeId) selectJudge(j.id); }}
          >
            <strong>{j.name}</strong>
            <span className="mono">
              {j.count === turns.length && <IconCheck size={14} />}
              {j.count}/{turns.length}
            </span>
          </button>
        ))}
      </div>
      {notice && <div className="final-judging__success" role="status">{notice}</div>}

      {judge.count > 0 && (
        <label className="final-judging__replace">
          <input
            id="batch-replace"
            type="checkbox"
            checked={replace}
            onChange={(e) => { setReplace(e.target.checked); setNotice(""); }}
          />
          <span>
            Ganti {judge.count} nilai {judge.name} yang sudah tersimpan.
            <small className="hint">Perubahan disimpan di riwayat revisi setiap giliran.</small>
          </span>
        </label>
      )}

      {count > 0 && (
        <>
          <div className="field">
            <span className="label">1. Salin prompt untuk {judge.name}{judge.aiLabel?.trim() && ` · ${judge.aiLabel.trim()}`}</span>
            <div className="row">
              <button id="btn-copy-batch-prompt" className="btn" type="button" onClick={copy}>
                {copied === judgeId ? <IconCheck size={15} /> : <IconCopy size={15} />}
                {copied === judgeId ? "Prompt tersalin" : "Salin prompt juri"}
              </button>
              <button className="btn btn--sm btn--ghost" type="button" aria-expanded={preview} onClick={() => setPreview(!preview)}>
                {preview ? "Sembunyikan prompt" : "Lihat prompt"}
              </button>
            </div>
            {preview && <pre className="prompt-preview">{prompt}</pre>}
          </div>
          <div className="field">
            <label htmlFor="batch-reply">2. Tempel jawaban JSON lengkap dari {judge.name}</label>
            <textarea
              id="batch-reply"
              className="textarea mono"
              rows={4}
              spellCheck={false}
              placeholder={`Satu jawaban berisi ${turns.length} penilaian, mulai dari pembukaan A hingga penutup B…`}
              value={raw}
              aria-invalid={!!error}
              aria-describedby="batch-validation"
              onChange={(e) => {
                setDrafts({ ...drafts, [judgeId]: e.target.value });
                setSaveError("");
                setNotice("");
              }}
            />
            <div id="batch-validation" aria-live="polite">
              {error || saveError ? (
                <div className="turn__error">{error || saveError} Belum ada perubahan.</div>
              ) : votes ? (
                <span className="final-judging__success">{votes.length} giliran lengkap. Semua skor valid.</span>
              ) : (
                <span className="hint">Setiap giliran perlu {config.criteria.length} skor bulat 0–100 dan komentar.</span>
              )}
            </div>
          </div>
        </>
      )}

      {(votes || judge.count > 0) && (
        <details className="final-judging__review">
          <summary>{votes && count ? "Pratinjau penempatan nilai" : "Lihat nilai tersimpan"} · {judge.name}</summary>
          <table className="sb-table">
            <thead>
              <tr><th>Giliran</th><th>Tersimpan</th>{votes && count > 0 && <th>Setelah diterapkan</th>}</tr>
            </thead>
            <tbody>
              {turns.map((turn, i) => {
                const current = saved[i].find((v) => v.judgeId === judgeId);
                const result = !replace && current ? current : votes?.[i];
                return (
                  <tr key={turn.id}>
                    <td>
                      <a href={`#turn-${turn.id}-scores`}>{phaseLabel(turn, config.language)} · {turn.side ? "B" : "A"}</a>
                      <span className="sub">{turnCode(turn)}</span>
                    </td>
                    <td>{current ? fmt(current.average) : "–"}</td>
                    {votes && count > 0 && <td>{result && fmt(result.average)}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </details>
      )}

      {count > 0 && (
        <div className="row final-judging__head">
          <span className="hint">
            {judge.count && !replace ? "Hanya nilai yang belum lengkap akan diisi." : "Bobot tiap babak dihitung otomatis."}
          </span>
          <button id="btn-apply-batch" className="btn btn--primary" type="button" disabled={!votes} onClick={apply}>
            <IconCheck size={15} /> Terapkan {count} penilaian
          </button>
        </div>
      )}
    </section>
  );
}
