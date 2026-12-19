import type { APIRoute } from 'astro';
import replayData from '../../data/pump-replay.json?raw';

/** The 526 test cycles for the pump leakage replay, served on their own so the page can paint before they arrive. */
export const GET: APIRoute = () => {
  const { cases } = JSON.parse(replayData) as { cases: unknown[] };
  return new Response(JSON.stringify(cases), { headers: { 'Content-Type': 'application/json' } });
};
