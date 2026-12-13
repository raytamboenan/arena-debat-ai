"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { IconDownload, IconEye, IconTrash, IconUpload } from "@/components/icons";
import ScriptDownloads from "@/components/ScriptDownloads";
import { fmt, scoringProgress, sideStats } from "@/lib/scoring";
import { download, exportMarkdown } from "@/lib/export";
import { deleteDebate, importDebates, listDebates } from "@/lib/storage";
import type { Debate } from "@/lib/types";

export default function HistoryPage() {
  const [items, setItems] = useState<Debate[]>([]);
  const [toast, setToast] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setItems(listDebates()), 0);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  const onImport = async (file: File) => {
    try {
      const data = JSON.parse(await file.text());
      const n = importDebates(Array.isArray(data) ? data : [data]);
      setItems(listDebates());
      setToast(n ? `${n} debat berhasil diimpor.` : "Tidak ada debat valid di file itu.");
    } catch {
      setToast("File JSON tidak valid.");
    }
  };

  const remove = (d: Debate) => {
    if (!confirm(`Hapus debat "${d.config.topic}"?`)) return;
    deleteDebate(d.id);
    setItems(listDebates());
  };

  return (
    <>
      <section className="hero">
        <div>
          <div className="eyebrow">Riwayat</div>
          <h1 className="display" style={{ fontSize: "clamp(30px, 4vw, 44px)" }}>
            Debat yang tersimpan
          </h1>
          <p className="lede">
            Semua debat manual maupun otomatis tersimpan di sini. Ekspor sebagai Markdown atau JSON untuk dibagikan atau
            dicadangkan.
          </p>
        </div>
        <div className="row">
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onImport(f);
              e.target.value = "";
            }}
          />
          <button id="btn-import" type="button" className="btn" onClick={() => fileRef.current?.click()}>
            <IconUpload size={14} /> Impor JSON
          </button>
          <button
            id="btn-export-all"
            type="button"
            className="btn btn--ghost"
            disabled={!items.length}
            onClick={() => download("arena-debat-ai-backup.json", JSON.stringify(items, null, 2), "application/json")}
          >
            <IconDownload size={14} /> Ekspor semua
          </button>
        </div>
      </section>

      {!items.length ? (
        <div className="card empty">
          <div className="empty__art" aria-hidden>
            <span />
            <span />
          </div>
          <h2 className="h2">Belum ada debat</h2>
          <p className="muted" style={{ margin: 0 }}>
            Pilih sistem debat manual atau otomatis untuk memulai debat pertamamu.
          </p>
          <Link href="/" className="btn btn--primary" id="btn-first-debate">
            Buat debat baru
          </Link>
        </div>
      ) : (
        <div className="history-grid">
          {items.map((d, i) => {
            const [a, b] = d.config.debaters;
            const sa = sideStats(d, 0).total;
            const sb = sideStats(d, 1).total;
            const progress = scoringProgress(d);
            const revisions = d.turns.reduce((count, t) => count + (t.revisions?.length ?? 0), 0);
            const isManual = d.config.mode === "manual";
            return (
              <article key={d.id} className="card history-card" style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}>
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <span className="faint" style={{ fontSize: 12.5 }}>
                    {new Date(d.createdAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}
                  </span>
                  <div className="row" style={{ gap: 6 }}>
                    <span className="tag">{isManual ? "Manual" : "API"}</span>
                    {progress.complete ? (
                      <span className="tag tag--ok">Selesai</span>
                    ) : (
                      <span className="tag tag--gold">
                        Skor sementara · {progress.received}/{progress.expected} penilaian
                      </span>
                    )}
                  </div>
                </div>
                <Link href={`/debate?id=${d.id}`}>
                  <h2 className="history-card__topic">{d.config.topic}</h2>
                </Link>
                <div className="history-card__score">
                  <div>
                    <div className="side-label side-label--a">{a.name}</div>
                    <div className="mono" style={{ color: "var(--a-ink)" }}>
                      {fmt(sa)}
                    </div>
                  </div>
                  <span className="sb-vs">vs</span>
                  <div style={{ textAlign: "right" }}>
                    <div className="side-label side-label--b">{b.name}</div>
                    <div className="mono" style={{ color: "var(--b-ink)" }}>
                      {fmt(sb)}
                    </div>
                  </div>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <Link href={`/debate?id=${d.id}`} className="btn btn--sm" id={`open-${d.id}`}>
                    <IconEye size={14} /> Buka
                  </Link>
                  <button
                    type="button"
                    className="btn btn--sm btn--ghost"
                    onClick={() => exportMarkdown(d)}
                    id={`md-${d.id}`}
                  >
                    <IconDownload size={14} /> MD
                  </button>
                  {revisions > 0 && <span className="tag">{revisions} revisi</span>}
                  <span style={{ flex: 1 }} />
                  <button
                    type="button"
                    className="btn btn--ghost btn--icon btn--danger"
                    aria-label="Hapus debat"
                    onClick={() => remove(d)}
                    id={`del-${d.id}`}
                  >
                    <IconTrash size={15} />
                  </button>
                </div>
                <ScriptDownloads debate={d} />
              </article>
            );
          })}
        </div>
      )}
      {toast && <div className="toast">{toast}</div>}
    </>
  );
}
