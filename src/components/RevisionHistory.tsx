import { fmt } from "@/lib/scoring";
import type { DebateConfig, JudgeScore, Turn } from "@/lib/types";

function VoteSnapshot({ config, vote }: { config: DebateConfig; vote: JudgeScore }) {
  const judge = config.judges.find((j) => j.id === vote.judgeId);
  return (
    <div className="revision-vote">
      <strong>{judge?.name ?? vote.judgeId} · {vote.error ? "Belum valid" : fmt(vote.average)}</strong>
      <div className="revision-values">
        {config.criteria.map((c) => (
          <span key={c.id}>{c.name} <b>{fmt(vote.scores[c.id])}</b></span>
        ))}
      </div>
      {vote.comment && <p>{vote.comment}</p>}
    </div>
  );
}

export default function RevisionHistory({ turn, config }: { turn: Turn; config: DebateConfig }) {
  const revisions = turn.revisions ?? [];
  if (!revisions.length) return null;

  // The next argument snapshot holds the text after the previous edit. Store each speech only once.
  const items = [];
  let nextText = turn.content;
  for (let i = revisions.length - 1; i >= 0; i--) {
    const entry = revisions[i];
    const currentText = nextText;
    if (entry.kind === "argument") nextText = entry.content;
    const date = new Date(entry.at);
    items.push(
      <li key={i}>
        <div className="row revision-meta">
          <b>{entry.kind === "argument" ? "Argumen diubah" : "Penilaian diubah"}</b>
          <time>{date.toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "medium" })}</time>
        </div>
        {entry.kind === "argument" ? (
          <>
            <p className="revision-label">Sebelum</p>
            <p>{entry.content}</p>
            <p className="revision-label">Sesudah</p>
            <p>{currentText}</p>
            {entry.judgements.length > 0 && <p className="revision-label">Penilaian lama yang diarsipkan</p>}
            {entry.judgements.map((j) => <VoteSnapshot key={j.judgeId} config={config} vote={j} />)}
          </>
        ) : (
          <>
            <p className="revision-label">Sebelum</p>
            <VoteSnapshot config={config} vote={entry.before} />
            <p className="revision-label">Sesudah</p>
            <VoteSnapshot config={config} vote={entry.after} />
          </>
        )}
      </li>
    );
  }

  return (
    <details className="revision-history">
      <summary>Riwayat revisi ({revisions.length})</summary>
      <ol>{items}</ol>
    </details>
  );
}
