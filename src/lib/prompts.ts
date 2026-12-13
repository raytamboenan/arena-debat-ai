import { phaseLabel } from "./debate";
import { phaseWeights } from "./scoring";
import type { DebateConfig, Judge, ScheduleStep, Turn } from "./types";

function transcript(cfg: DebateConfig, turns: Pick<Turn, "side" | "phase" | "round" | "content">[]) {
  if (!turns.length) return cfg.language === "id" ? "(Belum ada giliran sebelumnya — ini adalah giliran pertama.)" : "(No previous turns — this is the very first turn.)";
  return turns
    .map((t) => `[${phaseLabel(t, cfg.language)} — ${cfg.debaters[t.side].name}]\n${t.content.trim()}`)
    .join("\n\n");
}

export function debaterPrompt(cfg: DebateConfig, prior: Turn[], step: ScheduleStep) {
  const me = cfg.debaters[step.side];
  const opp = cfg.debaters[step.side === 0 ? 1 : 0];
  const id = cfg.language === "id";

  const system = id
    ? `Kamu adalah "${me.name}", seorang debater dalam debat formal.
Topik debat: "${cfg.topic}"
Posisimu: ${me.stance}
${me.persona ? `Persona/gaya bicaramu: ${me.persona}\n` : ""}Lawanmu adalah "${opp.name}" dengan posisi: ${opp.stance}

Aturan:
- Bela posisimu dengan argumen yang kuat, logis, dan didukung bukti atau contoh konkret.
- Tanggapi poin lawan secara langsung dan spesifik; jangan mengulang argumen yang sama.
- Kamu memiliki WAKTU BICARA 1 MENIT (60 detik) pada giliran ini — sampaikan pidato yang padat, tajam, dan terukur sekitar 130–165 kata (2–3 paragraf ringkas).
- WAJIB TUNTAS: Pastikan setiap kalimat selesai secara utuh hingga kalimat penutup yang tegas. Jangan pernah memotong atau menggantung kalimat di tengah jalan.
- Jangan menulis nama, label, atau judul di awal — langsung sampaikan argumenmu.
- Tanpa markdown (tanpa heading, bullet, atau huruf tebal). Gunakan paragraf pendek.
- Gunakan Bahasa Indonesia yang baik dan natural.`
    : `You are "${me.name}", a debater in a formal debate.
Debate topic: "${cfg.topic}"
Your position: ${me.stance}
${me.persona ? `Your persona/speaking style: ${me.persona}\n` : ""}Your opponent is "${opp.name}" with the position: ${opp.stance}

Rules:
- Defend your position with strong, logical arguments supported by evidence or concrete examples.
- Respond to your opponent's points directly and specifically; do not repeat yourself.
- You have 1 MINUTE (60 seconds) of speaking time for this turn — deliver a sharp, well-paced spoken argument of roughly 130–165 words (2–3 concise paragraphs).
- MUST FINISH CLEANLY: Ensure every sentence is complete through a decisive closing line. Never stop or cut off mid-sentence.
- Do not prefix your answer with a name, label or title — just deliver your argument.
- No markdown (no headings, bullets or bold). Use short paragraphs.
- Write in natural, fluent English.`;

  let task: string;
  if (step.phase === "opening") {
    task = id
      ? "Gunakan waktu 1 menitmu untuk menyampaikan PERNYATAAN PEMBUKA: perkenalkan posisimu, sampaikan 2–3 argumen utamamu, dan tutup dengan kalimat kesimpulan yang utuh."
      : "Use your 1-minute slot to deliver your OPENING STATEMENT: introduce your position, present your 2–3 main arguments, and end with a complete closing sentence.";
  } else if (step.phase === "closing") {
    task = id
      ? "Gunakan waktu 1 menitmu untuk menyampaikan PERNYATAAN PENUTUP: rangkum argumen terkuatmu, tunjukkan kelemahan utama lawan, dan tutup secara tuntas mengapa posisimu lebih meyakinkan."
      : "Use your 1-minute slot to deliver your CLOSING STATEMENT: summarise your strongest points, highlight your opponent's key weaknesses, and conclude cleanly.";
  } else {
    task = id
      ? `Gunakan waktu 1 menitmu pada RONDE SANGGAHAN ${step.round}: bantah argumen terbaru lawanmu secara tajam, perkuat posisimu dengan bukti/poin baru, dan akhiri dengan kalimat penutup yang utuh.`
      : `Use your 1-minute slot in REBUTTAL ROUND ${step.round}: rebut your opponent's latest arguments directly, strengthen your case with a new point, and end with a complete sentence.`;
  }

  const prompt = id
    ? `Transkrip debat sejauh ini:\n\n${transcript(cfg, prior)}\n\n---\nSekarang giliranmu (${phaseLabel(step, cfg.language)} · Waktu bicara 1 menit). ${task}`
    : `Debate transcript so far:\n\n${transcript(cfg, prior)}\n\n---\nIt is now your turn (${phaseLabel(step, cfg.language)} · 1-minute speaking time). ${task}`;

  return { system, prompt };
}

