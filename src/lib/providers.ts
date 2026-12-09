import type { ApiFormat, CustomEndpoint, DebateMode, EndpointSnapshot } from "./types";

export const DEMO_ENDPOINT_ID = "__demo__";

export interface FormatMeta {
  id: Exclude<ApiFormat, "mock">;
  label: string;
  defaultBaseUrl: string;
  urlPlaceholder: string;
  hint: string;
}

/**
 * Technical API wire formats (not tied to fixed AI brands) so the user can
 * connect whichever AI service or local model server they own.
 */
export const API_FORMATS: FormatMeta[] = [
  {
    id: "openai",
    label: "OpenAI-Compatible (/chat/completions)",
    defaultBaseUrl: "",
    urlPlaceholder: "https://.../v1  atau  http://localhost:11434/v1",
    hint: "Format standar yang dipakai mayoritas layanan API AI & server model lokal.",
  },
  {
    id: "gemini",
    label: "Google Gemini REST API",
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
    urlPlaceholder: "https://generativelanguage.googleapis.com/v1beta",
    hint: "Format native Google AI Studio (:streamGenerateContent).",
  },
  {
    id: "anthropic",
    label: "Anthropic Messages API (/v1/messages)",
    defaultBaseUrl: "https://api.anthropic.com/v1",
    urlPlaceholder: "https://api.anthropic.com/v1",
    hint: "Format native Messages API dengan header x-api-key.",
  },
];

export const FORMAT_MAP: Record<Exclude<ApiFormat, "mock">, FormatMeta> = Object.fromEntries(
  API_FORMATS.map((f) => [f.id, f]),
) as Record<Exclude<ApiFormat, "mock">, FormatMeta>;

export function toSnapshot(ep: CustomEndpoint | undefined, endpointId?: string): EndpointSnapshot {
  if (endpointId === DEMO_ENDPOINT_ID || !ep) {
    return {
      id: DEMO_ENDPOINT_ID,
      name: "Simulasi Demo",
      format: "mock",
      model: "demo",
    };
  }
  return {
    id: ep.id,
    name: ep.name,
    format: ep.format,
    baseUrl: ep.baseUrl,
    model: ep.model,
  };
}

/** Formats a readable subtitle for a debater or judge across Manual and API modes. */
export function participantSubtitle(
  mode: DebateMode | undefined,
  item: {
    aiLabel?: string;
    endpointId?: string;
    endpointSnapshot?: EndpointSnapshot;
    // legacy fields from older saved debates
    provider?: string;
    model?: string;
  },
): string {
  if (mode === "manual") {
    return item.aiLabel?.trim() ? `Manual · ${item.aiLabel.trim()}` : "Manual (Copy-Paste)";
  }
  if (item.endpointSnapshot) {
    if (item.endpointSnapshot.format === "mock") return "Simulasi Demo";
    return `${item.endpointSnapshot.name} · ${item.endpointSnapshot.model}`;
  }
  if (item.endpointId === DEMO_ENDPOINT_ID) return "Simulasi Demo";
  if (item.provider || item.model) {
    return [item.provider, item.model].filter(Boolean).join(" · ");
  }
  return "Custom API";
}
