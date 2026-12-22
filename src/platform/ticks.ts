import { publishGlobal, signRealtimeToken } from '@forge/realtime';

const channel = 'odds-question';
export async function subscribeToken(questionId: string) {
  const signed = await signRealtimeToken(channel, { questionId }, ['subscribe']);
  return signed.token ? { channel, token: String(signed.token) } : null;
}
export async function tick(questionId: string) {
  try {
    const signed = await signRealtimeToken(channel, { questionId }, ['publish']);
    if (signed.token) await publishGlobal(channel, { refresh: true }, { token: signed.token });
  } catch { /* A refresh hint must not affect a saved ledger event. */ }
}
