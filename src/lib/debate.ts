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
  ScheduleStep,
} from "./types";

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
  if (mode === "manual") {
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
export const SPEAKING_WORDS_TARGET = 155;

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
      rounds: 2,
      speakingSeconds: SPEAKING_SECONDS_PER_TURN,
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
/* Judge output parser (shared by API route & Manual paste parser)     */
/* ------------------------------------------------------------------ */

export function parseJudgementText(raw: string, config: DebateConfig) {
  const cleaned = raw.trim().replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  const scores: Record<string, number> = {};
  let comment = "";

  // 1. Try JSON extraction first
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      const j = JSON.parse(cleaned.slice(start, end + 1));
      const src = j.scores && typeof j.scores === "object" ? j.scores : j;
      const lowerMap: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(src)) lowerMap[k.toLowerCase().trim()] = v;
      for (const c of config.criteria) {
        const v = src[c.id] ?? src[c.name] ?? lowerMap[c.id.toLowerCase()] ?? lowerMap[c.name.toLowerCase()];
        const n = typeof v === "number" ? v : parseFloat(String(v));
        if (Number.isFinite(n)) scores[c.id] = Math.max(0, Math.min(100, Math.round(n)));
      }
      comment = String(j.comment ?? j.komentar ?? j.reason ?? j.alasan ?? j.feedback ?? "").trim();
    } catch {
      /* fall through to line parser */
    }
  }

  // 2. Fallback: parse "Criterion Name: 85" or "logic: 85" from plain text
  if (Object.keys(scores).length === 0) {
    for (const c of config.criteria) {
      const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`(?:${esc(c.name)}|${esc(c.id)})\\s*[:=\\-–]\\s*(\\d{1,3})`, "i");
      const m = cleaned.match(re);
      if (m) {
        const n = parseInt(m[1], 10);
        if (Number.isFinite(n)) scores[c.id] = Math.max(0, Math.min(100, n));
      }
    }
    const cm = cleaned.match(/(?:comment|komentar|alasan|catatan)\s*[:=\-–]\s*(.+)/i);
    if (cm) comment = cm[1].trim();
  }

  const vals = Object.values(scores);
  if (!vals.length) {
    throw new Error(
      config.language === "id"
        ? "Skor juri tidak terbaca. Pastikan jawaban AI memuat JSON atau angka 0–100 untuk tiap indikator."
        : "Could not read judge scores. Make sure the reply contains JSON or 0–100 scores per indicator.",
    );
  }
  return {
    scores,
    comment: comment.slice(0, 600),
    average: vals.reduce((a, b) => a + b, 0) / vals.length,
  };
}

/* ------------------------------------------------------------------ */
/* Schedule & scoring                                                  */
/* ------------------------------------------------------------------ */

export function buildSchedule(cfg: DebateConfig): ScheduleStep[] {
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
  if (step.phase === "opening") return lang === "id" ? "Pembukaan" : "Opening";
  if (step.phase === "closing") return lang === "id" ? "Penutup" : "Closing";
  return lang === "id" ? `Sanggahan ${step.round}` : `Rebuttal ${step.round}`;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

export function turnScore(turn: Debate["turns"][number]) {
  return mean(turn.judgements.filter((j) => !j.error).map((j) => j.average));
}

export interface SideStats {
  total: number;
  perJudge: Record<string, number>;
  perCriterion: Record<string, number>;
  scoredTurns: number;
}

export function sideStats(debate: Debate, side: 0 | 1): SideStats {
  const turns = debate.turns.filter((t) => t.side === side && t.status === "done");
  const scored = turns.filter((t) => t.judgements.some((j) => !j.error));
  const perJudge: Record<string, number> = {};
  for (const j of debate.config.judges) {
    perJudge[j.id] = mean(
      scored.flatMap((t) => t.judgements.filter((x) => x.judgeId === j.id && !x.error).map((x) => x.average)),
    );
  }
  const perCriterion: Record<string, number> = {};
  for (const c of debate.config.criteria) {
    perCriterion[c.id] = mean(
      scored.flatMap((t) =>
        t.judgements.filter((x) => !x.error && typeof x.scores[c.id] === "number").map((x) => x.scores[c.id]),
      ),
    );
  }
  return { total: mean(scored.map(turnScore)), perJudge, perCriterion, scoredTurns: scored.length };
}

export function fmt(n: number, digits = 1) {
  return Number.isFinite(n) ? n.toFixed(digits) : "–";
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
