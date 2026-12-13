import { phaseLabel, sharedSources, timingSummary } from "./debate";
import { fmt, scoringProgress, sideStats, turnScore } from "./scoring";
import { participantSubtitle } from "./providers";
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

export function exportJSON(debate: Debate) {
  download(`${slug(debate.config.topic)}.json`, JSON.stringify(debate, null, 2), "application/json");
}

export function toMarkdown(debate: Debate) {
  const { config } = debate;
  const id = config.language === "id";
  const [a, b] = config.debaters;
  const sa = sideStats(debate, 0);
  const sb = sideStats(debate, 1);
  const progress = scoringProgress(debate);
  const scoreLabel = progress.complete ? (id ? "Skor akhir" : "Final score") : (id ? "Skor sementara" : "Provisional score");
  const judgeName = (jid: string) => config.judges.find((j) => j.id === jid)?.name ?? jid;
  const modeLabel =
    config.mode === "manual"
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

  const sources = sharedSources(config);
  if (sources) {
    lines.push(`## ${id ? "Rujukan bersama dari pengguna" : "User-supplied source notes"}`, "");
    lines.push(...sources.split(/\r?\n/).map((line) => `> ${line}`), "");
  }
  lines.push(`## ${id ? "Transkrip" : "Transcript"}`, "");
  for (const t of debate.turns) {
    if (t.status !== "done") continue;
    lines.push(`### ${phaseLabel(t, config.language)} — ${config.debaters[t.side].name} (${fmt(turnScore(t, config))})`, "");
    lines.push(t.content.trim(), "");
    for (const j of t.judgements) {
      if (j.error) lines.push(`> **${judgeName(j.judgeId)}**: ⚠️ ${j.error}`);
      else lines.push(`> **${judgeName(j.judgeId)} — ${fmt(j.average)}**: ${j.comment}`);
      lines.push(">");
    }
    lines.push("");
  }
  return lines.join("\n");
}

export function exportMarkdown(debate: Debate) {
  download(`${slug(debate.config.topic)}.md`, toMarkdown(debate), "text/markdown");
}
