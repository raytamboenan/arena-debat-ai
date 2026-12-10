"use client";

import { completeClientChat, resolveClientEndpoint } from "./clientLlm";
import type { CustomEndpoint, Lang } from "./types";

export type TrendingCategoryId = "all" | "politik" | "ekonomi" | "hukum" | "teknologi" | "sosial";

export interface TrendingCategory {
  id: TrendingCategoryId;
  label: string;
  feeds: string[];
}

export const TRENDING_CATEGORIES: TrendingCategory[] = [
  {
    id: "all",
    label: "Populer Hari Ini",
    feeds: [
      "https://news.google.com/rss?hl=id&gl=ID&ceid=ID:id",
      "https://www.antaranews.com/rss/terkini.xml",
    ],
  },
  {
    id: "politik",
    label: "Politik & Pemerintahan",
    feeds: [
      "https://news.google.com/rss/headlines/section/topic/NATION?hl=id&gl=ID&ceid=ID:id",
      "https://news.google.com/rss/search?q=Indonesia+(politik+OR+pemerintah+OR+DPR+OR+menteri+OR+pilkada)+when:7d&hl=id&gl=ID&ceid=ID:id",
    ],
  },
  {
    id: "ekonomi",
    label: "Ekonomi & Bisnis",
    feeds: [
      "https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=id&gl=ID&ceid=ID:id",
      "https://news.google.com/rss/search?q=Indonesia+(ekonomi+OR+pajak+OR+subsidi+OR+rupiah+OR+APBN+OR+industri)+when:7d&hl=id&gl=ID&ceid=ID:id",
    ],
  },
  {
    id: "hukum",
    label: "Hukum & Kebijakan",
    feeds: [
      "https://news.google.com/rss/search?q=Indonesia+(hukum+OR+RUU+OR+Mahkamah+OR+KPK+OR+korupsi+OR+regulasi)+when:7d&hl=id&gl=ID&ceid=ID:id",
    ],
  },
  {
    id: "teknologi",
    label: "Teknologi & Digital",
    feeds: [
      "https://news.google.com/rss/search?q=Indonesia+(teknologi+OR+digital+OR+AI+OR+siber+OR+komdigi+OR+startup)+when:7d&hl=id&gl=ID&ceid=ID:id",
    ],
  },
  {
    id: "sosial",
    label: "Sosial, Pendidikan & Lingkungan",
    feeds: [
      "https://news.google.com/rss/search?q=Indonesia+(pendidikan+OR+kesehatan+OR+BPJS+OR+pekerja+OR+lingkungan+OR+energi)+when:7d&hl=id&gl=ID&ceid=ID:id",
    ],
  },
];

export interface NewsHeadline {
  title: string;
  source: string;
  pubDate: string;
}

export interface GeneratedDebateTopic {
  category: string;
  context: string;
  topic: string;
  sideA: {
    name: string;
    stance: string;
    persona: string;
  };
  sideB: {
    name: string;
    stance: string;
    persona: string;
  };
}

const SPAM_PATTERN = /\b(slot|gacor|mahjong|togel|judol|pragmatic|maxwin|zeus|kode redeem|kunci jawaban)\b/i;

function splitTitleAndSource(rawTitle: string, fallbackSource: string): { title: string; source: string } {
  const cleaned = rawTitle.replace(/\s+/g, " ").trim();
  const dashIdx = cleaned.lastIndexOf(" - ");
  if (dashIdx > 20 && dashIdx < cleaned.length - 2) {
    return {
      title: cleaned.slice(0, dashIdx).trim(),
      source: cleaned.slice(dashIdx + 3).trim(),
    };
  }
  return { title: cleaned, source: fallbackSource };
}

