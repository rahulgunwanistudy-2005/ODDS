import { z } from 'zod';
import type { publicView } from '@odds/engine';

export const settingsSchema = z.object({
  projectId: z.string().regex(/^\d{1,20}$/),
  enabled: z.boolean(),
  timezone: z.string().min(1).max(80).refine(zone => {
    try { new Intl.DateTimeFormat('en', { timeZone: zone }); return true; } catch { return false; }
  }, 'Select a valid IANA time zone.'),
  keyLabel: z.string().regex(/^[a-zA-Z0-9_-]{1,60}$/),
  statusField: z.string().regex(/^(status|customfield_\d+)$/),
  onTrackValue: z.string().trim().min(1).max(100),
  threshold: z.number().min(0.1).max(0.9),
  holdHours: z.number().int().min(0).max(168).default(48),
  ai: z.boolean(),
  nudge: z.boolean().default(false),
});
export type Settings = z.infer<typeof settingsSchema>;
export function defaults(projectId: string): Settings {
  return { projectId, enabled: false, timezone: 'UTC', keyLabel: 'odds-key', statusField: 'status', onTrackValue: 'indeterminate', threshold: 0.4, holdHours: 48, ai: false, nudge: false };
}

export const forecastInput = z.object({
  questionId: z.string().uuid(), p: z.number().min(0).max(1), reason: z.string().trim().max(240).optional(),
});
export const realityInput = z.object({
  questionId: z.string().uuid(), action: z.enum(['date_moved', 'risk_flagged', 'held']),
  note: z.string().trim().min(3).max(500),
  date: z.string().regex(/^\d{4}-\d\d-\d\d$/).optional(),
});
export const driverSchema = z.object({
  type: z.enum(['blocker', 'scope', 'dependency', 'staffing', 'external', 'other']),
  quote: z.string().min(1).max(140), direction: z.enum(['up', 'down']),
}).strict();
export const modelSchema = z.object({
  p: z.number().min(0.01).max(0.99), drivers: z.array(driverSchema).max(8), abstain: z.boolean(),
}).strict();

export type QuestionView = ReturnType<typeof publicView> & {
  reality: { since: number; canAct: boolean; holdHours: number } | null;
};
export type BoardRow = Pick<QuestionView, 'question' | 'resolution' | 'current' | 'onTrack' | 'reality'>;
export type Track = { label: string; declaredBy?: string; n: number; confidence: number | null; kept: number; brier: number | null; logLoss: number | null; calibration?: ReturnType<typeof import('@odds/engine').reliability> };
export type CalibrationView = {
  private: Track; bins: import('@odds/engine').Observation[];
  leaderboard: Track[]; agents: Track[]; optedIn: boolean; label: string;
};
export type ApiErrorKind = 'forbidden' | 'invalid' | 'conflict' | 'unavailable';
export type Result<T> = { ok: true; data: T } | { ok: false; kind: ApiErrorKind; message: string };