export function judgePrompt(cfg: DebateConfig, prior: Turn[], turn: Turn, judge: Pick<Judge, "name">) {
  const id = cfg.language === "id";
  const speaker = cfg.debaters[turn.side];
  const weights = phaseWeights(cfg.criteria, turn.phase);
  const rubric = id
    ? "Isi semua indikator dengan nilai mentah. Aplikasi menghitung bobotnya. Indikator 0% tidak memengaruhi hasil."
    : "Return every raw score. The app applies the weights. Indicators with 0% do not affect the result.";
  const criteria = cfg.criteria.map((c) => {
    const weight = weights ? ` (${weights[c.id]}%)` : "";
    return `- "${c.id}": ${c.name}${weight} — ${c.description}`;
  }).join("\n");
  const example = `{"scores": {${cfg.criteria.map((c) => `"${c.id}": 75`).join(", ")}}, "comment": "..."}`;

  const system = id
    ? `Kamu adalah ${judge.name}, juri debat yang netral, objektif, dan tegas.
Tugasmu menilai KUALITAS ARGUMENTASI satu giliran bicara (format waktu bicara 1 menit per peserta) berdasarkan ${cfg.criteria.length} indikator — bukan apakah kamu setuju dengan posisinya.
Berikan skor bilangan bulat 0–100 untuk setiap indikator (50 = biasa saja, 70 = baik, 85+ = sangat kuat).
Balas HANYA dengan satu objek JSON valid tanpa teks tambahan, dengan format persis seperti ini:
${example}
"comment" berisi 1–2 kalimat ulasan singkat dalam Bahasa Indonesia.`
    : `You are ${judge.name}, a neutral, objective and decisive debate judge.
Your job is to rate the QUALITY OF ARGUMENTATION of a single 1-minute speaking turn across ${cfg.criteria.length} indicators — not whether you agree with its position.
Give an integer score from 0–100 for each indicator (50 = mediocre, 70 = good, 85+ = outstanding).
Reply ONLY with a single valid JSON object, no extra text, in this exact format:
${example}
"comment" is a 1–2 sentence justification in English.`;

  const prompt = id
    ? `Topik Debat: "${cfg.topic}"
Format: Waktu bicara 1 menit (60 detik) per giliran.
Pihak A — ${cfg.debaters[0].name}: ${cfg.debaters[0].stance}
Pihak B — ${cfg.debaters[1].name}: ${cfg.debaters[1].stance}

${cfg.criteria.length} Indikator Penilaian (0–100):
${criteria}
${rubric}

Konteks (giliran sebelumnya):
${transcript(cfg, prior)}

=== GILIRAN YANG DINILAI: ${phaseLabel(turn, cfg.language)} — ${speaker.name} ===
${turn.content.trim()}
=== AKHIR GILIRAN ===

Nilai giliran di atas sekarang. Balas hanya dengan JSON.`
    : `Debate Topic: "${cfg.topic}"
Format: 1-minute (60-second) speaking time per turn.
Side A — ${cfg.debaters[0].name}: ${cfg.debaters[0].stance}
Side B — ${cfg.debaters[1].name}: ${cfg.debaters[1].stance}

${cfg.criteria.length} Scoring Indicators (0–100):
${criteria}
${rubric}

Context (previous turns):
${transcript(cfg, prior)}

=== TURN TO EVALUATE: ${phaseLabel(turn, cfg.language)} — ${speaker.name} ===
${turn.content.trim()}
=== END OF TURN ===

Score the turn above now. Reply with JSON only.`;

  return { system, prompt };
}

/** Single-block prompt ready to copy-paste into any AI chat UI for Manual Mode. */
export function fullManualDebaterPrompt(cfg: DebateConfig, prior: Turn[], step: ScheduleStep): string {
  const { system, prompt } = debaterPrompt(cfg, prior, step);
  return `${system}\n\n===\n\n${prompt}`;
}

/** Single-block judge prompt ready to copy-paste into any AI chat UI for Manual Mode. */
export function fullManualJudgePrompt(cfg: DebateConfig, prior: Turn[], turn: Turn, judgeName: string): string {
  const { system, prompt } = judgePrompt(cfg, prior, turn, { name: judgeName });
  return `${system}\n\n===\n\n${prompt}`;
}