async function fetchOneRssFeed(rssUrl: string, signal?: AbortSignal): Promise<NewsHeadline[]> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 8_000);
  const onAbort = () => ac.abort();
  signal?.addEventListener("abort", onAbort, { once: true });

  try {
    const apiUrl = `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(rssUrl)}`;
    const res = await fetch(apiUrl, { signal: ac.signal });
    if (!res.ok) return [];
    const data = await res.json();
    if (data?.status !== "ok" || !Array.isArray(data?.items)) return [];

    const feedTitle = String(data?.feed?.title || "Berita Indonesia").replace(/^Artikel populer - /i, "");
    const out: NewsHeadline[] = [];

    for (const item of data.items) {
      const raw = String(item?.title || "").trim();
      if (!raw || SPAM_PATTERN.test(raw)) continue;
      const { title, source } = splitTitleAndSource(raw, feedTitle);
      if (title.length < 18 || SPAM_PATTERN.test(title)) continue;
      out.push({
        title,
        source,
        pubDate: String(item?.pubDate || "").slice(0, 16),
      });
    }
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

/** Fetches real-time trending Indonesian news headlines by category and optional search query. */
export async function fetchIndonesianHeadlines(
  categoryId: TrendingCategoryId,
  customQuery = "",
  signal?: AbortSignal,
): Promise<NewsHeadline[]> {
  const urls: string[] = [];
  const trimmedQuery = customQuery.trim();
  if (trimmedQuery) {
    urls.push(
      `https://news.google.com/rss/search?q=${encodeURIComponent(`Indonesia ${trimmedQuery} when:14d`)}&hl=id&gl=ID&ceid=ID:id`,
    );
  }
  const cat = TRENDING_CATEGORIES.find((c) => c.id === categoryId) ?? TRENDING_CATEGORIES[0];
  for (const f of cat.feeds) {
    if (urls.length < 2) urls.push(f);
  }

  const results = await Promise.all(urls.map((u) => fetchOneRssFeed(u, signal)));
  const seen = new Set<string>();
  const merged: NewsHeadline[] = [];

  for (const list of results) {
    for (const item of list) {
      const norm = item.title.toLowerCase().replace(/[^\w\s]/g, "").slice(0, 48);
      if (seen.has(norm)) continue;
      seen.add(norm);
      merged.push(item);
      if (merged.length >= 14) return merged;
    }
  }
  return merged;
}

export function buildTrendingGeneratorPrompt(
  headlines: NewsHeadline[],
  categoryLabel: string,
  customQuery: string,
  lang: Lang,
): { system: string; prompt: string; fullCopyPrompt: string } {
  const isId = lang === "id";
  const headlineBlock = headlines.length
    ? headlines.map((h, i) => `${i + 1}. ${h.title} (${h.source})`).join("\n")
    : isId
      ? "(Gunakan isu kebijakan publik, politik, dan ekonomi Indonesia paling populer dan relevan saat ini.)"
      : "(Use the most prominent current Indonesian public policy, political, and economic issues.)";

  const focusLine = customQuery.trim()
    ? isId
      ? `\nFokus khusus yang diminta pengguna: "${customQuery.trim()}"`
      : `\nUser-requested specific focus: "${customQuery.trim()}"`
    : "";

  const system = isId
    ? `Kamu adalah perumus mosi debat publik Indonesia yang tajam, objektif, dan berimbang.
Tugasmu adalah membaca daftar berita/isu populer terkini di Indonesia lalu mengubahnya menjadi 4 TOPIK DEBAT yang sangat menarik, kontroversial secara sehat (memiliki argumen kuat di kedua sisi Pro maupun Kontra), dan relevan dengan masyarakat Indonesia.

Aturan:
- Buat tepat 4 topik debat berbeda dari isu-isu tersebut.
- Rumuskan "topic" berupa pertanyaan debat yang jelas, tajam, dan tidak memihak (contoh: "Haruskah ...?" atau "Apakah kebijakan ... lebih banyak membawa manfaat daripada mudarat?").
- Siapkan Pihak A (Pro / Mendukung perubahan atau kebijakan) dan Pihak B (Kontra / Mengkritisi) beserta nama peran singkat, posisi tegas 1 kalimat, dan persona gaya bicara 1 kalimat.
- Balas HANYA dengan JSON valid tanpa teks pengantar/penutup, dengan struktur persis:
{
  "topics": [
    {
      "category": "Politik / Ekonomi / Hukum / Teknologi / Sosial",
      "context": "1 kalimat ringkas konteks isu terkini di Indonesia",
      "topic": "Pertanyaan topik debat?",
      "sideA": { "name": "Nama Peran Pro", "stance": "Posisi tegas pihak A.", "persona": "Persona & gaya bicara pihak A." },
      "sideB": { "name": "Nama Peran Kontra", "stance": "Posisi tegas pihak B.", "persona": "Persona & gaya bicara pihak B." }
    }
  ]
}`
    : `You are an objective, sharp Indonesian public-policy debate motion designer.
Your task is to read current trending Indonesian news headlines and transform them into 4 compelling, balanced DEBATE TOPICS in English about contemporary Indonesian issues (with strong arguments on both sides).

Rules:
- Create exactly 4 distinct debate topics grounded in these Indonesian issues.
- Frame "topic" as a clear, neutral, sharp debate question in English.
- Provide Side A (Affirmative/Pro) and Side B (Negative/Con) with a concise role name, a 1-sentence firm stance, and a 1-sentence speaking persona in English.
- Reply ONLY with valid JSON, no extra text, using this exact schema:
{
  "topics": [
    {
      "category": "Politics / Economy / Law / Tech / Social",
      "context": "1 concise sentence explaining the current Indonesian news context",
      "topic": "Sharp debate question?",
      "sideA": { "name": "Pro Role Name", "stance": "Clear 1-sentence position.", "persona": "1-sentence persona." },
      "sideB": { "name": "Con Role Name", "stance": "Clear 1-sentence position.", "persona": "1-sentence persona." }
    }
  ]
}`;

  const prompt = isId
    ? `Kategori pilihan: ${categoryLabel}${focusLine}

Daftar berita & isu terkini di Indonesia:
${headlineBlock}

Ubahlah isu-isu populer Indonesia di atas menjadi 4 topik debat terbaik sekarang. Balas hanya dengan JSON valid.`
    : `Selected category: ${categoryLabel}${focusLine}

Current trending news & issues in Indonesia:
${headlineBlock}

Transform the Indonesian trending issues above into 4 compelling debate topics in English now. Reply with valid JSON only.`;

  return {
    system,
    prompt,
    fullCopyPrompt: `${system}\n\n===\n\n${prompt}`,
  };
}

export function parseGeneratedTopics(raw: string): GeneratedDebateTopic[] {
  const cleaned = raw.trim().replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  const firstBrace = cleaned.indexOf("{");
  const firstBracket = cleaned.indexOf("[");

  let jsonSlice = cleaned;
  if (firstBrace >= 0 && (firstBracket < 0 || firstBrace < firstBracket)) {
    const end = cleaned.lastIndexOf("}");
    if (end > firstBrace) jsonSlice = cleaned.slice(firstBrace, end + 1);
  } else if (firstBracket >= 0) {
    const end = cleaned.lastIndexOf("]");
    if (end > firstBracket) jsonSlice = cleaned.slice(firstBracket, end + 1);
  }

  const parsed = JSON.parse(jsonSlice);
  const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.topics) ? parsed.topics : [];

  const valid: GeneratedDebateTopic[] = [];
  for (const item of arr) {
    if (!item || typeof item !== "object") continue;
    const topic = String(item.topic || "").trim();
    if (!topic) continue;
    valid.push({
      category: String(item.category || "Isu Populer").trim(),
      context: String(item.context || "").trim(),
      topic,
      sideA: {
        name: String(item.sideA?.name || "Pihak Pro").trim(),
        stance: String(item.sideA?.stance || `Mendukung mosi: ${topic}`).trim(),
        persona: String(item.sideA?.persona || "Analis kebijakan yang lugas dan berbasis data.").trim(),
      },
      sideB: {
        name: String(item.sideB?.name || "Pihak Kontra").trim(),
        stance: String(item.sideB?.stance || `Menolak mosi: ${topic}`).trim(),
        persona: String(item.sideB?.persona || "Pengamat kritis yang menyoroti dampak jangka panjang.").trim(),
      },
    });
  }

  if (!valid.length) {
    throw new Error("Respons AI tidak memuat daftar topik debat JSON yang valid.");
  }
  return valid.slice(0, 6);
}

