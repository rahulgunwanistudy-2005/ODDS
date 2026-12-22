import { DAY } from './question.ts';

export function seededRandom(seed: string): () => number {
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.codePointAt(0)!, 16777619);
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let next = Math.imul(state ^ (state >>> 15), 1 | state);
    next ^= next + Math.imul(next ^ (next >>> 7), 61 | next);
    return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
  };
}

export function monteCarlo(input: {
  questionId: string; at: number; deadline: number; remaining: number; weekly: readonly number[]; runs?: number;
}): number | null {
  const history = input.weekly.slice(-12);
  if (history.length < 4) return null;
  if (input.remaining <= 0) return 1;
  const horizon = Math.max(0, (input.deadline - input.at) / (7 * DAY));
  if (horizon === 0) return 0;
  const fullWeeks = Math.floor(horizon);
  const partial = horizon - fullWeeks;
  const random = seededRandom(input.questionId + '/' + Math.floor(input.at / DAY));
  const draw = () => history[Math.floor(random() * history.length)];
  const runs = input.runs ?? 10_000;
  let complete = 0;
  for (let run = 0; run < runs; run++) {
    let done = 0;
    for (let week = 0; week < fullWeeks && done < input.remaining; week++) done += draw();
    if (done < input.remaining && partial > 0) {
      const count = draw();
      for (let i = 0; i < count && done < input.remaining; i++) if (random() < partial) done++;
    }
    if (done >= input.remaining) complete++;
  }
  return complete / runs;
}
