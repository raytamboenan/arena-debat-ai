"use client";

import { useEffect, useRef, useState } from "react";
import { copyToClipboard } from "@/components/ManualWorkbench";
import {
  IconCheck,
  IconChevron,
  IconCopy,
  IconPlus,
  IconRefresh,
  IconSpark,
} from "@/components/icons";
import {
  buildTrendingGeneratorPrompt,
  fetchIndonesianHeadlines,
  type GeneratedDebateTopic,
  generateTrendingTopicsWithAI,
  headlineToInstantTopic,
  type NewsHeadline,
  parseGeneratedTopics,
  TRENDING_CATEGORIES,
  type TrendingCategoryId,
} from "@/lib/trendingIndonesia";
import type { CustomEndpoint, Lang } from "@/lib/types";

interface Props {
  lang: Lang;
  endpoints: CustomEndpoint[];
  onApplyFull: (item: GeneratedDebateTopic) => void;
  onApplyTopicOnly: (topic: string) => void;
  onOpenAIManager?: () => void;
}

export default function TrendingTopicGenerator({
  lang,
  endpoints,
  onApplyFull,
  onApplyTopicOnly,
  onOpenAIManager,
}: Props) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<TrendingCategoryId>("all");
  const [query, setQuery] = useState("");
  const [preferredEndpointId, setPreferredEndpointId] = useState("");
  const [loadingStep, setLoadingStep] = useState("");
  const [error, setError] = useState("");
  const [headlines, setHeadlines] = useState<NewsHeadline[]>([]);
  const [topics, setTopics] = useState<GeneratedDebateTopic[]>([]);
  const [appliedTopic, setAppliedTopic] = useState("");
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [manualReply, setManualReply] = useState("");
  const [showManualBox, setShowManualBox] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const activeEndpointId = endpoints.some((e) => e.id === preferredEndpointId)
    ? preferredEndpointId
    : (endpoints[0]?.id ?? "");

  const activeCategory =
    TRENDING_CATEGORIES.find((c) => c.id === category) ?? TRENDING_CATEGORIES[0];

  const cancelRunning = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoadingStep("");
  };

  const handleGenerateWithAI = async () => {
    if (loadingStep) return;
    if (!activeEndpointId) {
      setError("Tambahkan minimal 1 AI Kustom terlebih dahulu, atau gunakan tombol Ambil Berita / Copy-Paste di bawah.");
      return;
    }

    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    setError("");
    setLoadingStep("1/2 Mengambil berita & isu populer terkini di Indonesia…");

    try {
      const fetched = await fetchIndonesianHeadlines(category, query, ac.signal);
      if (ac.signal.aborted) return;
      setHeadlines(fetched);

      setLoadingStep("2/2 AI sedang merumuskan 4 topik debat & posisi Pro/Kontra…");
      const generated = await generateTrendingTopicsWithAI({
        endpointId: activeEndpointId,
        endpoints,
        headlines: fetched,
        categoryLabel: activeCategory.label,
        customQuery: query,
        lang,
        signal: ac.signal,
      });
      if (ac.signal.aborted) return;

      setTopics(generated);
    } catch (err) {
      if (ac.signal.aborted) return;
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg || "Gagal membuat topik debat dari isu populer.");
    } finally {
      if (abortRef.current === ac) {
        abortRef.current = null;
        setLoadingStep("");
      }
    }
  };

  const handleFetchHeadlinesOnly = async () => {
    if (loadingStep) return;
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    setError("");
    setLoadingStep("Mengambil berita populer terkini di Indonesia…");

    try {
      const fetched = await fetchIndonesianHeadlines(category, query, ac.signal);
      if (ac.signal.aborted) return;
      setHeadlines(fetched);
      if (!fetched.length) {
        setError("Tidak dapat memuat RSS berita saat ini. Kamu tetap bisa memakai AI Generator atau Salin Prompt.");
      }
    } catch (err) {
      if (ac.signal.aborted) return;
      setError(err instanceof Error ? err.message : "Gagal memuat berita terkini.");
    } finally {
      if (abortRef.current === ac) {
        abortRef.current = null;
        setLoadingStep("");
      }
    }
  };

  const handleCopyGeneratorPrompt = async () => {
    const { fullCopyPrompt } = buildTrendingGeneratorPrompt(
      headlines,
      activeCategory.label,
      query,
      lang,
    );
    const ok = await copyToClipboard(fullCopyPrompt);
    if (ok) {
      setCopiedPrompt(true);
      setShowManualBox(true);
      setTimeout(() => setCopiedPrompt(false), 2400);
    }
  };

  const handleParseManualReply = () => {
    setError("");
    try {
      const parsed = parseGeneratedTopics(manualReply);
      setTopics(parsed);
      setManualReply("");
      setShowManualBox(false);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Format JSON belum sesuai. Pastikan menempel seluruh balasan JSON dari AI.",
      );
    }
  };

  const applyFull = (item: GeneratedDebateTopic) => {
    onApplyFull(item);
    setAppliedTopic(item.topic);
  };

  const applyTopic = (topic: string) => {
    onApplyTopicOnly(topic);
    setAppliedTopic(topic);
  };

  return (
    <div>
      <div className="trending-bar">
        <div className="trending-bar__info">
          <div className="trending-bar__title">
            <span style={{ color: "var(--gold)", display: "inline-flex" }}>
              <IconSpark size={16} />
            </span>
            <span>Trending Topic Generator</span>
            <span className="tag tag--gold">Isu Populer Indonesia</span>
          </div>
          <span className="hint">
            Cari isu hangat di Indonesia (politik, ekonomi, hukum, teknologi, sosial) lalu ubah jadi topik & posisi debat siap pakai.
          </span>
        </div>
        <button
          id="btn-trending-toggle"
          type="button"
          className="btn btn--sm"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          <IconSpark size={14} />
          {open ? "Tutup Generator" : "Buka Trending Topic Generator"}
          <IconChevron
            size={14}
            style={{
              transform: open ? "rotate(180deg)" : "none",
              transition: "transform 0.2s",
            }}
          />
        </button>
      </div>

      {open && (
        <div className="trending-panel" role="region" aria-label="Trending Topic Generator Indonesia">
          {/* Category selection */}
          <div className="field">
            <span className="label">1. Pilih kategori isu Indonesia</span>
            <div className="row" style={{ gap: 6 }}>
              {TRENDING_CATEGORIES.map((cat) => {
                const active = category === cat.id;
                return (
                  <button
                    key={cat.id}
                    id={`trending-cat-${cat.id}`}
                    type="button"
                    aria-pressed={active}
                    className={active ? "chip chip--active" : "chip"}
                    onClick={() => setCategory(cat.id)}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Focus query + AI selector */}
          <div className={endpoints.length > 0 ? "trending-controls" : "field"}>
            <div className="field">
              <label htmlFor="trending-query">2. Fokus kata kunci (opsional)</label>
              <input
                id="trending-query"
                className="input"
                value={query}
                placeholder="Misal: pajak, pilkada, subsidi BBM, APBN, pendidikan, AI, korupsi…"
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (endpoints.length > 0) {
                      void handleGenerateWithAI();
                    } else {
                      void handleFetchHeadlinesOnly();
                    }
                  }
                }}
              />
            </div>

            {endpoints.length > 0 && (
              <div className="field">
                <label htmlFor="trending-ai-select">AI perumus topik</label>
                <select
                  id="trending-ai-select"
                  className="select"
                  value={activeEndpointId}
                  onChange={(e) => setPreferredEndpointId(e.target.value)}
                >
                  {endpoints.map((ep) => (
                    <option key={ep.id} value={ep.id}>
                      {ep.name} ({ep.model})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Action buttons */}
          <div className="row" style={{ justifyContent: "space-between" }}>
            <div className="row" style={{ gap: 8 }}>
              {endpoints.length > 0 ? (
                <>
                  <button
                    id="btn-generate-trending"
                    type="button"
                    className="btn"
                    style={{
                      background: "linear-gradient(180deg, hsl(42 95% 70%), hsl(38 88% 56%))",
                      color: "hsl(30 30% 8%)",
                      borderColor: "transparent",
                      fontWeight: 600,
                    }}
                    disabled={Boolean(loadingStep)}
                    onClick={() => void handleGenerateWithAI()}
                  >
                    <IconSpark size={15} />
                    {topics.length > 0 ? "Cari & Rumuskan Ulang Topik" : "Cari Isu Populer & Buat Topik Debat"}
                  </button>
                  <button
                    id="btn-fetch-headlines"
                    type="button"
                    className="btn btn--sm btn--ghost"
                    disabled={Boolean(loadingStep)}
                    onClick={() => void handleFetchHeadlinesOnly()}
                  >
                    <IconRefresh size={13} /> Ambil Berita Saja
                  </button>
                </>
              ) : (
                <>
                  <button
                    id="btn-fetch-headlines"
                    type="button"
                    className="btn"
                    style={{
                      background: "linear-gradient(180deg, hsl(42 95% 70%), hsl(38 88% 56%))",
                      color: "hsl(30 30% 8%)",
                      borderColor: "transparent",
                      fontWeight: 600,
                    }}
                    disabled={Boolean(loadingStep)}
                    onClick={() => void handleFetchHeadlinesOnly()}
                  >
                    <IconSpark size={15} /> Ambil Berita Populer Indonesia
                  </button>
                  <button
                    id="btn-copy-trending-prompt"
                    type="button"
                    className="btn btn--sm"
                    disabled={Boolean(loadingStep)}
                    onClick={() => void handleCopyGeneratorPrompt()}
                  >
                    {copiedPrompt ? <IconCheck size={14} /> : <IconCopy size={14} />}
                    {copiedPrompt ? "Prompt Tersalin!" : "Salin Prompt AI Generator"}
                  </button>
                  {onOpenAIManager && (
                    <button
                      id="btn-trending-add-ai"
                      type="button"
                      className="btn btn--sm btn--ghost"
                      onClick={onOpenAIManager}
                    >
                      <IconPlus size={13} /> Sambungkan API AI
                    </button>
                  )}
                </>
              )}
            </div>

            {endpoints.length > 0 && (
              <button
                id="btn-toggle-manual-trending"
                type="button"
                className="btn btn--sm btn--ghost"
                onClick={() => setShowManualBox((v) => !v)}
              >
                <IconCopy size={13} /> {showManualBox ? "Tutup Mode Copy-Paste" : "Mode Copy-Paste"}
              </button>
            )}
          </div>

          {/* Loading state */}
          {loadingStep && (
            <div className="next-up" style={{ justifyContent: "space-between", padding: "8px 12px", borderRadius: 10, background: "hsl(30 8% 6.5%)", border: "1px solid var(--line)" }}>
              <div className="row" style={{ gap: 10 }}>
                <span className="spinner" aria-hidden />
                <span>{loadingStep}</span>
              </div>
              <button type="button" className="btn btn--sm btn--ghost" onClick={cancelRunning}>
                Batal
              </button>
            </div>
          )}

          {/* Error state */}
          {error && <div className="turn__error" style={{ marginTop: 0 }}>{error}</div>}

          {/* Manual Copy-Paste Generator Box */}
          {showManualBox && (
            <div className="manual-judge-box" style={{ marginTop: 0 }}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span className="label">Rumuskan 4 Topik via Copy-Paste AI (Tanpa API)</span>
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() => void handleCopyGeneratorPrompt()}
                >
                  {copiedPrompt ? <IconCheck size={14} /> : <IconCopy size={14} />}
                  {copiedPrompt
                    ? "Prompt + Berita Tersalin!"
                    : `Salin Prompt (${headlines.length ? `${headlines.length} berita terkini` : "isu Indonesia"})`}
                </button>
              </div>
              <span className="hint">
                1. Klik <b>Ambil Berita</b> (opsional) lalu <b>Salin Prompt</b> di atas dan tempel ke ChatGPT / Claude / Gemini. 2. Tempel balasan JSON dari AI ke kolom di bawah:
              </span>
              <textarea
                id="trending-manual-json"
                className="textarea"
                rows={3}
                value={manualReply}
                placeholder='Tempel balasan JSON dari AI di sini ({"topics": [...]})…'
                onChange={(e) => setManualReply(e.target.value)}
              />
              <div className="row">
                <button
                  id="btn-parse-trending-json"
                  type="button"
                  className="btn btn--sm"
                  disabled={!manualReply.trim()}
                  onClick={handleParseManualReply}
                >
                  Tampilkan Pilihan Topik Debat
                </button>
              </div>
            </div>
          )}

          {/* Generated AI Debate Topics Grid */}
          {topics.length > 0 && (
            <div className="field">
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span className="label">
                  Rekomendasi Topik Debat dari Isu Terkini ({topics.length} pilihan)
                </span>
                <span className="hint">Klik &ldquo;Pakai Topik &amp; Posisi&rdquo; untuk mengisi topik sekaligus Pihak A &amp; B</span>
              </div>
              <div className="trending-grid">
                {topics.map((item, idx) => {
                  const isApplied = appliedTopic === item.topic;
                  return (
                    <article
                      key={`${idx}-${item.topic.slice(0, 24)}`}
                      className={isApplied ? "trending-card trending-card--applied" : "trending-card"}
                    >
                      <div>
                        <div className="row" style={{ justifyContent: "space-between", gap: 6 }}>
                          <span className="tag tag--gold">{item.category}</span>
                          {isApplied && (
                            <span className="tag tag--ok">
                              <IconCheck size={12} /> Dipakai
                            </span>
                          )}
                        </div>
                        <h4 className="trending-card__topic">{item.topic}</h4>
                        {item.context && (
                          <p className="hint" style={{ margin: "0 0 8px", lineHeight: 1.45 }}>
                            {item.context}
                          </p>
                        )}
                        <div className="trending-sides">
                          <div>
                            <b style={{ color: "var(--a-ink)" }}>A · {item.sideA.name}:</b>{" "}
                            <span>{item.sideA.stance}</span>
                          </div>
                          <div>
                            <b style={{ color: "var(--b-ink)" }}>B · {item.sideB.name}:</b>{" "}
                            <span>{item.sideB.stance}</span>
                          </div>
                        </div>
                      </div>

                      <div className="row" style={{ gap: 8 }}>
                        <button
                          id={`btn-apply-trending-full-${idx}`}
                          type="button"
                          className="btn btn--sm"
                          style={{ flex: 1 }}
                          onClick={() => applyFull(item)}
                        >
                          <IconCheck size={13} /> Pakai Topik &amp; Posisi A/B
                        </button>
                        <button
                          id={`btn-apply-trending-topic-${idx}`}
                          type="button"
                          className="btn btn--sm btn--ghost"
                          onClick={() => applyTopic(item.topic)}
                        >
                          Topik Saja
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}

          {/* Fetched Live Indonesian News Headlines */}
          {headlines.length > 0 && (
            <details open={topics.length === 0}>
              <summary
                style={{
                  cursor: "pointer",
                  fontSize: 12.5,
                  color: "var(--muted)",
                  fontWeight: 500,
                  userSelect: "none",
                }}
              >
                Sumber berita terkini Indonesia ({headlines.length} berita ditemukan) — klik untuk lihat atau jadikan topik langsung
              </summary>
              <div className="headline-list" style={{ marginTop: 8 }}>
                {headlines.map((h, idx) => (
                  <div key={`${idx}-${h.title.slice(0, 20)}`} className="headline-item">
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ color: "var(--text)", lineHeight: 1.4 }}>{h.title}</div>
                      <div className="hint" style={{ fontSize: 11.5 }}>
                        {h.source}
                        {h.pubDate ? ` · ${h.pubDate}` : ""}
                      </div>
                    </div>
                    <button
                      id={`btn-headline-instant-${idx}`}
                      type="button"
                      className="btn btn--sm btn--ghost"
                      onClick={() =>
                        applyFull(headlineToInstantTopic(h, activeCategory.label, lang))
                      }
                    >
                      Jadikan Topik
                    </button>
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
