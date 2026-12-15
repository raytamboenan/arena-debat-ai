"use client";

import Preparation from "@/components/Preparation";
import { QA_TIMES, QA_ROUNDS, validQA, question } from "@/lib/qa";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import CustomAIManager from "@/components/CustomAIManager";
import ModelPicker from "@/components/ModelPicker";
import TopicProfilePanel from "@/components/TopicProfilePanel";
import TrendingTopicGenerator from "@/components/TrendingTopicGenerator";
import {
  IconArrowLeft,
  IconBolt,
  IconChevron,
  IconCopy,
  IconPlay,
  IconPlus,
  IconSpark,
  IconTrash,
} from "@/components/icons";
import {
  applyDemoMode,
  applyPreset,
  buildSchedule,
  createDebate,
  defaultConfig,
  defaultCriteria,
  DEFAULT_REBUTTAL_SECONDS,
  isDefaultCriteria,
  PRESETS,
  REBUTTAL_DURATIONS,
  SPEAKING_SECONDS_PER_TURN,
  SPEAKING_WORDS_TARGET,
  turnSeconds,
  uid,
  wordRange,
} from "@/lib/debate";
import { DEMO_ENDPOINT_ID } from "@/lib/providers";
import { turnFocus } from "@/lib/prompts";
import { phaseWeights } from "@/lib/scoring";
import { getDraft, saveDebate, setDraft } from "@/lib/storage";
import { useEndpoints } from "@/lib/useKeyStatus";
import { useTopicProfiles } from "@/lib/useTopicProfiles";
import type { CustomEndpoint, DebateConfig, DebateMode, Debater, Lang } from "@/lib/types";

const MAX_JUDGES = 8;

