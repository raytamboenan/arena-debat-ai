"use client";

import { IconDownload } from "@/components/icons";
import { exportScript, toReferenceText, toSpeechText } from "@/lib/export";
import { currentReview } from "@/lib/finalReview";
import type { Debate } from "@/lib/types";

export default function ScriptDownloads({ debate }: { debate: Debate }) {
  const script = toSpeechText(debate);
  if (!script) return null;
  const hasReferences = Boolean(toReferenceText(debate));
  const review = currentReview(debate);
  return (
    <details className="script-downloads">
      <summary><IconDownload size={15} /> Naskah video &amp; referensi</summary>
      <div className="script-downloads__body">
        <button type="button" className="btn btn--sm" onClick={() => exportScript(debate, "video")}>
          Video (.md)
        </button>
        <span>
          Naskah ringkas dengan skor tiap giliran.{" "}
          {review ? "Catatan akhir moderator sudah disertakan." : "Simpan catatan akhir agar narasi moderator ikut diunduh."}
        </span>
        <button type="button" className="btn btn--sm" onClick={() => exportScript(debate, "tts")}>
          Suara (.txt)
        </button>
        <span>Hanya ucapan peserta, berurutan dan siap untuk text-to-speech.</span>
        {review && (
          <>
            <button type="button" className="btn btn--sm" onClick={() => exportScript(debate, "review")}>
              Catatan juri (.txt)
            </button>
            <span>Narasi penutup untuk kedua peserta, terpisah dari suara debat.</span>
          </>
        )}
        <button
          type="button"
          className="btn btn--sm"
          disabled={!hasReferences}
          onClick={() => exportScript(debate, "references")}
        >
          Referensi (.txt)
        </button>
        <span>{hasReferences ? "Rujukan bersama dan sumber per giliran untuk editor." : "Belum ada referensi."}</span>
      </div>
      <p className="hint">Untuk membuat video lengkap, gunakan Markdown di arena atau MD di riwayat agar nilai setiap juri per giliran ikut diunduh.</p>
    </details>
  );
}
