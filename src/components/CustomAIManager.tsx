"use client";

import { useState } from "react";
import { IconBolt, IconCheck, IconEdit, IconPlus, IconTrash } from "@/components/icons";
import { testCustomEndpoint } from "@/lib/clientLlm";
import { uid } from "@/lib/debate";
import { API_FORMATS, FORMAT_MAP } from "@/lib/providers";
import { DEFAULT_MAX_CONCURRENT, DEFAULT_MAX_PER_MINUTE } from "@/lib/rateLimitQueue";
import type { ApiFormat, CustomEndpoint } from "@/lib/types";

interface Props {
  endpoints: CustomEndpoint[];
  onUpsert: (ep: CustomEndpoint) => void;
  onRemove: (id: string) => void;
  compact?: boolean;
}

type DraftForm = Omit<CustomEndpoint, "id"> & { id?: string };

function emptyForm(): DraftForm {
  return {
    name: "",
    format: "openai",
    baseUrl: "",
    model: "",
    apiKey: "",
    maxConcurrent: DEFAULT_MAX_CONCURRENT,
    maxPerMinute: DEFAULT_MAX_PER_MINUTE,
  };
}

function formatLimitBadge(ep: CustomEndpoint): string {
  const c = ep.maxConcurrent ?? DEFAULT_MAX_CONCURRENT;
  const r = ep.maxPerMinute ?? DEFAULT_MAX_PER_MINUTE;
  if (c <= 0 && r <= 0) return "Antrian: Tanpa batas";
  const parts: string[] = [];
  if (c > 0) parts.push(`${c} aktif`);
  if (r > 0) parts.push(`${r}/mnt`);
  return `Antrian: ${parts.join(" · ")}`;
}

