"use client";

import { DEMO_ENDPOINT_ID } from "@/lib/providers";
import type { CustomEndpoint } from "@/lib/types";

interface Props {
  id: string;
  value: string | undefined;
  endpoints: CustomEndpoint[];
  onChange: (endpointId: string) => void;
  onOpenManage?: () => void;
}

export default function ModelPicker({ id, value, endpoints, onChange, onOpenManage }: Props) {
  const selected = endpoints.find((e) => e.id === value);
  const isDemo = value === DEMO_ENDPOINT_ID;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <select
        id={id}
        className="select"
        aria-label="Pilih Koneksi AI Kustom"
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="" disabled>
          {endpoints.length ? "— Pilih AI Kustom —" : "— Belum ada AI Kustom —"}
        </option>
        {endpoints.map((ep) => (
          <option key={ep.id} value={ep.id}>
            {ep.name} ({ep.model})
          </option>
        ))}
        <option value={DEMO_ENDPOINT_ID}>Simulasi Demo (tanpa API)</option>
      </select>
      <div className="model-picker__status">
        {selected ? (
          <>
            <span className="dot" style={{ background: "var(--ok)" }} />
            <span>
              Model <span className="mono">{selected.model}</span> siap digunakan
            </span>
          </>
        ) : isDemo ? (
          <>
            <span className="dot" style={{ background: "var(--gold)" }} />
            <span>Mode simulasi — teks & skor contoh tanpa memanggil API</span>
          </>
        ) : (
          <>
            <span className="dot" style={{ background: "var(--danger)" }} />
            <span>
              Pilih AI kustom atau{" "}
              {onOpenManage ? (
                <button
                  type="button"
                  onClick={onOpenManage}
                  style={{
                    background: "none",
                    border: 0,
                    padding: 0,
                    color: "var(--gold)",
                    textDecoration: "underline",
                    cursor: "pointer",
                  }}
                >
                  tambah AI baru
                </button>
              ) : (
                "tambah di Pengaturan"
              )}
            </span>
          </>
        )}
      </div>
    </div>
  );
}
