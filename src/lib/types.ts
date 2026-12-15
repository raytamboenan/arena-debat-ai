export type Lang = "id" | "en";

export type DebateMode = "manual" | "api" | "qa";

export type ApiFormat = "openai" | "gemini" | "anthropic" | "mock";

/** User-defined custom AI API connection (never hardcoded to specific AI brands). */
export interface CustomEndpoint {
  id: string;
  name: string;
  format: Exclude<ApiFormat, "mock">;
  baseUrl: string;
  model: string;
  apiKey: string;
  /** Max active concurrent requests sharing this API key (default 2; 0 = unlimited). */
  maxConcurrent?: number;
  /** Max requests per minute sharing this API key (default 12; 0 = unlimited). */
  maxPerMinute?: number;
}

/** Public snapshot stored inside saved debates (without exposing the secret API key). */
export interface EndpointSnapshot {
  id: string;
  name: string;
  format: ApiFormat;
  baseUrl?: string;
  model: string;
}

export interface Debater {
  name: string;
  stance: string;
  persona: string;
  temperature: number;
  /** Free-text note of which AI is used in Manual Copy-Paste mode (optional). */
  aiLabel?: string;
  /** Selected CustomEndpoint id (or "__demo__") in API mode. */
  endpointId?: string;
  endpointSnapshot?: EndpointSnapshot;
}

export interface Judge {
  id: string;
  name: string;
  /** Free-text note of which AI is used in Manual Copy-Paste mode (optional). */
  aiLabel?: string;
  /** Selected CustomEndpoint id (or "__demo__") in API mode. */
  endpointId?: string;
  endpointSnapshot?: EndpointSnapshot;
}

export interface Criterion {
  id: string;
  name: string;
  description: string;
}

export interface DebateConfig {
  mode: DebateMode;
  topic: string;
  /** User-supplied material is scoped to the topic it was entered for. */
  sources?: { topic: string; text: string };
  language: Lang;
  rounds: number;
  moderator?: { topic: string; language: Lang; text: string };
  qa?: { topic: string; language: Lang; questions: string[] };
  /** Base duration in seconds, also used for rebuttals in older debates. */
  speakingSeconds?: number;
  rebuttalSeconds?: number;
  /** Legacy word limit field kept for backward compatibility with older saved debates. */
  wordLimit: number;
  debaters: [Debater, Debater];
  judges: Judge[];
  criteria: Criterion[];
}

export type Phase = "answer" | "opening" | "rebuttal" | "closing";

export interface ScheduleStep {
  side: 0 | 1;
  phase: Phase;
  round: number;
}

export interface JudgeScore {
  judgeId: string;
  scores: Record<string, number>;
  comment: string;
  average: number;
  error?: string;
}

export interface Speech {
  /** The words spoken by the participant. */
  content: string;
  /** Supporting notes for the editor, opponent and judges. Never narrated. */
  references?: string;
}

/** Each entry preserves a superseded value. Only Turn.judgements counts toward the result. */
export type TurnRevision =
  | (Speech & { kind: "argument"; at: number; judgements: JudgeScore[] })
  | { kind: "score"; at: number; before: JudgeScore; after: JudgeScore };

export interface Turn extends ScheduleStep, Speech {
  revisions?: TurnRevision[];
  id: string;
  status: "streaming" | "done" | "error";
  /** True while waiting in the per-key API rate-limit / concurrency queue before streaming begins. */
  queued?: boolean;
  /** Live progress note while connecting, reasoning, or falling back to non-stream mode. */
  statusNote?: string;
  /** Judge IDs currently actively executing (as opposed to waiting in the queue). */
  activeJudgeIds?: string[];
  error?: string;
  judgements: JudgeScore[];
  judging: boolean;
}

export type DebateStatus = "running" | "finished" | "stopped";

export interface Debate {
  id: string;
  createdAt: number;
  updatedAt: number;
  config: DebateConfig;
  turns: Turn[];
  status: DebateStatus;
  /** One optional closing narration, bound to the current transcript and panel results. */
  finalReview?: { version: string; text: string };
}
