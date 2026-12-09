"use client";

import type { CustomEndpoint, Debate, DebateConfig, DebateMode } from "./types";

const DEBATES_KEY = "arena:debates";
const ENDPOINTS_KEY = "arena:endpoints:v2";
const DRAFT_PREFIX = "arena:draft:v2:";

/**
 * In-memory fallback store so the app continues to work seamlessly even
 * inside browsers or iframes that restrict localStorage.
 */
const mem = new Map<string, string>();

function readRaw(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    const v = window.localStorage.getItem(key);
    if (v !== null) {
      mem.set(key, v);
      return v;
    }
  } catch {
    /* fall back to in-memory store */
  }
  return mem.get(key) ?? null;
}

function read<T>(key: string, fallback: T): T {
  const raw = readRaw(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  const raw = JSON.stringify(value);
  mem.set(key, raw);
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, raw);
  } catch {
    /* kept in memory */
  }
}

/* ------------------------------------------------------------------ */
/* Debates                                                             */
/* ------------------------------------------------------------------ */

export function listDebates(): Debate[] {
  return read<Debate[]>(DEBATES_KEY, []).sort((a, b) => b.createdAt - a.createdAt);
}

export function getDebate(id: string): Debate | undefined {
  return read<Debate[]>(DEBATES_KEY, []).find((d) => d.id === id);
}

export function saveDebate(debate: Debate) {
  const all = read<Debate[]>(DEBATES_KEY, []);
  const i = all.findIndex((d) => d.id === debate.id);
  const next = { ...debate, updatedAt: Date.now() };
  if (i >= 0) all[i] = next;
  else all.push(next);
  write(DEBATES_KEY, all);
}

export function deleteDebate(id: string) {
  write(
    DEBATES_KEY,
    read<Debate[]>(DEBATES_KEY, []).filter((d) => d.id !== id),
  );
}

export function importDebates(items: Debate[]) {
  const all = read<Debate[]>(DEBATES_KEY, []);
  let added = 0;
  for (const d of items) {
    if (!d?.id || !d?.config || !Array.isArray(d?.turns)) continue;
    const i = all.findIndex((x) => x.id === d.id);
    if (i >= 0) all[i] = d;
    else all.push(d);
    added++;
  }
  write(DEBATES_KEY, all);
  return added;
}

/* ------------------------------------------------------------------ */
/* Custom AI Endpoints                                                 */
/* ------------------------------------------------------------------ */

export function getEndpoints(): CustomEndpoint[] {
  return read<CustomEndpoint[]>(ENDPOINTS_KEY, []);
}

export function saveEndpoints(list: CustomEndpoint[]) {
  write(ENDPOINTS_KEY, list);
}

/* ------------------------------------------------------------------ */
/* Mode-specific Drafts                                                */
/* ------------------------------------------------------------------ */

export function getDraft(mode: DebateMode): DebateConfig | null {
  return read<DebateConfig | null>(DRAFT_PREFIX + mode, null);
}

export function setDraft(mode: DebateMode, c: DebateConfig) {
  write(DRAFT_PREFIX + mode, c);
}
