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
            Koneksi API AI milikmu
          </h1>
          <p className="lede">
            Tidak ada daftar merek AI yang dikunci. Daftarkan sendiri AI apa pun yang kamu punya beserta URL endpoint, kode
            model, dan API key-nya untuk dipakai pada <b>Debat Otomatis</b>.
          </p>
        </div>
      </section>

      <div className="settings-grid">
        <section className="card card__body">
          <CustomAIManager endpoints={ai.endpoints} onUpsert={ai.upsert} onRemove={ai.remove} />
        </section>

        <aside className="card card__body prose">
          <h2 className="h3" style={{ marginBottom: 12 }}>
            Panduan Format Endpoint
          </h2>
          <p>
            Pilih salah satu dari 3 protokol teknis sesuai dokumentasi API AI yang kamu miliki:
          </p>
          <p>
            <b>1. OpenAI-Compatible</b> — format paling umum yang dipakai mayoritas penyedia API cloud, gateway multi-model,
            maupun server model lokal. Cukup isi Base URL (biasanya berakhiran <code>/v1</code>), ID model, dan API key.
          </p>
          <p>
            <b>2. Google Gemini REST</b> — untuk API key dari Google AI Studio (Base URL default sudah terisi otomatis, cukup
            masukkan kode model dan key).
          </p>
          <p>
            <b>3. Anthropic Messages</b> — untuk endpoint berformat <code>/v1/messages</code> dengan autentikasi{" "}
            <code>x-api-key</code>.
          </p>
          <p>
            Gunakan tombol <b>Tes Koneksi</b> sebelum menyimpan untuk memastikan URL, ID model, dan API key sudah merespons
            dengan benar. Bila tidak ingin memakai API sama sekali, gunakan <b>Debat Manual (Copy-Paste Prompt)</b> di halaman
            awal.
          </p>
        </aside>
      </div>
    </>
  );
}