export async function generateTrendingTopicsWithAI(opts: {
  endpointId: string;
  endpoints: CustomEndpoint[];
  headlines: NewsHeadline[];
  categoryLabel: string;
  customQuery: string;
  lang: Lang;
  signal?: AbortSignal;
}): Promise<GeneratedDebateTopic[]> {
  const endpoint = resolveClientEndpoint(opts.endpointId, opts.endpoints);
  const { system, prompt } = buildTrendingGeneratorPrompt(
    opts.headlines,
    opts.categoryLabel,
    opts.customQuery,
    opts.lang,
  );

  const raw = await completeClientChat({
    endpoint,
    system,
    prompt,
    temperature: 0.7,
    json: true,
    maxTokens: 2500,
    stream: false,
    priority: 1,
    signal: opts.signal,
  });

  return parseGeneratedTopics(raw);
}

/** Instant zero-API helper turning a live news headline into a balanced Pro vs Kontra debate setup. */
export function headlineToInstantTopic(headline: NewsHeadline, categoryLabel: string, lang: Lang): GeneratedDebateTopic {
  if (lang === "en") {
    return {
      category: categoryLabel,
      context: `Source: ${headline.source}`,
      topic: `Regarding "${headline.title}": does the current policy direction benefit Indonesia overall?`,
      sideA: {
        name: "Pro Policy",
        stance: `Yes — the approach reflected in "${headline.title}" brings net positive impact for Indonesia.`,
        persona: "Pragmatic Indonesian policy analyst focused on stability and growth.",
      },
      sideB: {
        name: "Policy Critic",
        stance: `No — the approach reflected in "${headline.title}" carries serious risks that outweigh its benefits.`,
        persona: "Critical public-interest researcher emphasizing accountability and social impact.",
      },
    };
  }
  return {
    category: categoryLabel,
    context: `Sumber berita: ${headline.source}`,
    topic: `Terkait isu "${headline.title}", apakah langkah/kebijakan tersebut tepat dan menguntungkan publik Indonesia?`,
    sideA: {
      name: "Pendukung Kebijakan",
      stance: `Ya — langkah terkait "${headline.title}" sudah tepat dan membawa manfaat nyata bagi kepentingan nasional.`,
      persona: "Analis kebijakan publik yang pragmatis, terstruktur, dan berorientasi solusi.",
    },
    sideB: {
      name: "Pengkritik Kebijakan",
      stance: `Tidak — langkah terkait "${headline.title}" bermasalah dan berisiko merugikan masyarakat luas.`,
      persona: "Pengamat independen yang kritis, tajam, dan membela kepentingan publik.",
    },
  };
}
