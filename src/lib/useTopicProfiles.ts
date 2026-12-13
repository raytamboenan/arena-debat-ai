"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { generateTopicProfiles, mergeTopicProfiles, type TopicProfiles } from "./topicProfiles";
import type { CustomEndpoint, DebateConfig } from "./types";

type FillState =
  | { status: "idle" | "queued" | "working" }
  | { status: "success"; before: TopicProfiles; after: TopicProfiles }
  | { status: "error"; message: string };

export function useTopicProfiles(
  cfg: DebateConfig,
  endpoints: CustomEndpoint[],
  setCfg: Dispatch<SetStateAction<DebateConfig>>,
) {
  const [preferred, setPreferred] = useState("");
  const [state, setState] = useState<FillState>({ status: "idle" });
  const active = useRef<AbortController | null>(null);
  const endpoint = endpoints.find((ep) => ep.id === preferred)
    ?? endpoints.find((ep) => ep.id === cfg.debaters[0].endpointId)
    ?? endpoints[0];

  const reset = useCallback(() => {
    active.current?.abort();
    active.current = null;
    setState({ status: "idle" });
  }, []);

  useEffect(() => () => active.current?.abort(), []);

  const select = (id: string) => {
    reset();
    setPreferred(id);
  };

  // Only a deliberate button click starts a request, never an effect or draft restore.
  const fill = async () => {
    if (active.current || !cfg.topic.trim() || !endpoint) return;
    const ac = new AbortController();
    active.current = ac;
    setPreferred(endpoint.id);
    const before = cfg.debaters;
    const progress = (status: "queued" | "working") => {
      if (active.current === ac) setState({ status });
    };
    progress("working");
    try {
      const after = await generateTopicProfiles(
        cfg.topic, cfg.language, endpoint.id, endpoints, ac.signal,
        () => progress("queued"), () => progress("working"),
      );
      if (ac.signal.aborted || active.current !== ac) return;
      setCfg((current) => {
        if (current.topic !== cfg.topic || current.language !== cfg.language || current.mode !== cfg.mode) return current;
        return mergeTopicProfiles(current, before, after);
      });
      setState({ status: "success", before, after });
    } catch (error) {
      if (ac.signal.aborted || active.current !== ac) return;
      const detail = error instanceof Error ? error.message : "Gagal menyusun profil peserta.";
      const key = endpoint.apiKey.trim();
      const message = key ? detail.replaceAll(key, "•••") : detail;
      setState({ status: "error", message });
    } finally {
      if (active.current === ac) active.current = null;
    }
  };

  const undo = () => {
    if (state.status !== "success") return;
    setCfg((current) => mergeTopicProfiles(current, state.after, state.before));
    reset();
  };

  return {
    state, endpoint, reset, select, fill, undo,
    busy: state.status === "queued" || state.status === "working",
  };
}
