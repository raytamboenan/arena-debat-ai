"use client";

import CustomAIManager from "@/components/CustomAIManager";
import { useEndpoints } from "@/lib/useKeyStatus";

export default function SettingsPage() {
  const ai = useEndpoints();

  return (
    <>
      <section className="hero">
        <div>
          <div className="eyebrow">Kelola AI Kustom</div>
          <h1 className="display" style={{ fontSize: "clamp(30px, 4vw, 44px)" }}>
            Koneksi API & Antrian Otomatis
          </h1>
          <p className="lede">
            Tidak ada daftar merek AI yang dikunci. Daftarkan sendiri AI apa pun yang kamu punya — dilengkapi sistem{" "}
            <b>antrian otomatis per API key</b> (default <b>12 req/menit</b> & <b>2 request aktif bersamaan</b>) agar semua
            debater dan juri saling bergiliran tanpa menyebabkan error.
          </p>
        </div>
      </section>

      <div className="settings-grid">
        <section className="card card__body">
          <CustomAIManager endpoints={ai.endpoints} onUpsert={ai.upsert} onRemove={ai.remove} />
        </section>

        <aside className="card card__body prose">
          <h2 className="h3" style={{ marginBottom: 12 }}>
            Cara Kerja Antrian Per API Key
          </h2>
          <p>
            Jika kamu membeli <b>1 API key</b> (misalnya paket Unlimited dengan batas <code>12 request/menit</code> dan{" "}
            <code>2 request aktif bersamaan</code>) lalu mendaftarkan beberapa model berbeda untuk Debater A, Debater B, dan 5
            Juri menggunakan key yang sama:
          </p>
          <p>
            <b>1. Digabung Otomatis per Key</b> — sistem mengenali semua AI yang memakai API key yang sama ke dalam satu antrian
            bersama.
          </p>
          <p>
            <b>2. Giliran Aktif & Kuota Menit</b> — maksimal hanya <code>2</code> koneksi streaming/penilaian yang berjalan
            bersamaan, dan maksimal <code>12</code> request dalam jendela 1 menit. Sisanya otomatis mengantre dan dieksekusi
            begitu slot terbuka.
          </p>
          <p>
            <b>3. Pemulihan Otomatis (Anti-429)</b> — bila server penyedia API sempat mengembalikan respons{" "}
            <code>429 Too Many Requests</code>, request tidak langsung gagal melainkan otomatis menunggu jeda{" "}
            <code>Retry-After</code> lalu masuk kembali ke antrian.
          </p>
          <hr className="divider" />
          <h2 className="h3" style={{ marginBottom: 10 }}>
            Format Protokol
          </h2>
          <p>
            Pilih <b>OpenAI-Compatible</b> untuk mayoritas layanan API multi-model (cukup masukkan Base URL berakhiran{" "}
            <code>/v1</code>, kode model, dan API key), atau gunakan format native <b>Google Gemini REST</b> /{" "}
            <b>Anthropic Messages</b>.
          </p>
        </aside>
      </div>
    </>
  );
}
