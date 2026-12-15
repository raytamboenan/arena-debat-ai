import { SUMMARY_WORDS } from "./qa";
import { spokenWords } from "./spoken";
import { contentVersion } from "./debate";
import { transcriptVersion } from "./manualScoring";
import { scoringProgress, validJudgements } from "./scoring";
import type { Debate } from "./types";

/** Vote order can change on reload. Use the configured judge and indicator order. */
export function reviewVersion(debate: Debate) {
  const { config, turns } = debate;
  if (!config.judges.length || !config.criteria.length || !scoringProgress(debate).complete) return "";
  return contentVersion([
    transcriptVersion(debate),
    turns.map((t) => validJudgements(t, config).map((v) => [
      v.judgeId, config.criteria.map((c) => v.scores[c.id]), v.comment,
    ])),
  ]);
}

export function currentReview(debate: Debate) {
  const review = debate.finalReview;
  return review?.version && review.version === reviewVersion(debate) && typeof review.text === "string"
    ? review.text.trim() : "";
}

export function reviewMarker(version: string) {
  return `[[ARENA-${version}]]`;
}

// Accept a plain narration too, so a human-edited script can be pasted directly.
export function readReview(raw: string, version: string) {
  if (!version) throw new Error("Lengkapi penilaian semua juri terlebih dahulu.");
  const body = raw.trim().replace(/^```(?:text|txt|markdown|md)?\s*\n([\s\S]*?)\n```$/i, "$1").trim();
  const marker = reviewMarker(version);
  const tagged = body.startsWith(marker);
  const text = (tagged ? body.slice(marker.length) : body).trim();
  if (/\[\[ARENA-/i.test(text)) {
    throw new Error("Kode ulasan tidak cocok. Salin prompt terbaru dan tempel hanya jawaban AI.");
  }
  if (!text || text.includes("\0") || text.includes("\uFFFD")) {
    throw new Error("Masukkan teks ulasan yang dapat dibaca.");
  }
  if ((text.startsWith("{") || text.startsWith("[")) && /"(?:scores|ratings|judgeId)"\s*:/.test(text)) {
    throw new Error("Ini jawaban penilaian juri. Tempel narasi dari prompt ulasan akhir.");
  }
  return { text, tagged };
}

export function saveFinalReview(debate: Debate, raw: string, version: string): Debate {
  if (!version || version !== reviewVersion(debate)) {
    throw new Error("Debat atau penilaian berubah. Salin prompt terbaru untuk membuat ulasan.");
  }
  const { text } = readReview(raw, version);
  if (spokenWords(text, debate.config.language) > SUMMARY_WORDS) throw new Error(`Ringkas narasi menjadi maksimal ${SUMMARY_WORDS} kata lisan setelah angka dieja untuk satu menit.`);
  return { ...debate, finalReview: { version, text } };
}
