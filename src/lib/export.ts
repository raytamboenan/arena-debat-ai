import { phaseLabel, sharedSources, timingSummary } from "./debate";
import { currentReview } from "./finalReview";
import { question, welcome } from "./qa";
import { fmt, roundScores, scoringProgress, sideStats, turnScore } from "./scoring";
import { participantSubtitle } from "./providers";
import { speechOf } from "./speech";
import type { Debate } from "./types";

function slug(s: string) {
  return (
    s
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/\s+/g, "-")
      .slice(0, 50) || "debat"
  );
}

export function download(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function toJSON(data: Debate | Debate[]) {
  const snapshot = (debate: Debate) => ({
    ...debate,
    finalReview: currentReview(debate) ? debate.finalReview : undefined,
  });
  return JSON.stringify(Array.isArray(data) ? data.map(snapshot) : snapshot(data), null, 2);
}

export function exportJSON(debate: Debate) {
  download(`${slug(debate.config.topic)}.json`, toJSON(debate), "application/json");
}

/** A plain voice track for TTS. No topic, labels, scores, judge comments or unspoken notes. */
export function toSpeechText(debate: Debate) {
  return debate.turns.filter((t) => t.status === "done")
    .map((t) => speechOf(t).content).filter(Boolean).join("\n\n");
}

function participantNotes({ config, turns }: Debate) {
  return turns.flatMap((turn, i) => {
    if (turn.status !== "done") return [];
    const { references } = speechOf(turn);
    if (!references) return [];
    const side = turn.side === 0 ? "A" : "B";
    return [`${i + 1}. ${phaseLabel(turn, config.language)} · ${side} — ${config.debaters[turn.side].name}\n${references}`];
  }).join("\n\n");
}

export function toReferenceText(debate: Debate) {
  const id = debate.config.language === "id";
  const shared = sharedSources(debate.config);
  const notes = participantNotes(debate);
  if (!shared && !notes) return "";
  return [
    debate.config.topic,
    shared && (id ? "Rujukan bersama dari pengguna" : "User-supplied source notes") + "\n" + shared,
    notes && (id ? "Referensi peserta per giliran" : "Participant references by turn") + "\n\n" + notes,
  ].filter(Boolean).join("\n\n");
}

// The video reader starts a new section at every "## ". Keep subheadings
// from an uploaded Markdown review inside the moderator's closing narration.
function moderatorMarkdown(text: string) {
  return text.replace(/^[ \t]*##[ \t]+(.+)$/gm, "**$1**");
}

export function toMarkdown(debate: Debate, version: "full" | "video" = "full") {
  const { config } = debate;
  const id = config.language === "id";
  const [a, b] = config.debaters;
  const sa = sideStats(debate, 0);
  const sb = sideStats(debate, 1);
  const progress = scoringProgress(debate);
  const review = currentReview(debate);
  const scoreLabel = progress.complete ? (id ? "Skor akhir" : "Final score") : (id ? "Skor sementara" : "Provisional score");
  const judgeName = (jid: string) => config.judges.find((j) => j.id === jid)?.name ?? jid;
  const modeLabel =
    config.mode === "qa" ? (id ? "Debat Tanya Jawab" : "Q&A Debate") : config.mode === "manual"
      ? id
        ? "Debat Manual (Copy-Paste Prompt)"
        : "Manual Debate (Copy-Paste Prompt)"
      : id
        ? "Debat Otomatis (Custom API)"
        : "Automated Debate (Custom API)";
  const lines: string[] = [];

  lines.push(`# ${config.topic}`, "");
  lines.push(
    `_${modeLabel} · ${timingSummary(config, config.language)} · ${new Date(debate.createdAt).toLocaleString(id ? "id-ID" : "en-US")}_`,
    "",
  );
  lines.push(`| | ${a.name} | ${b.name} |`, "|---|---|---|");
  lines.push(`| ${id ? "Posisi" : "Position"} | ${a.stance} | ${b.stance} |`);
  lines.push(`| AI | ${participantSubtitle(config.mode, a)} | ${participantSubtitle(config.mode, b)} |`);
  lines.push(`| **${scoreLabel}** | **${fmt(sa.total)}** | **${fmt(sb.total)}** |`, "");

  if (!progress.complete) {
    lines.push(`_${progress.received}/${progress.expected} ${id ? "penilaian lengkap" : "ratings complete"}_`, "");
  }

  lines.push(`## ${id ? "Skor per juri" : "Scores by judge"}`, "");
  lines.push(`| ${id ? "Juri" : "Judge"} | AI | ${a.name} | ${b.name} |`, "|---|---|---|---|");
  for (const j of config.judges) {
    lines.push(`| ${j.name} | ${participantSubtitle(config.mode, j)} | ${fmt(sa.perJudge[j.id])} | ${fmt(sb.perJudge[j.id])} |`);
  }
  lines.push("");

  lines.push(`## ${id ? `Skor per indikator (${config.criteria.length})` : `Scores by indicator (${config.criteria.length})`}`, "");
  lines.push(`| ${id ? "Indikator" : "Indicator"} | ${a.name} | ${b.name} |`, "|---|---|---|");
  for (const c of config.criteria) {
    lines.push(`| ${c.name} | ${fmt(sa.perCriterion[c.id])} | ${fmt(sb.perCriterion[c.id])} |`);
  }
  lines.push("");

  // Keep all source notes outside the transcript for existing Markdown readers.
  if (version === "full") {
    const sources = sharedSources(config);
    if (sources) {
      lines.push(`## ${id ? "Rujukan bersama dari pengguna" : "User-supplied source notes"}`, "");
      lines.push(...sources.split(/\r?\n/).map((line) => `> ${line}`), "");
    }
    const notes = participantNotes(debate);
    if (notes) {
      lines.push(`## ${id ? "Referensi peserta per giliran" : "Participant references by turn"}`, "");
      lines.push(...notes.split(/\r?\n/).map((line) => `> ${line}`), "");
    }
  }
  lines.push(`## ${id ? "Transkrip" : "Transcript"}`, "");
  const qa = config.mode === "qa";
  if (welcome(config)) lines.push(id ? "## Moderator · Pembukaan" : "## Moderator · Opening", "", moderatorMarkdown(welcome(config)), "");
  for (const [index, t] of debate.turns.entries()) {
    if (t.status !== "done") continue;
    if (qa && index % 4 === 0) {
      lines.push(`## Moderator · ${id ? "Babak" : "Round"} ${t.round}`, "", moderatorMarkdown(question(config, t.round)), "");
    }
    lines.push(`### ${phaseLabel(t, config.language)} — ${config.debaters[t.side].name} (${fmt(turnScore(t, config))})`, "");
    lines.push(speechOf(t).content, "");
    if (version === "video") continue;
    for (const j of t.judgements) {
      if (j.error) lines.push(`> **${judgeName(j.judgeId)}**: ⚠️ ${j.error}`);
      else lines.push(`> **${judgeName(j.judgeId)} — ${fmt(j.average)}**: ${j.comment}`);
      lines.push(">");
    }
    if (qa && index % 4 === 3) {
      const scores = roundScores(debate, t.round);
      if (scores) lines.push("", `**${id ? "Skor babak" : "Round score"} ${t.round}** · ${a.name} ${scores[0]} · ${b.name} ${scores[1]}`);
    }
    lines.push("");
  }
  if (review) {
    lines.push(
      `## ${id ? "Catatan Akhir Dewan Juri (Dibacakan Moderator)" : "Final Jury Review (Read by Moderator)"}`,
      "",
      moderatorMarkdown(review),
      "",
    );
  }
  return lines.join("\n");
}

export function exportMarkdown(debate: Debate) {
  download(`${slug(debate.config.topic)}.md`, toMarkdown(debate), "text/markdown");
}

export function exportScript(debate: Debate, format: "video" | "tts" | "references" | "review") {
  const name = slug(debate.config.topic);
  if (format === "review") {
    const review = currentReview(debate);
    if (review) download(`${name}-catatan-juri.txt`, review, "text/plain");
    return;
  }
  if (format === "video") return download(`${name}-video.md`, toMarkdown(debate, "video"), "text/markdown");
  if (format === "tts") return download(`${name}-tts.txt`, toSpeechText(debate), "text/plain");
  download(`${name}-referensi.txt`, toReferenceText(debate), "text/plain");
}
