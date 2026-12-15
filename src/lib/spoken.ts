import type { Lang } from "./types";

export const SPEAKING_RATE = 135;
const digits = "nol satu dua tiga empat lima enam tujuh delapan sembilan".split(" ");
const scales = ["", "ribu", "juta", "miliar", "triliun", "kuadriliun"];

function spellDigits(value: string) {
  return Array.from(value, d => digits[Number(d)]).join(" ");
}

function group(n: number): string {
  if (n < 10) return digits[n];
  if (n === 10) return "sepuluh";
  if (n === 11) return "sebelas";
  if (n < 20) return digits[n - 10] + " belas";
  const base = n < 100 ? 10 : 100;
  const head = base === 10 ? digits[Math.floor(n / 10)] + " puluh"
    : n < 200 ? "seratus" : digits[Math.floor(n / 100)] + " ratus";
  return n % base ? head + " " + group(n % base) : head;
}

function integer(value: string) {
  if (/^0\d/.test(value) || value.length > scales.length * 3) return spellDigits(value);
  const parts: string[] = [];
  for (let i = 0, end = value.length; end > 0; end -= 3, i++) {
    const n = Number(value.slice(Math.max(0, end - 3), end));
    if (n) parts.unshift(i === 1 && n === 1 ? "seribu" : [group(n), scales[i]].filter(Boolean).join(" "));
  }
  return parts.join(" ") || "nol";
}

// Estimate only. Keep the original transcript, evidence, subtitles and exports intact.
export function spokenText(text: string, lang: Lang = "id") {
  if (lang !== "id") return text;
  return text
    .replace(/\bke-(\d+)\b/gi, (_, n: string) => n === "1" ? "pertama" : "ke" + integer(n))
    .replace(/(\d%?)\s*[-–—]\s*(?=(?:Rp\.?\s*)?\d)/gi, "$1 sampai ")
    .replace(/(\d)\/(\d)/g, "$1 per $2")
    .replace(/(?:\b(Rp)\.?\s*)?([+−-]?)(\d{1,3}(?:\.\d{3})+(?!\d)|\d+)(?:[,.](\d+))?(?:\s*(%|ribu\b|juta\b|miliar\b|triliun\b))?/gi,
      (_, rp, sign, whole: string, fraction: string, unit: string) => {
        const words = [sign && (sign === "+" ? "plus" : "minus"), integer(whole.replaceAll(".", "")),
          fraction && "koma", fraction && spellDigits(fraction), unit === "%" ? "persen" : unit, rp && "rupiah"];
        return " " + words.filter(Boolean).join(" ") + " ";
      })
    .replace(/\s+([.,!?;:])/g, "$1")
    .replace(/\s+/g, " ").trim();
}

export function spokenWords(text: string, lang: Lang = "id") {
  return spokenText(text, lang).split(/\s+/).filter(word => /[\p{L}\p{N}]/u.test(word)).length;
}
