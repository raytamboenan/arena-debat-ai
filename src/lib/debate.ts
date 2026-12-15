import { QA_TIMES, roundQuestions } from "./qa";
import { DEMO_ENDPOINT_ID, toSnapshot } from "./providers";
import type {
  Criterion,
  CustomEndpoint,
  Debate,
  DebateConfig,
  DebateMode,
  Debater,
  Judge,
  Lang,
  Phase,
  ScheduleStep,
} from "./types";

/** Short change detector for copied prompts. Never used for authentication. */
export function contentVersion(parts: unknown[]) {
  const text = JSON.stringify(parts);
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return `v1-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

export function uid(prefix = "") {
  return prefix + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

/* ------------------------------------------------------------------ */
/* 5 Core Judge Indicators                                             */
/* ------------------------------------------------------------------ */

const CRITERIA_BASE: { id: string; id_name: string; id_desc: string; en_name: string; en_desc: string }[] = [
  {
    id: "logic",
    id_name: "Logika & Penalaran",
    id_desc: "Penalaran runtut, konsisten, valid, dan bebas sesat pikir.",
    en_name: "Logic & Reasoning",
    en_desc: "Reasoning is coherent, consistent, valid, and free of fallacies.",
  },
  {
    id: "evidence",
    id_name: "Bukti & Fakta",
    id_desc: "Didukung data, fakta, contoh konkret, atau rujukan yang kredibel.",
    en_name: "Evidence & Facts",
    en_desc: "Supported by data, facts, concrete examples, or credible references.",
  },
  {
    id: "rebuttal",
    id_name: "Ketajaman Sanggahan",
    id_desc: "Menanggapi dan mematahkan argumen inti lawan secara langsung.",
    en_name: "Rebuttal Strength",
    en_desc: "Directly addresses and counters the opponent's core arguments.",
  },
  {
    id: "clarity",
    id_name: "Kejelasan & Fokus",
    id_desc: "Argumen tersusun rapi, mudah dipahami, dan fokus pada topik.",
    en_name: "Clarity & Focus",
    en_desc: "Well-structured, easy to understand, and focused on the topic.",
  },
  {
    id: "persuasion",
    id_name: "Daya Persuasi & Etika",
    id_desc: "Meyakinkan bagi audiens netral dengan penyampaian yang santun.",
    en_name: "Persuasion & Civility",
    en_desc: "Convincing to a neutral audience while remaining respectful.",
  },
];

export function defaultCriteria(lang: Lang): Criterion[] {
  return CRITERIA_BASE.map((c) => ({
    id: c.id,
    name: lang === "id" ? c.id_name : c.en_name,
    description: lang === "id" ? c.id_desc : c.en_desc,
  }));
}

export function isDefaultCriteria(criteria: Criterion[], lang: Lang) {
  const d = defaultCriteria(lang);
  return (
    criteria.length === d.length &&
    criteria.every((c, i) => c.id === d[i].id && c.name === d[i].name && c.description === d[i].description)
  );
}

/* ------------------------------------------------------------------ */
/* Presets                                                             */
/* ------------------------------------------------------------------ */

export interface Preset {
  key: string;
  topic: Record<Lang, string>;
  a: { name: Record<Lang, string>; stance: Record<Lang, string>; persona: Record<Lang, string> };
  b: { name: Record<Lang, string>; stance: Record<Lang, string>; persona: Record<Lang, string> };
}

export const PRESETS: Preset[] = [
  {
    key: "god",
    topic: { id: "Apakah Tuhan ada?", en: "Does God exist?" },
    a: {
      name: { id: "Ateis", en: "Atheist" },
      stance: { id: "Tuhan tidak ada — tidak ada bukti yang memadai untuk keberadaan-Nya.", en: "God does not exist — there is insufficient evidence for God's existence." },
      persona: { id: "Filsuf skeptis yang tenang, mengandalkan sains dan logika.", en: "A calm, skeptical philosopher who relies on science and logic." },
    },
    b: {
      name: { id: "Orang Beriman", en: "Believer" },
      stance: { id: "Tuhan ada — keberadaan Tuhan adalah penjelasan terbaik atas realitas.", en: "God exists — God is the best explanation for reality." },
      persona: { id: "Teolog yang hangat dan reflektif, fasih dalam filsafat agama.", en: "A warm, reflective theologian fluent in philosophy of religion." },
    },
  },
  {
    key: "economy",
    topic: { id: "Sistem ekonomi terbaik: kapitalisme atau sosialisme?", en: "Best economic system: capitalism or socialism?" },
    a: {
      name: { id: "Kapitalis", en: "Capitalist" },
      stance: { id: "Kapitalisme pasar bebas adalah sistem terbaik untuk kemakmuran.", en: "Free-market capitalism is the best system for prosperity." },
      persona: { id: "Ekonom pasar bebas yang tajam dan berbasis data.", en: "A sharp, data-driven free-market economist." },
    },
    b: {
      name: { id: "Sosialis", en: "Socialist" },
      stance: { id: "Sosialisme demokratis lebih adil dan menyejahterakan semua orang.", en: "Democratic socialism is fairer and benefits everyone." },
      persona: { id: "Aktivis dan akademisi ekonomi politik yang bersemangat.", en: "A passionate political-economy scholar and activist." },
    },
  },
  {
    key: "ai",
    topic: { id: "Apakah AI akan membawa lebih banyak manfaat daripada bahaya bagi umat manusia?", en: "Will AI bring more benefit than harm to humanity?" },
    a: {
      name: { id: "Optimis", en: "Optimist" },
      stance: { id: "Ya — AI akan membawa manfaat jauh lebih besar daripada bahayanya.", en: "Yes — AI's benefits will far outweigh its harms." },
      persona: { id: "Insinyur teknologi visioner yang realistis.", en: "A visionary yet pragmatic technologist." },
    },
    b: {
      name: { id: "Skeptis", en: "Skeptic" },
      stance: { id: "Tidak — risiko AI terhadap umat manusia lebih besar daripada manfaatnya.", en: "No — AI's risks to humanity outweigh its benefits." },
      persona: { id: "Peneliti etika teknologi yang kritis dan hati-hati.", en: "A careful, critical technology-ethics researcher." },
    },
  },
  {
    key: "socmed",
    topic: { id: "Haruskah media sosial dilarang untuk anak di bawah 16 tahun?", en: "Should social media be banned for children under 16?" },
    a: {
      name: { id: "Pro Larangan", en: "Pro Ban" },
      stance: { id: "Ya — media sosial harus dilarang untuk anak di bawah 16 tahun.", en: "Yes — social media should be banned for under-16s." },
      persona: { id: "Psikolog anak yang peduli kesehatan mental remaja.", en: "A child psychologist focused on teen mental health." },
    },
    b: {
      name: { id: "Kontra Larangan", en: "Anti Ban" },
      stance: { id: "Tidak — literasi digital lebih efektif daripada larangan.", en: "No — digital literacy is more effective than a ban." },
      persona: { id: "Pakar kebijakan digital yang membela kebebasan berekspresi.", en: "A digital-policy expert defending free expression." },
    },
  },
  {
    key: "meat",
    topic: { id: "Bisakah makan daging dibenarkan secara moral?", en: "Can eating meat be morally justified?" },
    a: {
      name: { id: "Vegetarian", en: "Vegetarian" },
      stance: { id: "Tidak — makan daging tidak dapat dibenarkan secara moral.", en: "No — eating meat cannot be morally justified." },
      persona: { id: "Etikawan yang fokus pada kesejahteraan hewan dan lingkungan.", en: "An ethicist focused on animal welfare and the environment." },
    },
    b: {
      name: { id: "Omnivora", en: "Omnivore" },
      stance: { id: "Ya — makan daging dapat dibenarkan secara moral.", en: "Yes — eating meat can be morally justified." },
      persona: { id: "Ahli gizi dan antropolog pangan yang pragmatis.", en: "A pragmatic nutritionist and food anthropologist." },
    },
  },
];

/* ------------------------------------------------------------------ */
/* Default config                                                      */
/* ------------------------------------------------------------------ */

export function defaultJudges(mode: DebateMode = "manual", endpoints: CustomEndpoint[] = []): Judge[] {
  if (mode !== "api") {
    return [
      { id: "j_1", name: "Juri 1", aiLabel: "" },
      { id: "j_2", name: "Juri 2", aiLabel: "" },
      { id: "j_3", name: "Juri 3", aiLabel: "" },
    ];
  }
  if (endpoints.length > 0) {
    return endpoints.slice(0, 5).map((ep, idx) => ({
      id: `j_${idx + 1}`,
      name: ep.name || `Juri ${idx + 1}`,
      endpointId: ep.id,
    }));
  }
  return [
    { id: "j_1", name: "Juri 1", endpointId: "" },
    { id: "j_2", name: "Juri 2", endpointId: "" },
    { id: "j_3", name: "Juri 3", endpointId: "" },
  ];
}

export function applyPreset(cfg: DebateConfig, preset: Preset): DebateConfig {
  const l = cfg.language;
  const [a, b] = cfg.debaters;
  return {
    ...cfg,
    topic: preset.topic[l],
    debaters: [
      { ...a, name: preset.a.name[l], stance: preset.a.stance[l], persona: preset.a.persona[l] },
      { ...b, name: preset.b.name[l], stance: preset.b.stance[l], persona: preset.b.persona[l] },
    ],
  };
}

export const SPEAKING_SECONDS_PER_TURN = 60;
export const DEFAULT_REBUTTAL_SECONDS = 120;
export const REBUTTAL_DURATIONS = [60, 120, 180];
export const SPEAKING_WORDS_TARGET = 155;

export function turnSeconds(cfg: DebateConfig, phase: Phase): number {
  if (phase === "rebuttal" && cfg.rebuttalSeconds && (cfg.mode === "qa" ? QA_TIMES : REBUTTAL_DURATIONS).includes(cfg.rebuttalSeconds)) {
    return cfg.rebuttalSeconds;
  }
  return cfg.speakingSeconds && Number.isSafeInteger(cfg.speakingSeconds) && cfg.speakingSeconds > 0
    ? cfg.speakingSeconds : SPEAKING_SECONDS_PER_TURN;
}

export function wordRange(seconds: number) {
  return `${Math.round(130 * seconds / 60)}–${Math.round(165 * seconds / 60)}`;
}

export function timingSummary(cfg: DebateConfig, lang: Lang) {
  const base = formatClock(turnSeconds(cfg, "opening"));
  const reply = formatClock(turnSeconds(cfg, "rebuttal"));
  if (cfg.mode === "qa") return lang === "id" ? `Jawaban ${base} · Sanggahan ${reply}` : `Answers ${base} · Rebuttals ${reply}`;
  if (!cfg.rounds || base === reply) return `${base} / ${lang === "id" ? "giliran" : "turn"}`;
  return lang === "id" ? `Sanggahan ${reply} · Lainnya ${base}` : `Rebuttals ${reply} · Other turns ${base}`;
}

export function sharedSources(cfg: DebateConfig): string {
  const notes = cfg.sources;
  if (typeof notes?.text !== "string" || notes.topic !== cfg.topic.trim()) return "";
  return notes.text.trim();
}

export function defaultConfig(mode: DebateMode = "manual", lang: Lang = "id", endpoints: CustomEndpoint[] = []): DebateConfig {
  const p = PRESETS[0];
  const epA = endpoints[0]?.id ?? "";
  const epB = (endpoints[1] ?? endpoints[0])?.id ?? "";
  const a: Debater = {
    name: "",
    stance: "",
    persona: "",
    temperature: 0.8,
    aiLabel: "",
    endpointId: mode === "api" ? epA : undefined,
  };
  const b: Debater = {
    name: "",
    stance: "",
    persona: "",
    temperature: 0.8,
    aiLabel: "",
    endpointId: mode === "api" ? epB : undefined,
  };
  return applyPreset(
    {
      mode,
      topic: "",
      language: lang,
      rounds: mode === "qa" ? 3 : 2,
      speakingSeconds: SPEAKING_SECONDS_PER_TURN,
      rebuttalSeconds: DEFAULT_REBUTTAL_SECONDS,
      wordLimit: SPEAKING_WORDS_TARGET,
      debaters: [a, b],
      judges: defaultJudges(mode, endpoints),
      criteria: defaultCriteria(lang),
    },
    p,
  );
}

export function createDebate(cfg: DebateConfig, endpoints: CustomEndpoint[] = []): Debate {
  const now = Date.now();
  const sources = sharedSources(cfg);
  const findEp = (id?: string) => endpoints.find((e) => e.id === id);
  const criteria = cfg.criteria.map((c) => ({ ...c, id: c.id || uid("c_") }));
  const debaters = cfg.debaters.map((d) =>
    cfg.mode === "api"
      ? { ...d, endpointSnapshot: toSnapshot(findEp(d.endpointId), d.endpointId) }
      : d,
  ) as [Debater, Debater];
  const judges = cfg.judges.map((j) =>
    cfg.mode === "api"
      ? { ...j, endpointSnapshot: toSnapshot(findEp(j.endpointId), j.endpointId) }
      : j,
  );
  return {
    id: uid("d_"),
    createdAt: now,
    updatedAt: now,
    config: {
      ...cfg,
      topic: cfg.topic.trim(),
      ...(cfg.mode === "qa" && {
        qa: { topic: cfg.topic.trim(), language: cfg.language, questions: roundQuestions(cfg) },
      }),
      sources: sources ? { topic: cfg.topic.trim(), text: sources } : undefined,
      speakingSeconds: cfg.speakingSeconds ?? SPEAKING_SECONDS_PER_TURN,
      wordLimit: SPEAKING_WORDS_TARGET,
      criteria,
      debaters,
      judges,
    },
    turns: [],
    status: "running",
  };
}

export function applyDemoMode(cfg: DebateConfig): DebateConfig {
  return {
    ...cfg,
    mode: "api",
    debaters: cfg.debaters.map((d) => ({ ...d, endpointId: DEMO_ENDPOINT_ID })) as [Debater, Debater],
    judges: cfg.judges.map((j, i) => ({
      ...j,
      name: j.name.trim() || `Juri ${i + 1}`,
      endpointId: DEMO_ENDPOINT_ID,
    })),
  };
}

/* ------------------------------------------------------------------ */
/* Schedule                                                            */
/* ------------------------------------------------------------------ */

export function buildSchedule(cfg: DebateConfig): ScheduleStep[] {
  if (cfg.mode === "qa") {
    const steps: ScheduleStep[] = [];
    for (let round = 1; round <= cfg.rounds; round++) {
      const first = round % 2 ? 0 : 1;
      for (const phase of ["answer", "rebuttal"] as const) {
        steps.push({ round, phase, side: first }, { round, phase, side: first ? 0 : 1 });
      }
    }
    return steps;
  }
  const s: ScheduleStep[] = [
    { side: 0, phase: "opening", round: 0 },
    { side: 1, phase: "opening", round: 0 },
  ];
  for (let r = 1; r <= cfg.rounds; r++) {
    s.push({ side: 0, phase: "rebuttal", round: r }, { side: 1, phase: "rebuttal", round: r });
  }
  s.push({ side: 0, phase: "closing", round: 0 }, { side: 1, phase: "closing", round: 0 });
  return s;
}

export function phaseLabel(step: ScheduleStep, lang: Lang) {
  if (step.phase === "answer") return lang === "id" ? `Jawaban ${step.round}` : `Answer ${step.round}`;
  if (step.phase === "opening") return lang === "id" ? "Pembukaan" : "Opening";
  if (step.phase === "closing") return lang === "id" ? "Penutup" : "Closing";
  return lang === "id" ? `Sanggahan ${step.round}` : `Rebuttal ${step.round}`;
}

export function countWords(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

/** Estimates formal spoken duration in seconds (~150 words per 60 seconds). */
export function estimateSpeakingSeconds(text: string): number {
  const words = countWords(text);
  if (words === 0) return 0;
  return Math.max(1, Math.round((words / 150) * 60));
}

/** Formats seconds into MM:SS (e.g. 60 -> "01:00", 42 -> "00:42"). */
export function formatClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
