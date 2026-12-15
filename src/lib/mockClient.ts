import type { DebateConfig, ScheduleStep } from "./types";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function pick<T>(arr: T[], seed: number) {
  return arr[Math.abs(seed) % arr.length];
}

const ID = {
  opening: [
    "Terima kasih. Saya berdiri di sini untuk menegaskan satu hal: {stance}",
    "Hadirin sekalian, izinkan saya membuka dengan posisi yang jelas: {stance}",
  ],
  rebuttal: [
    "{opp} baru saja menyampaikan argumen yang terdengar meyakinkan, tetapi rapuh jika diperiksa lebih dekat.",
    "Saya menghargai poin {opp}, namun ada lompatan logika yang perlu kita luruskan.",
  ],
  closing: [
    "Mari kita rangkum apa yang telah kita dengar dalam debat ini.",
    "Di akhir debat ini, pertanyaannya sederhana: argumen mana yang lebih kokoh?",
  ],
  body: [
    "Kita harus membedakan secara tegas antara klaim dan bukti. Klaim tanpa bukti yang dapat diuji tidak bisa menjadi dasar keyakinan yang rasional.",
    "Lihatlah konsekuensi nyatanya. Dalam sejarah, pola yang sama terus berulang dan memberi kita pelajaran yang jelas tentang topik \"{topic}\".",
    "Penjelasan yang paling sederhana dan konsisten dengan pengamatan biasanya adalah penjelasan yang paling kuat.",
    "Lawan saya mengandalkan intuisi, sementara saya mengajak kita bertumpu pada penalaran yang dapat diperiksa siapa pun.",
    "Bahkan jika kita menerima sebagian premis lawan, kesimpulan akhirnya tetap tidak mengikuti secara logis.",
    "Inilah mengapa posisi saya bukan sekadar pendapat, melainkan kesimpulan yang lahir dari pertimbangan yang hati-hati.",
  ],
  end: [
    "Karena itu, saya yakin posisi saya adalah yang paling masuk akal.",
    "Dengan alasan-alasan ini, saya mengajak juri untuk menilai secara jernih.",
  ],
};

const EN = {
  opening: [
    "Thank you. I stand here to affirm one thing clearly: {stance}",
    "Ladies and gentlemen, let me open with a clear position: {stance}",
  ],
  rebuttal: [
    "{opp} has just offered an argument that sounds convincing, but it is fragile under scrutiny.",
    "I appreciate {opp}'s point, but there is a logical leap we need to address.",
  ],
  closing: [
    "Let us summarise what we have heard in this debate.",
    "At the end of this debate, the question is simple: which case is more solid?",
  ],
  body: [
    "We must clearly distinguish between claims and evidence. A claim without testable evidence cannot ground a rational belief.",
    "Look at the real-world consequences. History shows a recurring pattern that teaches us a clear lesson about \"{topic}\".",
    "The simplest explanation consistent with observation is usually the strongest one.",
    "My opponent leans on intuition, while I invite us to rely on reasoning anyone can verify.",
    "Even if we grant part of my opponent's premise, the final conclusion still does not follow.",
    "This is why my position is not mere opinion but a conclusion drawn from careful consideration.",
  ],
  end: [
    "For these reasons, I believe my position is the most reasonable one.",
    "With these reasons, I invite the judges to weigh the arguments clearly.",
  ],
};

export function mockDebaterStream(cfg: DebateConfig, step: ScheduleStep, turnIndex: number) {
  return async function* () {
    const t = cfg.language === "id" ? ID : EN;
    const me = cfg.debaters[step.side];
    const opp = cfg.debaters[step.side === 0 ? 1 : 0];
    const seed = turnIndex * 7 + step.side * 3;
    const fill = (s: string) =>
      s.replace("{stance}", me.stance).replace("{opp}", opp.name).replace("{topic}", cfg.topic);
    const body = [0, 1, 2].map((i) => fill(pick(t.body, seed + i * 2)));
    const text = [fill(pick(t[step.phase === "answer" ? "opening" : step.phase], seed)), body.slice(0, 2).join(" "), body[2] + " " + pick(t.end, seed)].join(
      "\n\n",
    );
    for (const word of text.split(/(\s+)/)) {
      await sleep(18 + Math.random() * 28);
      yield word;
    }
  };
}

export function mockJudgeStream(cfg: DebateConfig, seedText: string) {
  return async function* () {
    await sleep(450 + Math.random() * 900);
    const base = 64 + Math.random() * 20;
    const scores: Record<string, number> = {};
    for (const c of cfg.criteria) {
      scores[c.id] = Math.round(Math.max(0, Math.min(100, base + (Math.random() - 0.5) * 20)));
    }
    const comment =
      cfg.language === "id"
        ? `(Simulasi) Argumen ${seedText.length > 500 ? "cukup lengkap" : "ringkas"} dengan alur jelas; contoh bukti bisa diperdalam.`
        : `(Simulation) A ${seedText.length > 500 ? "thorough" : "concise"}, clear argument; concrete evidence could go deeper.`;
    yield JSON.stringify({ scores, comment });
  };
}
