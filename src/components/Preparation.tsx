"use client";

import { useState } from "react";
import { completeClientChat, resolveClientEndpoint } from "@/lib/clientLlm";
import { preparationPrompt, parseModerator } from "@/lib/preparation";
import { copyToClipboard } from "./ManualWorkbench";
import type { DebateConfig, CustomEndpoint } from "@/lib/types";

export default function Preparation({cfg, endpoints, set}: {
  cfg: DebateConfig; endpoints: CustomEndpoint[]; set: (patch: Partial<DebateConfig>) => void;
}) {
  const [host, setHost] = useState(false);
  const [model, setModel] = useState("");
  const [raw, setRaw] = useState("");
  const [message, notify] = useState("");
  const [busy, setBusy] = useState(false);
  const request = preparationPrompt(cfg, host);
  const prompt = request.system + "\n\n" + request.prompt;
  const ready = !!cfg.topic.trim();
  async function generate() {
    setBusy(true);
    notify("");
    try {
      const endpoint = resolveClientEndpoint(model, endpoints);
      const answer = await completeClientChat({ ...request, endpoint, json: host, temperature: 0.2, retryOnBusy: false });
      setRaw(answer);
      notify("Periksa isi dan sumber sebelum menerapkan.");
    } catch (e) { notify((e as Error).message); }
    finally { setBusy(false); }
  }
  function apply() {
    try {
      set(host ? parseModerator(cfg, raw) : {sources: {topic: cfg.topic.trim(), text: raw.trim()}});
      setRaw("");
      notify(host ? "Naskah moderator diterapkan." : "Riset diterapkan sebagai rujukan bersama.");
    } catch (e) { notify((e as Error).message); }
  }
  const intro = cfg.moderator;
  return (
    <details className="field" style={{ marginTop: 16 }}>
      <summary className="label" style={{ cursor: "pointer" }}>Riset &amp; naskah moderator</summary>
      <p className="hint">Isi topik dan posisi terlebih dahulu. Untuk riset, gunakan AI dengan pencarian web dan periksa sumber asli. Arena tidak membuka tautan. Terapkan riset sebelum membuat naskah moderator.</p>
      <div className="row">
        {[false,true].map(h => <button type="button" key={String(h)} disabled={busy || !!raw.trim()}
          className={host === h ? "btn btn--primary" : "btn"} onClick={() => {setHost(h); notify("");}}>
          {h ? "2. Moderator" : "1. Riset"}</button>)}
      </div>
      <textarea aria-label="Prompt persiapan" className="textarea" readOnly rows={5} value={prompt}/>
      <button type="button" className="btn" disabled={!ready} onClick={async () => notify(await copyToClipboard(prompt) ? "Prompt tersalin." : "Salin teks prompt secara manual.")}>
        Salin prompt {host ? "moderator" : "riset"}
      </button>
      {!!endpoints.length && <div className="row">
        <select className="select" aria-label="AI persiapan" value={model} disabled={busy} onChange={e=>setModel(e.target.value)}>
          <option value="">Pilih API (opsional)</option>
          {endpoints.map(ep=><option key={ep.id} value={ep.id}>{ep.name} · {ep.model}</option>)}
        </select>
        <button type="button" className="btn" disabled={!ready || !model || busy || !!raw.trim()} onClick={generate}>
          {busy ? "Memproses…" : "Kirim prompt ke API · memakai kuota"}
        </button>
      </div>}
      <textarea aria-label="Hasil persiapan" className="textarea" rows={5} value={raw} disabled={busy} onChange={e=>{setRaw(e.target.value); notify("");}}
        placeholder={host ? "Tempel JSON moderator…" : "Tempel dan periksa hasil riset…"}/>
      <span className="hint">{host ? "Penerapan mengganti pembukaan dan pertanyaan moderator yang aktif." : "Penerapan mengganti rujukan bersama."} Terapkan atau kosongkan hasil untuk berpindah tahap.</span>
      <button type="button" className="btn" disabled={!ready || !raw.trim() || busy} onClick={apply}>
        Terapkan {host ? "naskah moderator" : "riset"}
      </button>
      <span role="status" className="hint">{message}</span>
      {intro && intro.topic === cfg.topic.trim() && intro.language === cfg.language &&
        <label className="field">Pembukaan moderator<textarea className="textarea" rows={4} value={intro.text}
          onChange={e=>set({moderator: {...intro, text: e.target.value}})}/></label>}
    </details>
  );
}
