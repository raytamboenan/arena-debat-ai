"use client";

import { useCallback, useEffect, useState } from "react";
import { getEndpoints, saveEndpoints } from "./storage";
import type { CustomEndpoint } from "./types";

/** Reactive hook managing user-defined Custom AI endpoints in the browser. */
export function useEndpoints() {
  const [endpoints, setEndpoints] = useState<CustomEndpoint[]>([]);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(() => {
    setEndpoints(getEndpoints());
    setLoaded(true);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      setEndpoints(getEndpoints());
      setLoaded(true);
    }, 0);
    return () => clearTimeout(t);
  }, []);

  const upsert = useCallback((ep: CustomEndpoint) => {
    const current = getEndpoints();
    const idx = current.findIndex((x) => x.id === ep.id);
    const updated = idx >= 0 ? current.map((x, i) => (i === idx ? ep : x)) : [...current, ep];
    // Keep per-key rate limits synchronized across all Custom AI entries sharing the same API key
    const trimmedKey = ep.apiKey.trim();
    const next = trimmedKey
      ? updated.map((x) =>
          x.apiKey.trim() === trimmedKey
            ? { ...x, maxConcurrent: ep.maxConcurrent, maxPerMinute: ep.maxPerMinute }
            : x,
        )
      : updated;
    saveEndpoints(next);
    setEndpoints(next);
  }, []);

  const remove = useCallback((id: string) => {
    const next = getEndpoints().filter((x) => x.id !== id);
    saveEndpoints(next);
    setEndpoints(next);
  }, []);

  return { endpoints, loaded, refresh, upsert, remove };
}
