import type { DebateConfig } from "./types";

export const QA_TIMES = [60, 90, 120, 150];
export const QA_ROUNDS = [3, 4, 5, 6, 7, 8, 9, 10];
export const SUMMARY_WORDS = 120;

const questions = {
  id: [
    "Apa ukuran keberhasilan yang paling adil untuk menilai kedua posisi, dan mengapa?",
    "Bukti konkret apa yang paling kuat mendukung posisi Anda, dan apa batasnya?",
    "Apa keberatan terkuat terhadap posisi Anda, dan bagaimana Anda menjawabnya?",
    "Siapa yang paling terdampak, dan bagaimana dampaknya dapat diukur?",
    "Adakah kasus nyata yang bertentangan dengan argumen Anda? Bagaimana Anda menjelaskannya?",
    "Apa asumsi utama Anda dan apa yang terjadi jika asumsi itu salah?",
    "Apa konsekuensi jangka panjang yang sering luput dari pembahasan?",
    "Bagaimana posisi Anda dibandingkan dengan alternatif yang paling realistis?",
    "Bagian apa dari pandangan lawan yang dapat Anda terima tanpa meninggalkan posisi Anda?",
    "Bukti baru seperti apa yang cukup untuk membuat Anda mengubah kesimpulan?",
  ],
  en: [
    "What is the fairest standard for comparing the two positions, and why?",
    "What is the strongest concrete evidence for your position and what are its limits?",
    "What is the strongest objection to your position, and how do you answer it?",
    "Who is most affected, and how could we measure the impact?",
    "How do you explain a real case that challenges your argument?",
    "What is your main assumption, and what if it is wrong?",
    "Which long-term consequences are often overlooked?",
    "How does your position compare with the most realistic alternative?",
    "What can you concede to the other side while maintaining your position?",
    "What new evidence would change your conclusion?",
  ],
};

export function question(cfg: DebateConfig, round: number) {
  const custom = cfg.qa;
  return (custom?.topic === cfg.topic.trim() && custom.language === cfg.language
    ? custom.questions[round - 1] : undefined) ?? questions[cfg.language][round - 1];
}

export function roundQuestions(cfg: DebateConfig) {
  return Array.from({ length: cfg.rounds }, (_, i) => question(cfg, i + 1).trim());
}

export function validQA(cfg: DebateConfig) {
  if (typeof cfg.topic !== "string" || !["id", "en"].includes(cfg.language)) return false;
  if (cfg.qa && (!Array.isArray(cfg.qa.questions) || cfg.qa.questions.some(q => typeof q !== "string"))) return false;
  if (!QA_ROUNDS.includes(cfg.rounds) || !QA_TIMES.includes(cfg.speakingSeconds ?? 0) ||
      !QA_TIMES.includes(cfg.rebuttalSeconds ?? 0)) return false;
  const list = roundQuestions(cfg).map(q => q.toLowerCase().replace(/\s+/g, " "));
  return list.every(Boolean) && new Set(list).size === cfg.rounds;
}

export function welcome(cfg: DebateConfig) {
  if (cfg.moderator?.topic === cfg.topic.trim() && cfg.moderator.language === cfg.language && typeof cfg.moderator.text === "string") return cfg.moderator.text;
  if (cfg.mode !== "qa") return "";
  const [a, b] = cfg.debaters;
  return cfg.language === "id"
    ? `Selamat datang di Arena Debat. Topik kita kali ini, “${cfg.topic}”. Saya perkenalkan ${a.name}, dengan pendirian “${a.stance}”, dan ${b.name}, dengan pendirian “${b.stance}”. Dalam ${cfg.rounds} babak, kedua peserta akan menjawab pertanyaan yang sama, lalu masing-masing menyanggah satu kali. Mari kita mulai.`
    : `Welcome to Debate Arena. Today’s topic is “${cfg.topic}”. Joining us are ${a.name}, arguing “${a.stance}”, and ${b.name}, arguing “${b.stance}”. In each of ${cfg.rounds} rounds, both participants will answer the same question and each will have one rebuttal. Let’s begin.`;
}
