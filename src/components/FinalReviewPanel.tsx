"use client";

import { useRef, useState } from "react";
import { copyToClipboard } from "@/components/ManualWorkbench";
import { IconCheck, IconCopy, IconDownload, IconEdit, IconUpload } from "@/components/icons";
import { SUMMARY_WORDS } from "@/lib/qa";
import { spokenWords } from "@/lib/spoken";
import { exportMarkdown, exportScript } from "@/lib/export";
import { currentReview, readReview } from "@/lib/finalReview";
import { fullFinalReviewPrompt } from "@/lib/prompts";
import type { Debate } from "@/lib/types";

interface Props {
  debate: Debate;
  version: string;
  onSave: (raw: string, version: string) => Debate;
}

export default function FinalReviewPanel({ debate, version, onSave }: Props) {
  const saved = currentReview(debate);
  const [editing, setEditing] = useState(!saved);
  const [draft, setDraft] = useState(saved);
  const [showPrompt, setShowPrompt] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const upload = useRef<HTMLInputElement>(null);

  async function copy(kind: "prompt" | "review") {
    setError("");
    setMessage("");
    const prompt = kind === "prompt";
    if (await copyToClipboard(prompt ? fullFinalReviewPrompt(debate) : saved)) {
      setMessage(prompt ? "Prompt tersalin. Tempel di percakapan AI baru." : "Narasi tersalin.");
    } else {
      if (prompt) setShowPrompt(true);
      setError("Salin teks yang ditampilkan secara manual.");
    }
  }

  async function loadFile(file: File) {
    setError("");
    setMessage("");
    if (!/\.(txt|md)$/i.test(file.name) || file.size > 65536) {
      setError("Pilih berkas teks .txt atau .md hingga 64 KB.");
      return;
    }
    setReading(true);
    try {
      const raw = await file.text();
      readReview(raw, version);
      setDraft(raw);
      setMessage("Berkas dibaca. Periksa isi ulasan, lalu simpan.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setReading(false);
    }
  }

  function finishEdit() {
    setEditing(false);
    setShowPrompt(false);
    setError("");
    setMessage("");
  }

  function save(download: boolean) {
    try {
      const updated = onSave(draft, version);
      finishEdit();
      setMessage("Catatan tersimpan dan disertakan di akhir Markdown.");
      if (download) exportMarkdown(updated);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <section id="final-review" className="card workbench jury-review" aria-labelledby="review-title">
      <div className="row jury-review__head">
        <h2 id="review-title" className="h3">Catatan Akhir Dewan Juri</h2>
        <span className="tag tag--gold">{debate.config.judges.length} juri · {debate.turns.length} giliran</span>
      </div>
      {editing ? (
        <>
          {debate.finalReview && !saved && (
            <p className="reassess-note">Debat atau penilaian berubah. Gunakan prompt baru untuk memperbarui catatan.</p>
          )}
          <div className="field">
            <span className="label">1. Buat satu ulasan untuk kedua peserta</span>
            <span className="hint">
              Salin prompt ke AI pilihanmu. Isinya mencakup seluruh jawaban peserta, referensi, skor dan komentar juri.
              Arena tidak mengirim data ke API untuk langkah ini.
            </span>
            <div className="row">
              <button id="copy-review-prompt" type="button" className="btn" onClick={() => copy("prompt")}>
                <IconCopy size={15} /> Salin prompt ulasan
              </button>
              <button type="button" className="btn btn--sm btn--ghost" aria-expanded={showPrompt}
                onClick={() => setShowPrompt(!showPrompt)}>
                {showPrompt ? "Sembunyikan prompt" : "Lihat prompt"}
              </button>
            </div>
            {showPrompt && <pre className="prompt-preview">{fullFinalReviewPrompt(debate)}</pre>}
          </div>
          <div className="field">
            <div className="row jury-review__head">
              <label htmlFor="review-text">2. Tempel atau unggah jawaban AI</label>
              <input
                ref={upload}
                id="review-file"
                type="file"
                hidden
                accept=".txt,.md"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void loadFile(file);
                }}
              />
              <button id="upload-review" type="button" className="btn btn--sm" disabled={reading}
                onClick={() => upload.current?.click()}>
                <IconUpload size={14} /> {reading ? "Membaca…" : "Unggah .txt / .md"}
              </button>
            </div>
            <textarea
              id="review-text"
              className="textarea"
              rows={7}
              placeholder="Tempel satu ulasan gabungan di sini…"
              value={draft}
              disabled={reading}
              onChange={(e) => { setDraft(e.target.value); setError(""); setMessage(""); }}
              aria-describedby="review-help"
            />
            <span className="hint">{spokenWords(draft.trim().replace(/^\[\[ARENA-[^\]]+\]\]/, ""), debate.config.language)}/{SUMMARY_WORDS} kata lisan · Maksimal 1 menit pada 120 kata per menit.</span>
            <span id="review-help" className="hint">
              {draft.trim() && !draft.trim().startsWith("[[ARENA-") && draft !== saved
                ? "Teks tanpa kode versi. Pastikan isi ulasan sesuai dengan debat dan skor terbaru."
                : "Kode versi di awal jawaban akan dihapus dari narasi. Periksa isi ulasan sebelum menyimpan."}
            </span>
          </div>
          <div className="row">
            <button id="save-review" type="button" className="btn btn--primary" disabled={reading || !draft.trim()} onClick={() => save(false)}>
              <IconCheck size={15} /> {saved ? "Simpan perubahan" : "Simpan catatan"}
            </button>
            <button id="save-review-md" type="button" className="btn" disabled={reading || !draft.trim()} onClick={() => save(true)}>
              <IconDownload size={15} /> Simpan &amp; unduh .md
            </button>
            {saved && <button type="button" className="btn btn--ghost" disabled={reading} onClick={finishEdit}>Batal</button>}
          </div>
        </>
      ) : (
        <>
          <div className="jury-review__text">{saved}</div>
          <div className="row">
            <button id="download-review-md" type="button" className="btn btn--sm btn--primary" onClick={() => exportMarkdown(debate)}>
              <IconDownload size={14} /> Unduh Markdown lengkap
            </button>
            <button id="copy-review" type="button" className="btn btn--sm" onClick={() => copy("review")}>
              <IconCopy size={14} /> Salin narasi
            </button>
            <button type="button" className="btn btn--sm" onClick={() => exportScript(debate, "review")}>
              <IconDownload size={14} /> Unduh .txt
            </button>
            <button id="edit-review" type="button" className="btn btn--sm btn--ghost"
              onClick={() => { setDraft(saved); setMessage(""); setError(""); setEditing(true); }}>
              <IconEdit size={14} /> Edit
            </button>
            <span className="hint">{spokenWords(saved, debate.config.language)} kata lisan</span>
          </div>
          <span className="hint">Markdown lengkap memuat nilai tiap juri dan catatan ini untuk dibacakan moderator setelah pengumuman hasil.</span>
        </>
      )}
      {error && <div role="alert" className="turn__error">{error}</div>}
      {message && <span className="jury-review__message" role="status">{message}</span>}
    </section>
  );
}
