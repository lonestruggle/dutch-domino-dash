// Wegi v2: alles wat de site met de spelserver doet.
// De spelregels staan alleen op de server (Edge Function "wegi"); hier wordt alleen gevraagd en gelezen.
import { supabase } from '@/integrations/supabase/client';

// De wd_-tabellen staan (nog) niet in de gegenereerde types
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const wdb = supabase as any;

export class WegiError extends Error {}

export type Seat = null | { kind: 'human'; uid: string; name?: string } | { kind: 'bot'; name: string; level?: string };

// uiterlijk dat de maker koos (zie LOOKS in de server)
export interface TableLook { model?: string; table?: string; tile?: string; back?: string; mood?: string }

export interface WdTable {
  id: string; name: string; host: string; mode: 'klassiek' | 'wega';
  target: number; stake: number; pass_fee: number; claim_sec: number; ready_all: boolean; bot_level: string;
  seats: Seat[]; status: 'open' | 'playing' | 'done' | 'closed'; reason?: string | null;
  created_at?: string; last_activity?: string; allow_watch?: boolean; look?: TableLook;
}

export interface WdPlayer { user_id: string; name: string; coins: number; games: number; wins: number; changas: number; points: number; status: string; bonus_day?: string | null }

// Openbare spelstand (wat iedereen mag zien). Precieze velden: zie server.js publicState.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type PublicState = Record<string, any> & {
  mode: 'klassiek' | 'wega'; gid: string; handNo: number; phase: string; seats: Seat[];
  handCounts?: number[]; dealtCounts?: number[]; revealed?: number[][][]; called?: [number, number] | null;
};

export interface MyHand { seat: number; hand_no: number; tiles: { now: number[][]; dealt: number[][] } }

// Een verzoek aan de spelserver. Een spelregel-fout komt terug als WegiError met een nette tekst.
export async function wegi<T = Record<string, unknown>>(action: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke('wegi', { body: { action, ...args } });
  if (error) {
    let msg = 'Er ging iets mis. Probeer het nog eens.';
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === 'function') { const b = await ctx.json(); if (b && b.error) msg = b.error; }
    } catch { /* geen tekst van de server */ }
    throw new WegiError(msg);
  }
  if (data && data.ok === false) throw new WegiError(data.error || 'Dat lukte niet.');
  return data as T;
}

export const seatName = (s: Seat, names: Record<string, string>) =>
  !s ? '' : s.kind === 'bot' ? s.name : (s.name || names[s.uid] || 'Speler');
