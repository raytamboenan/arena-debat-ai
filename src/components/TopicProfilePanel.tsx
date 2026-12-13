"use client";

import { IconCheck, IconPlus, IconSpark } from "@/components/icons";
import type { CustomEndpoint } from "@/lib/types";
import type { useTopicProfiles } from "@/lib/useTopicProfiles";

interface Props {
  assistant: ReturnType<typeof useTopicProfiles>;
  endpoints: CustomEndpoint[];
  hasTopic: boolean;
  onManage: () => void;
}

export default function TopicProfilePanel({ assistant, endpoints, hasTopic, onManage }: Props) {
  const { state, endpoint, busy, fill, reset, select, undo } = assistant;
  if (!endpoint) {
    return (
      <div className="profile-fill profile-fill--empty">
        <span>Tambahkan AI kustom untuk mengisi posisi dan persona kedua pihak.</span>
        <button type="button" className="btn btn--sm" id="profile-add-ai" onClick={onManage}>
          <IconPlus size={14} /> Tambah AI
        </button>
      </div>
    );
  }

  return (
    <div className="profile-fill">
      <div className="profile-fill__controls">
        <label htmlFor="profile-ai">Posisi &amp; persona A/B</label>
        <select
          className="select"
          id="profile-ai"
          value={endpoint.id}
          onChange={(e) => select(e.target.value)}
          aria-label="AI pengisi posisi dan persona kedua pihak"
          aria-describedby="profile-status"
        >
          {endpoints.map((ep) => (
            <option key={ep.id} value={ep.id}>{ep.name} ({ep.model})</option>
          ))}
        </select>
        {busy ? (
          <button type="button" id="profile-cancel" className="btn btn--sm" onClick={reset}>Batalkan</button>
        ) : (
          <button
            type="button"
            id="profile-fill"
            className="btn btn--sm profile-fill__action"
            disabled={!hasTopic}
            aria-describedby="profile-status"
            onClick={fill}
          >
            <IconSpark size={15} /> Isi dengan AI
          </button>
        )}
      </div>
      <div id="profile-status" role="status" aria-live="polite" className="profile-fill__status">
        {busy && (
          <>
            <span className="spinner" />
            {state.status === "queued" ? "Menunggu giliran API…" : "Menyusun posisi dan gaya bicara kedua pihak…"}
          </>
        )}
        {state.status === "success" && (
          <>
            <IconCheck size={15} />
            <span>Profil siap. Periksa kecocokannya dengan nama peserta di bawah.</span>
            <button type="button" id="profile-undo" className="btn btn--sm" onClick={undo}>Urungkan</button>
          </>
        )}
        {state.status === "error" && <span className="profile-fill__error">{state.message} Isian sebelumnya tetap tersimpan.</span>}
        {state.status === "idle" && (
          hasTopic ? "Satu klik mengirim topik ke API dan mengisi empat kolom. Hasil bisa diedit atau diurungkan."
            : "Tulis atau pilih topik terlebih dahulu."
        )}
      </div>
    </div>
  );
}