export default function CustomAIManager({ endpoints, onUpsert, onRemove, compact = false }: Props) {
  const [editing, setEditing] = useState<DraftForm | null>(endpoints.length === 0 ? emptyForm() : null);
  const [testing, setTesting] = useState(false);
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [formErr, setFormErr] = useState("");

  const openNew = () => {
    setFormErr("");
    setTestMsg(null);
    setEditing(emptyForm());
  };

  const openEdit = (ep: CustomEndpoint) => {
    setFormErr("");
    setTestMsg(null);
    setEditing({
      ...ep,
      maxConcurrent: ep.maxConcurrent ?? DEFAULT_MAX_CONCURRENT,
      maxPerMinute: ep.maxPerMinute ?? DEFAULT_MAX_PER_MINUTE,
    });
  };

  const onFormatChange = (fmt: Exclude<ApiFormat, "mock">) => {
    if (!editing) return;
    const prevDefault = FORMAT_MAP[editing.format].defaultBaseUrl;
    const nextDefault = FORMAT_MAP[fmt].defaultBaseUrl;
    const shouldSwapUrl = !editing.baseUrl.trim() || editing.baseUrl.trim() === prevDefault;
    setEditing({
      ...editing,
      format: fmt,
      baseUrl: shouldSwapUrl ? nextDefault : editing.baseUrl,
    });
  };

  // Auto-inherit per-key limits if user pastes an API key already configured on another Custom AI
  const onApiKeyChange = (val: string) => {
    if (!editing) return;
    const match = val.trim() ? endpoints.find((e) => e.apiKey.trim() === val.trim()) : undefined;
    setEditing({
      ...editing,
      apiKey: val,
      maxConcurrent: match ? (match.maxConcurrent ?? DEFAULT_MAX_CONCURRENT) : editing.maxConcurrent,
      maxPerMinute: match ? (match.maxPerMinute ?? DEFAULT_MAX_PER_MINUTE) : editing.maxPerMinute,
    });
  };

  const validate = (f: DraftForm): CustomEndpoint | null => {
    const baseUrl = f.baseUrl.trim() || FORMAT_MAP[f.format].defaultBaseUrl;
    if (!f.name.trim()) {
      setFormErr("Nama AI wajib diisi (bebas, mis. 'AI Utama Saya').");
      return null;
    }
    if (!baseUrl) {
      setFormErr("Base URL endpoint API wajib diisi.");
      return null;
    }
    if (!f.model.trim()) {
      setFormErr("Model ID wajib diisi sesuai AI yang kamu gunakan.");
      return null;
    }
    const maxConcurrent = Math.max(0, Math.floor(Number(f.maxConcurrent ?? DEFAULT_MAX_CONCURRENT) || 0));
    const maxPerMinute = Math.max(0, Math.floor(Number(f.maxPerMinute ?? DEFAULT_MAX_PER_MINUTE) || 0));
    return {
      id: f.id || uid("ai_"),
      name: f.name.trim(),
      format: f.format,
      baseUrl,
      model: f.model.trim(),
      apiKey: f.apiKey.trim(),
      maxConcurrent,
      maxPerMinute,
    };
  };

  const saveForm = () => {
    if (!editing) return;
    setFormErr("");
    const valid = validate(editing);
    if (!valid) return;
    onUpsert(valid);
    setEditing(null);
    setTestMsg(null);
  };

  const testConnection = async () => {
    if (!editing || testing) return;
    setFormErr("");
    setTestMsg(null);
    const valid = validate(editing);
    if (!valid) return;
    setTesting(true);
    try {
      const j = await testCustomEndpoint(valid);
      if (j.ok) {
        setTestMsg({ ok: true, text: `Terhubung (${j.latencyMs} ms) — balasan: "${j.reply}"` });
      } else {
        setTestMsg({ ok: false, text: j.error || "Gagal terhubung ke endpoint." });
      }
    } catch (e) {
      setTestMsg({ ok: false, text: (e as Error).message });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div>
          <h3 className="h3">Daftar AI Kustom ({endpoints.length})</h3>
          {!compact && (
            <p className="hint" style={{ margin: "4px 0 0" }}>
              Tambahkan bebas AI apa pun yang kamu punya — beberapa model yang memakai API key sama otomatis berbagi antrian
              agar tidak melebihi batas request.
            </p>
          )}
        </div>
        {!editing && (
          <button id="btn-new-ai" type="button" className="btn btn--sm" onClick={openNew}>
            <IconPlus size={14} /> Tambah AI Kustom
          </button>
        )}
      </div>

      {endpoints.length > 0 && (
        <div className="endpoint-list">
          {endpoints.map((ep, idx) => (
            <div key={ep.id} className="endpoint-item">
              <div style={{ minWidth: 0 }}>
                <div className="row" style={{ gap: 8 }}>
                  <b>{ep.name}</b>
                  <span className="tag mono">{ep.model}</span>
                  <span className="tag">{FORMAT_MAP[ep.format]?.label.split(" ")[0] ?? ep.format}</span>
                  <span className="tag tag--gold">{formatLimitBadge(ep)}</span>
                  {ep.apiKey ? <span className="tag tag--ok">API Key terisi</span> : <span className="tag">Tanpa Key</span>}
                </div>
                <div className="faint mono" style={{ fontSize: 12, marginTop: 4, overflowWrap: "anywhere" }}>
                  {ep.baseUrl}
                </div>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <button
                  id={`edit-ai-${idx}`}
                  type="button"
                  className="btn btn--sm btn--ghost"
                  onClick={() => openEdit(ep)}
                >
                  <IconEdit size={14} /> Edit
                </button>
                <button
                  id={`del-ai-${idx}`}
                  type="button"
                  className="btn btn--ghost btn--icon btn--danger"
                  aria-label={`Hapus ${ep.name}`}
                  onClick={() => onRemove(ep.id)}
                >
                  <IconTrash size={15} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {!endpoints.length && !editing && (
        <div className="card empty" style={{ padding: "28px 20px" }}>
          <p className="muted" style={{ margin: 0 }}>
            Belum ada koneksi AI kustom. Klik <b>Tambah AI Kustom</b> untuk mendaftarkan API AI milikmu.
          </p>
          <button id="btn-empty-new-ai" type="button" className="btn" onClick={openNew}>
            <IconPlus size={14} /> Tambah AI Kustom
          </button>
        </div>
      )}

      {editing && (
        <div className="endpoint-form">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <b>{editing.id ? "Edit AI Kustom" : "Tambah AI Kustom Baru"}</b>
            {endpoints.length > 0 && (
              <button type="button" className="btn btn--sm btn--ghost" onClick={() => setEditing(null)}>
                Batal
              </button>
            )}
          </div>

          <div className="grid-2">
            <div className="field">
              <label htmlFor="ai-name">Nama tampilan AI (bebas)</label>
              <input
                id="ai-name"
                className="input"
                placeholder="Contoh: AI 1 / Model Utama / Server Lokal"
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              />
            </div>

            <div className="field">
              <label htmlFor="ai-format">Format protokol endpoint</label>
              <select
                id="ai-format"
                className="select"
                value={editing.format}
                onChange={(e) => onFormatChange(e.target.value as Exclude<ApiFormat, "mock">)}
              >
                {API_FORMATS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid-2">
            <div className="field">
              <label htmlFor="ai-baseurl">Base URL Endpoint API</label>
              <input
                id="ai-baseurl"
                className="input mono"
                style={{ fontSize: 13 }}
                placeholder={FORMAT_MAP[editing.format].urlPlaceholder}
                value={editing.baseUrl}
                onChange={(e) => setEditing({ ...editing, baseUrl: e.target.value })}
              />
              <span className="hint">{FORMAT_MAP[editing.format].hint}</span>
            </div>

            <div className="field">
              <label htmlFor="ai-model">Model ID (sesuai penyedia API-mu)</label>
              <input
                id="ai-model"
                className="input mono"
                style={{ fontSize: 13 }}
                placeholder="Ketik ID model, mis. nama-model-v1"
                value={editing.model}
                onChange={(e) => setEditing({ ...editing, model: e.target.value })}
              />
              <span className="hint">Bebas ketik kode model apa pun yang didukung endpoint di atas.</span>
            </div>
          </div>

          <div className="field">
            <label htmlFor="ai-key">API Key (kosongkan jika server lokal tanpa autentikasi)</label>
            <input
              id="ai-key"
              type="password"
              className="input mono"
              style={{ fontSize: 13 }}
              autoComplete="off"
              spellCheck={false}
              placeholder="Tempel API key milikmu di sini…"
              value={editing.apiKey}
              onChange={(e) => onApiKeyChange(e.target.value)}
            />
          </div>

          <div className="grid-2">
            <div className="field">
              <label htmlFor="ai-rpm">Batas Request / Menit per Key (0 = tanpa batas)</label>
              <input
                id="ai-rpm"
                type="number"
                min={0}
                max={10000}
                className="input mono"
                style={{ fontSize: 13 }}
                value={editing.maxPerMinute ?? DEFAULT_MAX_PER_MINUTE}
                onChange={(e) =>
                  setEditing({ ...editing, maxPerMinute: Math.max(0, parseInt(e.target.value || "0", 10) || 0) })
                }
              />
              <span className="hint">Default 12 req/menit (cocok untuk ZytroAPI). Sisanya otomatis masuk antrian.</span>
            </div>

            <div className="field">
              <label htmlFor="ai-conc">Maks. Request Aktif Bersamaan per Key (0 = tanpa batas)</label>
              <input
                id="ai-conc"
                type="number"
                min={0}
                max={500}
                className="input mono"
                style={{ fontSize: 13 }}
                value={editing.maxConcurrent ?? DEFAULT_MAX_CONCURRENT}
                onChange={(e) =>
                  setEditing({ ...editing, maxConcurrent: Math.max(0, parseInt(e.target.value || "0", 10) || 0) })
                }
              />
              <span className="hint">Default 2 request aktif bersamaan per API key.</span>
            </div>
          </div>

          {formErr && <div className="turn__error" style={{ marginTop: 0 }}>{formErr}</div>}
          {testMsg && (
            <div
              className={testMsg.ok ? "tag tag--ok" : "turn__error"}
              style={{ padding: "9px 12px", fontSize: 13, marginTop: 0, whiteSpace: "normal" }}
            >
              {testMsg.ok ? "✓ " : "⚠ "}
              {testMsg.text}
            </div>
          )}

          <div className="row">
            <button id="btn-save-ai" type="button" className="btn btn--primary" style={{ padding: "10px 20px" }} onClick={saveForm}>
              <IconCheck size={15} /> Simpan AI
            </button>
            <button id="btn-test-ai" type="button" className="btn" onClick={testConnection} disabled={testing}>
              {testing ? <span className="spinner" /> : <IconBolt size={14} />} {testing ? "Menguji…" : "Tes Koneksi"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
