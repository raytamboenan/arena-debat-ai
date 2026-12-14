"use client";

import { IconTrophy } from "@/components/icons";
import { currentReview } from "@/lib/finalReview";
import { fmt, scoringProgress, sideStats } from "@/lib/scoring";
import { participantSubtitle } from "@/lib/providers";
import type { Debate } from "@/lib/types";

export default function Scoreboard({ debate }: { debate: Debate }) {
  const { config } = debate;
  const [a, b] = config.debaters;
  const sa = sideStats(debate, 0);
  const sb = sideStats(debate, 1);
  const hasScores = Number.isFinite(sa.total) || Number.isFinite(sb.total);
  const ta = Number.isFinite(sa.total) ? sa.total : 0;
  const tb = Number.isFinite(sb.total) ? sb.total : 0;
  const share = hasScores && ta + tb > 0 ? (ta / (ta + tb)) * 100 : 50;
  const progress = scoringProgress(debate);
  const finished = progress.complete && Number.isFinite(sa.total) && Number.isFinite(sb.total);
  const diff = Math.abs(ta - tb);
  const winner = ta === tb ? null : ta > tb ? a : b;

  const cls = (x: number, y: number, side: "a" | "b") =>
    Number.isFinite(x) && Number.isFinite(y) && x !== y && (side === "a" ? x > y : y > x) ? `win-${side}` : "";

  return (
    <aside id="debate-scoreboard" className="scoreboard" aria-label="Papan skor">
      <section className="card sb-main">
        <div className="row score-heading" role="status">
          <span className="eyebrow">{finished ? "Skor Akhir" : "Skor Sementara"}</span>
          <span className={finished ? "tag tag--ok" : "tag tag--gold"}>
            {progress.received}/{progress.expected} penilaian
          </span>
        </div>
        <div className="sb-sides">
          <div className="sb-side">
            <span className="sb-side__name">{a.name}</span>
            <span className="sb-score sb-score--a" id="score-a">
              {fmt(sa.total)}
            </span>
          </div>
          <span className="sb-vs">vs</span>
          <div className="sb-side sb-side--b">
            <span className="sb-side__name">{b.name}</span>
            <span className="sb-score sb-score--b" id="score-b">
              {fmt(sb.total)}
            </span>
          </div>
        </div>
        <div className="tug" aria-hidden>
          <span className="tug__a" style={{ flexBasis: `${share}%` }} />
          <span className="tug__b" style={{ flexBasis: `${100 - share}%` }} />
        </div>
        {!finished && (
          <p className="score-info">
            {config.mode === "manual" && debate.turns.length < progress.totalTurns
              ? "Penilaian dibuka setelah kedua peserta menyampaikan penutup. Setiap juri menilai semua giliran sekaligus."
              : `${progress.completeTurns} dari ${progress.totalTurns} giliran sudah dinilai semua juri. Hanya giliran lengkap yang dihitung.`}
          </p>
        )}
        {finished && (
          <div className="winner" id="winner-banner">
            <IconTrophy size={18} style={{ color: "var(--gold)" }} />
            {winner ? (
              <span>
                <b>{winner.name}</b> unggul dengan selisih <span className="mono">{fmt(diff)}</span> poin.
              </span>
            ) : (
              <span>
                <b>Seri!</b> Kedua pihak memperoleh skor yang sama.
              </span>
            )}
          </div>
        )}
        {finished && (
          <a className="btn btn--sm review-link" href="#final-review">
            {currentReview(debate) ? "Baca catatan akhir juri" : "Buat catatan akhir juri"}
          </a>
        )}
      </section>

      {config.judges.length > 0 && (
        <section className="card card__body">
          <table className="sb-table">
            <thead>
              <tr>
                <th>Juri</th>
                <th>{a.name}</th>
                <th>{b.name}</th>
              </tr>
            </thead>
            <tbody>
              {config.judges.map((j) => (
                <tr key={j.id}>
                  <td>
                    {j.name}
                    <span className="sub">{participantSubtitle(config.mode, j)}</span>
                  </td>
                  <td className={cls(sa.perJudge[j.id], sb.perJudge[j.id], "a")}>{fmt(sa.perJudge[j.id])}</td>
                  <td className={cls(sa.perJudge[j.id], sb.perJudge[j.id], "b")}>{fmt(sb.perJudge[j.id])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {hasScores && (
        <section className="card card__body">
          <div className="eyebrow" style={{ marginBottom: 14 }}>
            Per indikator ({config.criteria.length})
          </div>
          <div className="crit-compare">
            {config.criteria.map((c) => {
              const va = sa.perCriterion[c.id];
              const vb = sb.perCriterion[c.id];
              return (
                <div key={c.id} className="crit-compare__row" title={c.description}>
                  <div className="hbar hbar--a">
                    <span>{fmt(va)}</span>
                    <span className="hbar__track">
                      <i style={{ width: `${Number.isFinite(va) ? va : 0}%` }} />
                    </span>
                  </div>
                  <span>{c.name}</span>
                  <div className="hbar hbar--b">
                    <span className="hbar__track">
                      <i style={{ width: `${Number.isFinite(vb) ? vb : 0}%` }} />
                    </span>
                    <span>{fmt(vb)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </aside>
  );
}