export default function SetupPage() {
  const router = useRouter();
  const ai = useEndpoints();
  const [selectedMode, setSelectedMode] = useState<DebateMode | null>(null);
  const [cfg, setCfg] = useState<DebateConfig>(() => defaultConfig("manual", "id"));
  const [showAIManager, setShowAIManager] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const profiles = useTopicProfiles(cfg, ai.endpoints, setCfg);
  const resetProfiles = profiles.reset;

  // Listen to "Debat Baru" header click to return to the 2-choice screen
  useEffect(() => {
    const onReset = () => {
      resetProfiles();
      setSelectedMode(null);
      setError("");
    };
    window.addEventListener("arena:reset-mode", onReset);
    return () => window.removeEventListener("arena:reset-mode", onReset);
  }, [resetProfiles]);

  // Persist draft per mode whenever cfg changes while inside a mode
  useEffect(() => {
    if (selectedMode) {
      setDraft(selectedMode, cfg);
    }
  }, [cfg, selectedMode]);

  const chooseMode = (mode: DebateMode) => {
    setError("");
    const saved = getDraft(mode);
    if (saved) {
      const upgraded: DebateConfig = {
        ...saved,
        mode,
        speakingSeconds: mode === "qa" ? saved.speakingSeconds ?? 60 : SPEAKING_SECONDS_PER_TURN,
        rebuttalSeconds: saved.rebuttalSeconds ?? DEFAULT_REBUTTAL_SECONDS,
        wordLimit: SPEAKING_WORDS_TARGET,
      };
      // Ensure API draft binds to available custom endpoints if previously empty
      if (mode === "api" && ai.endpoints.length > 0) {
        const fallbackA = ai.endpoints[0].id;
        const fallbackB = (ai.endpoints[1] ?? ai.endpoints[0]).id;
        setCfg({
          ...upgraded,
          debaters: [
            { ...upgraded.debaters[0], endpointId: upgraded.debaters[0].endpointId || fallbackA },
            { ...upgraded.debaters[1], endpointId: upgraded.debaters[1].endpointId || fallbackB },
          ],
          judges: upgraded.judges.map((j, idx) => ({
            ...j,
            endpointId: j.endpointId || ai.endpoints[idx % ai.endpoints.length].id,
          })),
        });
      } else {
        setCfg(upgraded);
      }
    } else {
      setCfg(defaultConfig(mode, "id", ai.endpoints));
    }
    setShowAIManager(mode === "api" && ai.endpoints.length === 0);
    setSelectedMode(mode);
  };

  // Auto-fill unassigned API slots when user creates a new custom AI
  const handleUpsertEndpoint = (ep: CustomEndpoint) => {
    resetProfiles();
    ai.upsert(ep);
    setCfg((c) => {
      if (c.mode !== "api") return c;
      return {
        ...c,
        debaters: [
          { ...c.debaters[0], endpointId: c.debaters[0].endpointId || ep.id },
          { ...c.debaters[1], endpointId: c.debaters[1].endpointId || ep.id },
        ],
        judges: c.judges.map((j) => ({ ...j, endpointId: j.endpointId || ep.id })),
      };
    });
  };

  const handleRemoveEndpoint = (id: string) => {
    resetProfiles();
    ai.remove(id);
    setCfg((c) => {
      if (c.mode !== "api") return c;
      return {
        ...c,
        debaters: c.debaters.map((d) => (d.endpointId === id ? { ...d, endpointId: "" } : d)) as [Debater, Debater],
        judges: c.judges.map((j) => (j.endpointId === id ? { ...j, endpointId: "" } : j)),
      };
    });
  };

  /* ------------------------------------------------------------------ */
  /* Screen 1: Two-System Chooser                                        */
  /* ------------------------------------------------------------------ */

  if (!selectedMode) {
    return (
      <>
        <section className="mode-hero">
          <div className="eyebrow">Pilih Sistem Debat</div>
          <h1 className="display">
            Dua AI berdebat. <em>Panel juri</em> menilai.
          </h1>
          <p className="lede">
            Pilih cara menjalankan debat sebelum mengatur topik, persona debater, dan 5 indikator penilaian juri.
          </p>
        </section>

        <section className="mode-grid" aria-label="Pilihan sistem debat">
          {/* Choice 1: Manual Copy-Paste */}
          <button
            id="choose-manual"
            type="button"
            className="mode-card mode-card--manual"
            onClick={() => chooseMode("manual")}
          >
            <div>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span className="mode-card__num">01</span>
                <span className="tag tag--gold">
                  <IconCopy size={12} /> Tanpa API Key
                </span>
              </div>
              <h2 className="mode-card__title">Debat Manual (Copy-Paste Prompt)</h2>
              <p className="mode-card__desc">
                Selesaikan semua giliran bersama AI pilihanmu. Setelah penutup, setiap juri mendapat satu prompt berisi transkrip lengkap.
              </p>
              <ol className="mode-steps">
                <li>
                  <b>01</b>
                  <span>Salin prompt giliran otomatis beserta transkrip debat sejauh ini.</span>
                </li>
                <li>
                  <b>02</b>
                  <span>Tempel argumen balasan AI ke arena giliran demi giliran.</span>
                </li>
                <li>
                  <b>03</b>
                  <span>Tempel satu jawaban per juri. Arena menempatkan skor dan komentar di tiap giliran.</span>
                </li>
              </ol>
            </div>
            <div className="mode-card__cta">
              <span>Mulai dengan Debat Manual</span>
              <span aria-hidden>→</span>
            </div>
          </button>

          {/* Choice 2: Automated Custom API */}
          <button
            id="choose-api"
            type="button"
            className="mode-card mode-card--api"
            onClick={() => chooseMode("api")}
          >
            <div>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span className="mode-card__num">02</span>
                <span className="tag tag--ok">
                  <IconBolt size={12} /> Custom API · Otomatis
                </span>
              </div>
              <h2 className="mode-card__title">Debat Otomatis dengan API</h2>
              <p className="mode-card__desc">
                Bebas tambahkan koneksi API sesuai AI yang kamu punya (tanpa dikunci ke merek tertentu). Seluruh giliran
                debat dan penilaian 5 indikator oleh panel juri berjalan otomatis secara <i>live</i>.
              </p>
              <ol className="mode-steps">
                <li>
                  <b>01</b>
                  <span>Daftarkan AI kustom milikmu (nama, URL endpoint, model ID, & API key).</span>
                </li>
                <li>
                  <b>02</b>
                  <span>Pasang AI pilihanmu pada Debater A, Debater B, dan masing-masing juri.</span>
                </li>
                <li>
                  <b>03</b>
                  <span>Argumen mengalir otomatis & panel juri menilai 5 indikator secara paralel.</span>
                </li>
              </ol>
            </div>
            <div className="mode-card__cta">
              <span>
                Mulai dengan Debat Otomatis{" "}
                {ai.endpoints.length > 0 ? `(${ai.endpoints.length} AI tersimpan)` : ""}
              </span>
              <span aria-hidden>→</span>
            </div>
          </button>
          <button id="choose-qa" type="button" className="mode-card mode-card--qa" onClick={() => chooseMode("qa")}>
            <div>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span className="mode-card__num">03</span>
                <span className="tag tag--gold">Tanpa API Key</span>
              </div>
              <h2 className="mode-card__title">Debat Tanya Jawab</h2>
              <p className="mode-card__desc">Moderator memandu 3–10 babak. Kedua peserta menjawab pertanyaan yang sama, lalu masing-masing menyanggah satu kali.</p>
              <ol className="mode-steps">
                <li><b>01</b><span>Atur pertanyaan, waktu menjawab dan waktu menyanggah.</span></li>
                <li><b>02</b><span>Salin prompt tiap giliran dan tempel jawaban AI. Peserta pertama bergantian tiap babak.</span></li>
                <li><b>03</b><span>Gunakan satu prompt per juri di akhir. Nilai masuk ke babak masing-masing.</span></li>
              </ol>
            </div>
            <div className="mode-card__cta"><span>Mulai Debat Tanya Jawab</span><span aria-hidden>→</span></div>
          </button>
        </section>
      </>
    );
  }

  /* ------------------------------------------------------------------ */
  /* Screen 2: Debate Setup (Manual or Custom API)                       */
  /* ------------------------------------------------------------------ */

  const isQA = selectedMode === "qa";
  const isManual = selectedMode !== "api";

  const set = (patch: Partial<DebateConfig>) => setCfg((c) => ({ ...c, ...patch }));
  const setDebater = (i: 0 | 1, patch: Partial<Debater>) =>
    setCfg((c) => {
      const d = [...c.debaters] as [Debater, Debater];
      d[i] = { ...d[i], ...patch };
      return { ...c, debaters: d };
    });

  const switchLanguage = (lang: Lang) => {
    if (lang === cfg.language) return;
    resetProfiles();
    const old = cfg.language;
    let next: DebateConfig = { ...cfg, language: lang };
    if (isDefaultCriteria(cfg.criteria, old)) next.criteria = defaultCriteria(lang);
    const preset = PRESETS.find(
      (p) => p.topic[old] === cfg.topic && p.a.stance[old] === cfg.debaters[0].stance && p.b.stance[old] === cfg.debaters[1].stance,
    );
    if (preset) next = applyPreset(next, preset);
    setCfg(next);
  };

  const validEndpointId = (id?: string) =>
    id === DEMO_ENDPOINT_ID || Boolean(id && ai.endpoints.some((e) => e.id === id));

  const missingAssignments: string[] = [];
  if (!isManual) {
    if (!validEndpointId(cfg.debaters[0].endpointId)) missingAssignments.push(`Debater A (${cfg.debaters[0].name || "A"})`);
    if (!validEndpointId(cfg.debaters[1].endpointId)) missingAssignments.push(`Debater B (${cfg.debaters[1].name || "B"})`);
    cfg.judges.forEach((j, idx) => {
      if (!validEndpointId(j.endpointId)) missingAssignments.push(j.name || `Juri ${idx + 1}`);
    });
  }

  const changeTopic = (topic: string) => {
    resetProfiles();
    set({ topic });
  };

  const openAIManager = () => {
    if (isManual) router.push("/settings");
    else setShowAIManager(true);
  };

  const resetAll = () => {
    resetProfiles();
    setCfg(defaultConfig(selectedMode, cfg.language, ai.endpoints));
  };

  const start = () => {
    if (starting || profiles.busy) return;
    setError("");
    const problems: string[] = [];
    if (isQA && !validQA(cfg)) problems.push("durasi dan pertanyaan berbeda untuk setiap babak");
    if (!cfg.topic.trim()) problems.push("topik");
    cfg.debaters.forEach((d, i) => {
      if (!d.name.trim()) problems.push(`nama debater ${i ? "B" : "A"}`);
      if (!d.stance.trim()) problems.push(`posisi debater ${i ? "B" : "A"}`);
    });
    if (!cfg.judges.length) problems.push("minimal 1 juri");
    if (cfg.judges.some((j) => !j.name.trim())) problems.push("nama juri");
    if (!cfg.criteria.length) problems.push("minimal 1 indikator");
    if (!isManual && missingAssignments.length > 0) {
      setError(`Pilih AI kustom terlebih dahulu untuk: ${missingAssignments.join(", ")}.`);
      return;
    }
    if (problems.length) {
      setError(`Lengkapi dulu: ${problems.join(", ")}.`);
      return;
    }
    setStarting(true);
    const debate = createDebate({ ...cfg, mode: selectedMode }, ai.endpoints);
    saveDebate(debate);
    router.push(isManual ? `/debate?id=${debate.id}` : `/debate?id=${debate.id}&autostart=1`);
  };

  const opening = phaseWeights(cfg.criteria, isQA ? "answer" : "opening");
  const rebuttal = phaseWeights(cfg.criteria, "rebuttal");
  const closing = phaseWeights(cfg.criteria, "closing");
  const schedule = buildSchedule(cfg);
  const totalTurns = schedule.length;
  const totalMinutes = schedule.reduce((s, step) => s + turnSeconds(cfg, step.phase), 0) / 60;
  const replyTime = turnSeconds(cfg, "rebuttal");
  const sourceText = cfg.sources?.text ?? "";
  const setSources = (text: string) => set({ sources: text ? { topic: cfg.topic.trim(), text } : undefined });
  const hasDemo = !isManual && [...cfg.debaters, ...cfg.judges].some((p) => p.endpointId === DEMO_ENDPOINT_ID);
  const totalCalls = totalTurns * (1 + cfg.judges.length);

  return (
    <>
      <div style={{ marginBottom: 14 }}>
        <button
          id="btn-back-modes"
          type="button"
          className="btn btn--sm btn--ghost"
          onClick={() => {
            resetProfiles();
            setSelectedMode(null);
            setError("");
          }}
        >
          <IconArrowLeft size={14} /> Ganti Sistem Debat
        </button>
      </div>

      <section className="hero">
        <div>
          <div className="row" style={{ gap: 8 }}>
            <span className={isManual ? "tag tag--gold" : "tag tag--ok"}>
              {isQA ? "Sistem 3 · Tanya Jawab" : isManual ? "Sistem 1 · Debat Manual (Copy-Paste Prompt)" : "Sistem 2 · Debat Otomatis dengan API"}
            </span>
            <span className="tag">{cfg.criteria.length} Indikator Juri</span>
          </div>
          <h1 className="display" style={{ fontSize: "clamp(28px, 3.8vw, 44px)" }}>
            {isQA ? <>Atur debat <em>tanya jawab</em>.</> : isManual ? (
              <>
                Atur debat <em>copy-paste</em>.
              </>
            ) : (
              <>
                Atur debat <em>otomatis</em>.
              </>
            )}
          </h1>
          <p className="lede">
            {isManual
              ? "Tentukan topik, posisi kedua peserta dan daftar juri. Setelah debat selesai, salin satu prompt untuk setiap juri."
              : "Pasangkan AI kustom milikmu ke masing-masing debater dan juri, lalu biarkan seluruh babak & penilaian berjalan otomatis."}
          </p>
        </div>
        <div className="row">
          {!isManual && (
            <>
              <button
                id="btn-toggle-ai-manager"
                type="button"
                className="btn"
                onClick={() => setShowAIManager((s) => !s)}
              >
                <IconPlus size={14} /> Kelola AI Kustom ({ai.endpoints.length})
              </button>
              <button
                id="btn-demo"
                type="button"
                className="btn"
                onClick={() => { resetProfiles(); setCfg((c) => applyDemoMode(c)); }}
                title="Gunakan simulasi tanpa memanggil API"
              >
                <IconSpark size={14} /> Simulasi Demo
              </button>
            </>
          )}
          <button id="btn-reset" type="button" className="btn btn--ghost" onClick={resetAll}>
            Reset
          </button>
        </div>
      </section>

      {!isManual && showAIManager && (
        <section className="card card__body" style={{ marginBottom: 22 }}>
          <CustomAIManager
            endpoints={ai.endpoints}
            onUpsert={handleUpsertEndpoint}
            onRemove={handleRemoveEndpoint}
          />
        </section>
      )}

      <div className="setup">
        <div className="setup__main">
          {/* Topic */}
          <section className="card">
            <div className="card__head">
              <h2 className="h3">Topik debat</h2>
              <div className="segmented" role="group" aria-label="Bahasa debat">
                <button
                  id="lang-id"
                  type="button"
                  aria-pressed={cfg.language === "id"}
                  onClick={() => switchLanguage("id")}
                >
                  Bahasa Indonesia
                </button>
                <button
                  id="lang-en"
                  type="button"
                  aria-pressed={cfg.language === "en"}
                  onClick={() => switchLanguage("en")}
                >
                  English
                </button>
              </div>
            </div>
            <div className="card__body">
              <textarea
                id="topic"
                aria-label="Topik debat"
                className="textarea textarea--topic"
                rows={2}
                value={cfg.topic}
                placeholder={cfg.language === "id" ? "Contoh: Apakah Tuhan ada?" : "e.g. Does God exist?"}
                onChange={(e) => changeTopic(e.target.value)}
              />
              <TopicProfilePanel
                assistant={profiles}
                endpoints={ai.endpoints}
                hasTopic={Boolean(cfg.topic.trim())}
                onManage={openAIManager}
              />
              <div className="presets">
                {PRESETS.map((p) => (
                  <button
                    key={p.key}
                    id={`preset-${p.key}`}
                    type="button"
                    className="chip"
                    onClick={() => { resetProfiles(); setCfg(applyPreset(cfg, p)); }}
                  >
                    {p.topic[cfg.language]}
                  </button>
                ))}
              </div>

              <TrendingTopicGenerator
                lang={cfg.language}
                endpoints={ai.endpoints}
                onApplyFull={(item) => {
                  resetProfiles();
                  setCfg((c) => ({
                    ...c,
                    topic: item.topic,
                    debaters: [
                      {
                        ...c.debaters[0],
                        name: item.sideA.name,
                        stance: item.sideA.stance,
                        persona: item.sideA.persona,
                      },
                      {
                        ...c.debaters[1],
                        name: item.sideB.name,
                        stance: item.sideB.stance,
                        persona: item.sideB.persona,
                      },
                    ],
                  }));
                }}
                onApplyTopicOnly={changeTopic}
                onOpenAIManager={openAIManager}
              />

              <div className="field" style={{ marginTop: 16 }}>
                <Preparation key={JSON.stringify([cfg.topic, cfg.language, cfg.rounds, cfg.mode])} cfg={cfg} endpoints={ai.endpoints} set={set} />
                <label htmlFor="shared-sources">Rujukan bersama (opsional)</label>
                <textarea
                  id="shared-sources"
                  className="textarea"
                  rows={3}
                  value={sourceText}
                  onChange={(e) => setSources(e.target.value)}
                  aria-describedby="sources-hint"
                  placeholder="Tempel nama penulis atau lembaga, tahun, temuan studi atau kutipan teks beserta konteksnya…"
                />
                <span className="hint" id="sources-hint">
                  Bahan ini disertakan dalam prompt kedua peserta, prompt juri, dan ekspor debat. Aplikasi tidak membuka tautan atau memverifikasi sumber secara otomatis.
                </span>
                {sourceText.trim() && cfg.sources?.topic !== cfg.topic.trim() && (
                  <div className="warn-box" role="status">
                    Topik berubah. Rujukan lama tidak akan disertakan sampai kamu memperbaruinya atau memilih untuk menggunakannya lagi.
                    <button type="button" className="btn btn--sm" onClick={() => setSources(sourceText)}>
                      Gunakan untuk topik ini
                    </button>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Debaters */}
          <section className="versus" aria-label="Debater">
            {([0, 1] as const).map((i) => {
              const d = cfg.debaters[i];
              const side = i === 0 ? "a" : "b";
              const card = (
                <div key={i} className={`debater-card debater-card--${side}`}>
                  <div className="debater-card__head">
                    <div className={`avatar avatar--${side}`}>{(d.name || (i ? "B" : "A")).charAt(0).toUpperCase()}</div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className={`side-label side-label--${side}`}>Pihak {i ? "B" : "A"}</div>
                      <input
                        id={`debater-${side}-name`}
                        className="input input--name"
                        value={d.name}
                        placeholder="Nama debater"
                        onChange={(e) => setDebater(i, { name: e.target.value })}
                      />
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor={`debater-${side}-stance`}>Posisi / pendirian</label>
                    <textarea
                      id={`debater-${side}-stance`}
                      className="textarea"
                      rows={2}
                      value={d.stance}
                      onChange={(e) => setDebater(i, { stance: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`debater-${side}-persona`}>Persona & gaya bicara</label>
                    <textarea
                      id={`debater-${side}-persona`}
                      className="textarea"
                      rows={2}
                      value={d.persona}
                      placeholder="Opsional"
                      onChange={(e) => setDebater(i, { persona: e.target.value })}
                    />
                  </div>

                  {isManual ? (
                    <div className="field">
                      <label htmlFor={`debater-${side}-ailabel`}>Catatan AI yang dipakai (opsional)</label>
                      <input
                        id={`debater-${side}-ailabel`}
                        className="input"
                        placeholder="Misal: AI Chat 1 (hanya label pengingat)"
                        value={d.aiLabel ?? ""}
                        onChange={(e) => setDebater(i, { aiLabel: e.target.value })}
                      />
                    </div>
                  ) : (
                    <>
                      <div className="field">
                        <span className="label">Koneksi AI Kustom</span>
                        <ModelPicker
                          id={`debater-${side}-endpoint`}
                          value={d.endpointId}
                          endpoints={ai.endpoints}
                          onChange={(endpointId) => setDebater(i, { endpointId })}
                          onOpenManage={() => setShowAIManager(true)}
                        />
                      </div>
                      <div className="field">
                        <label htmlFor={`debater-${side}-temp`} style={{ display: "flex", justifyContent: "space-between" }}>
                          <span>Kreativitas (temperature)</span>
                          <span className="mono">{d.temperature.toFixed(1)}</span>
                        </label>
                        <input
                          id={`debater-${side}-temp`}
                          type="range"
                          className="range"
                          min={0}
                          max={1.5}
                          step={0.1}
                          value={d.temperature}
                          onChange={(e) => setDebater(i, { temperature: parseFloat(e.target.value) })}
                        />
                      </div>
                    </>
                  )}
                </div>
              );
              return i === 0 ? (
                card
              ) : (
                <div key="b-wrap" style={{ display: "contents" }}>
                  <div className="versus__vs" aria-hidden>
                    vs
                  </div>
                  {card}
                </div>
              );
            })}
          </section>

          {isQA && (
            <section className="card card__body" style={{ display: "grid", gap: 14 }}>
              <h2 className="h3">Pertanyaan moderator</h2>
              <p className="hint">Sesuaikan pertanyaan untuk kedua peserta. Mengganti topik atau bahasa akan mengembalikan pertanyaan bawaan.</p>
              {Array.from({ length: cfg.rounds }, (_, i) => (
                <label className="field" key={i}>
                  <span className="label">Babak {i + 1}</span>
                  <textarea aria-label={`Babak ${i + 1}`} className="textarea" rows={2} value={question(cfg, i + 1)} onChange={e => {
                    const questions = Array.from({ length: 10 }, (_, k) => k === i ? e.target.value : question(cfg, k + 1));
                    set({ qa: { topic: cfg.topic.trim(), language: cfg.language, questions } });
                  }} />
                </label>
              ))}
            </section>
          )}

          {/* Judges */}
          <section className="card">
            <div className="card__head">
              <div>
                <h2 className="h3">Panel juri ({cfg.judges.length})</h2>
                <p className="hint" style={{ margin: "4px 0 0" }}>
                  {isManual
                    ? "Pilih 1 sampai 8 juri. Setiap juri menilai seluruh giliran dalam satu jawaban."
                    : "Pilih koneksi AI kustom untuk masing-masing juri. Tiap juri menilai semua indikator secara independen."}
                </p>
              </div>
              <button
                id="btn-add-judge"
                type="button"
                className="btn btn--sm"
                disabled={cfg.judges.length >= MAX_JUDGES}
                onClick={() =>
                  set({
                    judges: [
                      ...cfg.judges,
                      {
                        id: uid("j_"),
                        name: `Juri ${cfg.judges.length + 1}`,
                        aiLabel: "",
                        endpointId: isManual ? undefined : ai.endpoints[0]?.id ?? "",
                      },
                    ],
                  })
                }
              >
                <IconPlus /> Tambah juri
              </button>
            </div>
            <div className="card__body">
              <div className="judge-list">
                {cfg.judges.map((j, idx) => (
                  <div key={j.id} className="judge-row">
                    <div className="judge-badge">{String(idx + 1).padStart(2, "0")}</div>
                    <div className="judge-row__fields">
                      {isManual ? (
                        <div className="grid-2">
                          <input
                            id={`judge-${idx}-name`}
                            className="input"
                            value={j.name}
                            aria-label="Nama juri"
                            placeholder="Nama juri (mis. Juri 1)"
                            onChange={(e) =>
                              set({ judges: cfg.judges.map((x) => (x.id === j.id ? { ...x, name: e.target.value } : x)) })
                            }
                          />
                          <input
                            id={`judge-${idx}-ailabel`}
                            className="input"
                            value={j.aiLabel ?? ""}
                            aria-label="Catatan AI juri"
                            placeholder="Catatan AI (opsional)"
                            onChange={(e) =>
                              set({ judges: cfg.judges.map((x) => (x.id === j.id ? { ...x, aiLabel: e.target.value } : x)) })
                            }
                          />
                        </div>
                      ) : (
                        <>
                          <input
                            id={`judge-${idx}-name`}
                            className="input"
                            value={j.name}
                            aria-label="Nama juri"
                            placeholder="Nama juri"
                            onChange={(e) =>
                              set({ judges: cfg.judges.map((x) => (x.id === j.id ? { ...x, name: e.target.value } : x)) })
                            }
                          />
                          <ModelPicker
                            id={`judge-${idx}-endpoint`}
                            value={j.endpointId}
                            endpoints={ai.endpoints}
                            onChange={(endpointId) =>
                              set({ judges: cfg.judges.map((x) => (x.id === j.id ? { ...x, endpointId } : x)) })
                            }
                            onOpenManage={() => setShowAIManager(true)}
                          />
                        </>
                      )}
                    </div>
                    <button
                      id={`judge-${idx}-remove`}
                      type="button"
                      className="btn btn--ghost btn--icon btn--danger"
                      aria-label={`Hapus ${j.name}`}
                      onClick={() => set({ judges: cfg.judges.filter((x) => x.id !== j.id) })}
                    >
                      <IconTrash />
                    </button>
                  </div>
                ))}
                {!cfg.judges.length && <p className="hint">Belum ada juri. Tambahkan minimal satu juri.</p>}
              </div>
            </div>
          </section>

          {/* 5 Indicators */}
          <details className="card disclosure">
            <summary>
              <div>
                <h2 className="h3">Indikator penilaian juri ({cfg.criteria.length} indikator)</h2>
                <p className="hint" style={{ margin: "4px 0 0" }}>
                  {cfg.criteria.map((c) => c.name).join(" · ")}
                </p>
              </div>
              <IconChevron className="chev" size={18} />
            </summary>
            <div className="card__body" style={{ paddingTop: 0 }}>
              {opening && rebuttal && closing ? (
                <div className="rubric-table">
                  <table className="sb-table" aria-label="Bobot indikator per babak">
                    <thead>
                      <tr><th>Indikator</th><th>{isQA ? "Jawaban" : "Pembukaan"}</th><th>Sanggahan</th>{!isQA && <th>Penutup</th>}</tr>
                    </thead>
                    <tbody>
                      {cfg.criteria.map(({ id, name }) => (
                        <tr key={id}>
                          <td>{name}</td><td>{opening[id]}%</td><td>{rebuttal[id]}%</td>{!isQA && <td>{closing[id]}%</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="score-info">Semua indikator kustom memiliki bobot yang sama di setiap babak.</p>
              )}
              <div className="criteria-list">
                {cfg.criteria.map((c, idx) => (
                  <div key={c.id || idx} className="criteria-row">
                    <input
                      id={`crit-${idx}-name`}
                      className="input"
                      value={c.name}
                      aria-label="Nama indikator"
                      placeholder="Nama indikator"
                      onChange={(e) =>
                        set({ criteria: cfg.criteria.map((x, k) => (k === idx ? { ...x, name: e.target.value } : x)) })
                      }
                    />
                    <input
                      id={`crit-${idx}-desc`}
                      className="input"
                      value={c.description}
                      aria-label="Deskripsi indikator"
                      placeholder="Deskripsi penilaian"
                      onChange={(e) =>
                        set({ criteria: cfg.criteria.map((x, k) => (k === idx ? { ...x, description: e.target.value } : x)) })
                      }
                    />
                    <button
                      id={`crit-${idx}-remove`}
                      type="button"
                      className="btn btn--ghost btn--icon btn--danger"
                      aria-label={`Hapus indikator ${c.name}`}
                      onClick={() => set({ criteria: cfg.criteria.filter((_, k) => k !== idx) })}
                    >
                      <IconTrash />
                    </button>
                  </div>
                ))}
              </div>
              <div className="row" style={{ marginTop: 14 }}>
                <button
                  id="btn-add-criterion"
                  type="button"
                  className="btn btn--sm"
                  onClick={() => set({ criteria: [...cfg.criteria, { id: uid("c_"), name: "", description: "" }] })}
                >
                  <IconPlus /> Tambah indikator
                </button>
                <button
                  id="btn-reset-criteria"
                  type="button"
                  className="btn btn--sm btn--ghost"
                  onClick={() => set({ criteria: defaultCriteria(cfg.language) })}
                >
                  Kembalikan 5 indikator default
                </button>
              </div>
            </div>
          </details>
        </div>

        {/* Side panel */}
        <aside className="setup__side">
          <section className="card start-panel">
            <h2 className="h2">Format debat</h2>
            <span className="hint">Target 120–135 kata lisan per menit. {cfg.language === "id" && "Angka dihitung sesuai pengucapannya. "}Durasi audio bergantung pada suara dan jeda.</span>
            {isQA ? (
              <>
                <label className="field">
                  <span className="label">Jumlah babak</span>
                  <select className="select" id="qa-rounds" value={cfg.rounds} onChange={e => set({ rounds: Number(e.target.value) })}>
                    {QA_ROUNDS.map(n => <option key={n} value={n}>{n} babak</option>)}
                  </select>
                </label>
                {(["speakingSeconds", "rebuttalSeconds"] as const).map(key => (
                  <label className="field" key={key}>
                    <span className="label">{key === "speakingSeconds" ? "Waktu menjawab" : "Waktu menyanggah"} per peserta</span>
                    <select className="select" id={key} value={cfg[key]} onChange={e => set({ [key]: Number(e.target.value) })}>
                      {QA_TIMES.map(s => <option key={s} value={s}>{Math.floor(s / 60)} menit{s % 60 ? " 30 detik" : ""}</option>)}
                    </select>
                  </label>
                ))}
              </>
            ) : (<>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span className="label">Ronde sanggahan</span>
                <div className="stepper">
                  <button
                    id="rounds-dec"
                    type="button"
                    aria-label="Kurangi ronde"
                    disabled={cfg.rounds <= 0}
                    onClick={() => set({ rounds: cfg.rounds - 1 })}
                  >
                    −
                  </button>
                  <output id="rounds-value">{cfg.rounds}</output>
                  <button
                    id="rounds-inc"
                    type="button"
                    aria-label="Tambah ronde"
                    disabled={cfg.rounds >= 6}
                    onClick={() => set({ rounds: cfg.rounds + 1 })}
                  >
                    +
                  </button>
                </div>
              </div>
              <div className="field time-rule-box" id="speaking-time-rule">
                {cfg.rounds > 0 && (
                  <>
                    <label htmlFor="rebuttal-duration">Durasi sanggahan per peserta</label>
                    <select
                      id="rebuttal-duration"
                      className="select"
                      value={replyTime}
                      onChange={(e) => set({ rebuttalSeconds: Number(e.target.value) })}
                    >
                      {REBUTTAL_DURATIONS.map((sec) => (
                        <option key={sec} value={sec}>{sec / 60} menit · {wordRange(sec)} kata lisan</option>
                      ))}
                    </select>
                  </>
                )}
                <span className="hint" style={{ lineHeight: 1.45 }}>
                  Pembukaan dan penutup masing-masing {SPEAKING_SECONDS_PER_TURN / 60} menit per peserta.
                </span>
                {cfg.rounds > 0 && (
                  <details className="round-guide">
                    <summary>Fokus tiap ronde sanggahan</summary>
                    <ol>
                      {schedule.filter((s) => s.phase === "rebuttal" && s.side === 0).map((step) => (
                        <li key={step.round}>{turnFocus(step, cfg.language)}</li>
                      ))}
                    </ol>
                  </details>
                )}
              </div>

            </>)}
            <hr className="divider" style={{ margin: "4px 0" }} />

            <ul className="summary-list">
              <li>
                <span>Sistem</span>
                <span>{isQA ? "Tanya Jawab" : isManual ? "Manual (Copy-Paste)" : "Otomatis (Custom API)"}</span>
              </li>
              <li>
                <span>Total waktu bicara peserta</span>
                <span className="mono">{totalMinutes} menit</span>
              </li>
              <li>
                <span>Alur</span>
                {isQA ? <span>{cfg.rounds} × (pertanyaan → jawaban → sanggahan → nilai)</span> : <span>Pembukaan → {cfg.rounds > 0 && `${cfg.rounds}× sanggahan → `}penutup</span>}
              </li>
              <li>
                <span>Total giliran</span>
                <span className="mono">{totalTurns}</span>
              </li>
              <li>
                <span>Juri × indikator</span>
                <span className="mono">
                  {cfg.judges.length} × {cfg.criteria.length}
                </span>
              </li>
              {!isManual && (
                <li>
                  <span>Total panggilan API</span>
                  <span className="mono">{totalCalls}</span>
                </li>
              )}
            </ul>

            {hasDemo && (
              <div className="hint" role="status">
                Simulasi Demo memakai contoh teks dan skor acak. Pilih AI kustom atau mode manual untuk menguji kualitas sanggahan dan rujukan.
              </div>
            )}

            {!isManual && ai.loaded && missingAssignments.length > 0 && (
              <div className="warn-box" role="alert">
                <div>
                  AI belum dipilih untuk: <b>{missingAssignments.join(", ")}</b>.
                </div>
                <div className="row">
                  <button
                    id="warn-add-ai"
                    type="button"
                    className="btn btn--sm"
                    onClick={() => setShowAIManager(true)}
                  >
                    Tambah AI Kustom
                  </button>
                  <button
                    id="warn-demo"
                    type="button"
                    className="btn btn--sm btn--ghost"
                    onClick={() => { resetProfiles(); setCfg((c) => applyDemoMode(c)); }}
                  >
                    Pakai Simulasi Demo
                  </button>
                </div>
              </div>
            )}

            {error && <div className="turn__error">{error}</div>}

            <button
              id="btn-start"
              type="button"
              className="btn btn--primary"
              onClick={start}
              disabled={starting || profiles.busy || (!isManual && ai.loaded && missingAssignments.length > 0)}
            >
              {starting ? <span className="spinner" /> : <IconPlay />}
              {starting ? "Membuka arena…" : profiles.busy ? "Menunggu profil peserta…" : isQA ? "Buka Arena Tanya Jawab" : isManual ? "Buka Arena Debat Manual" : "Mulai Debat Otomatis"}
            </button>
          </section>
        </aside>
      </div>
    </>
  );
}
