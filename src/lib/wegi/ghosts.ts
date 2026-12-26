// Wegi v2: ghost-spelers. Een beheerder kan een online teller, tafels in de lobby en namen op de ranglijst laten zien
// die niet van echte spelers zijn. Alles wordt uit de klok berekend, zodat iedere bezoeker op hetzelfde moment hetzelfde ziet.
// Het echte spel verandert hier niet door: ghost-tafels bestaan alleen in de lobby-weergave.
import type { WdTable, Seat } from './api';

export const GHOST_KEY = 'wegi_ghosts';
export const GHOST_UID = 'ghost-';
export const isGhostId = (id: string) => String(id).startsWith(GHOST_UID);

export interface GhostCfg {
  online_on: boolean; online_mode: 'bereik' | 'basis';
  online_min: number; online_max: number; online_base: number; online_spread: number;
  tables_on: boolean; tables_playing: number; tables_open: number;
  scores_on: boolean;
}
export const GHOST_DEFAULT: GhostCfg = {
  online_on: false, online_mode: 'bereik', online_min: 12, online_max: 26, online_base: 20, online_spread: 4,
  tables_on: false, tables_playing: 3, tables_open: 2, scores_on: false,
};
export interface Ghost { id: string; name: string; active: boolean; coins: number; games: number; wins: number; changas: number }

const int = (v: unknown, lo: number, hi: number, d: number) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
// Maakt van wat er is opgeslagen altijd geldige instellingen
export function cleanCfg(raw: unknown): GhostCfg {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, d = GHOST_DEFAULT;
  const a = int(r.online_min, 0, 9999, d.online_min), b = int(r.online_max, 0, 9999, d.online_max);
  return {
    online_on: !!r.online_on, online_mode: r.online_mode === 'basis' ? 'basis' : 'bereik',
    online_min: Math.min(a, b), online_max: Math.max(a, b),
    online_base: int(r.online_base, 0, 9999, d.online_base), online_spread: int(r.online_spread, 0, 999, d.online_spread),
    tables_on: !!r.tables_on, tables_playing: int(r.tables_playing, 0, 8, d.tables_playing), tables_open: int(r.tables_open, 0, 6, d.tables_open),
    scores_on: !!r.scores_on,
  };
}

// vaste 'toevalsgetallen' (0..1) uit twee getallen: zelfde invoer = zelfde uitkomst, op elk apparaat
function rnd(a: number, b: number) {
  let t = (Math.imul(a | 0, 0x9E3779B1) ^ Math.imul((b | 0) + 0x7F4A7C15, 0x85EBCA6B)) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function onlineRange(cfg: GhostCfg): [number, number] {
  return cfg.online_mode === 'basis' ? [Math.max(0, cfg.online_base - cfg.online_spread), cfg.online_base + cfg.online_spread] : [cfg.online_min, cfg.online_max];
}

// Het getoonde aantal online. Uit: null (dan telt alleen wie er echt is).
// Aan: een getal binnen het bereik dat om de 1 à 2 minuten met 1 of 2 omhoog of omlaag gaat.
export function ghostOnline(cfg: GhostCfg, now: number): number | null {
  if (!cfg.online_on) return null;
  const [lo, hi] = onlineRange(cfg);
  if (hi <= lo) return lo;
  const day = Math.floor(now / 86400000), end = now - day * 86400000;
  let v = lo + Math.floor(rnd(day, 1) * (hi - lo + 1));
  for (let i = 0, at = 0; ; i++) {
    at += 60000 + Math.floor(rnd(day, 1000 + i) * 60001);   // volgende wissel: 60 tot 120 seconden later
    if (at > end) break;
    const r = rnd(day, 500000 + i);
    let step = (r < 0.5 ? -1 : 1) * (rnd(day, 900000 + i) < 0.3 ? 2 : 1);
    if (v + step > hi || v + step < lo) step = -step;
    v = Math.min(hi, Math.max(lo, v + step));
  }
  return v;
}

const BOTS = ['Domi', 'Seis', 'Robi', 'Changa', 'Wega'];   // dezelfde botnamen als in het echte spel
const DAY = 86400000, QUIET = 12 * 60000;
// Hoe druk het is, per blok van 12 minuten: 0 = stil (er komen geen nieuwe tafels bij), anders de kans dat een plek bezet is.
function busy(day: number, at: number) {
  const l = rnd(day * 13 + 5, Math.floor(at / QUIET));
  return l < 0.16 ? 0 : 0.3 + l * 0.6;
}
// De ghost-tafels voor de lobby. De ingestelde aantallen zijn het hoogste aantal; hoeveel er echt staan wisselt steeds
// en soms staat er geen enkele. Een tafel blijft 2 tot 5 minuten staan en verdwijnt dan of maakt plaats voor een andere.
// 'Bezig' = altijd zonder meekijken en begint kort als wachtende tafel; 'open' = één speler tegen bots, of ghosts die niet starten.
export function ghostTables(cfg: GhostCfg, ghosts: Ghost[], stakes: number[], wegaOn: boolean, now: number): { tables: WdTable[]; names: Record<string, string> } {
  const names: Record<string, string> = {};
  if (!cfg.tables_on) return { tables: [], names };
  const pool = ghosts.filter(g => g.active).slice().sort((a, b) => a.id < b.id ? -1 : 1);
  const used = new Set<string>(), usedBots = new Set<string>(), tables: WdTable[] = [];
  const total = cfg.tables_playing + cfg.tables_open;
  const day = Math.floor(now / DAY), end = now - day * DAY;
  for (let i = 0; i < total; i++) {
    const playing = i < cfg.tables_playing, slot = day * 97 + i * 7919 + 13;
    // zoek het stukje tijd (2 tot 5 minuten) waar deze plek nu in zit
    let seg = 0, start = 0, len = 0;
    for (; ; seg++) {
      len = 120000 + Math.floor(rnd(slot, seg * 100003 + 1) * 180001);
      if (start + len > end) break;
      start += len;
    }
    const r = (k: number) => rnd(slot, seg * 100003 + k);
    if (r(2) >= busy(day, start)) continue;   // deze plek is nu leeg
    const free = pool.filter(g => !used.has(g.id));
    if (!free.length) break;
    const order = free.map((g, k) => ({ g, o: r(100 + k) })).sort((a, b) => a.o - b.o).map(x => x.g);
    // hoeveel ghosts aan tafel; de rest is een bot of (bij open) een lege stoel
    const solo = !playing && (i - cfg.tables_playing) % 2 === 0;   // 'één speler tegen bots'
    const want = playing ? (r(3) < 0.5 ? 4 : r(3) < 0.8 ? 3 : 2) : solo ? 1 : (r(3) < 0.5 ? 4 : 3);
    const sit = order.slice(0, want); sit.forEach(g => { used.add(g.id); names[GHOST_UID + g.id] = g.name; });
    const botFill = playing || solo;
    // botnamen: eerst namen die nog aan geen andere ghost-tafel zitten, zodat dezelfde bot niet aan twee tafels tegelijk lijkt te zitten
    const botOrder = BOTS.map((n, k) => ({ n, o: (usedBots.has(n) ? 1 : 0) + r(200 + k) })).sort((x, y) => x.o - y.o).map(x => x.n);
    const seats: Seat[] = [0, 1, 2, 3].map(s => s < sit.length ? { kind: 'human', uid: GHOST_UID + sit[s].id } as Seat : botFill ? { kind: 'bot', name: botOrder[s - sit.length] } as Seat : null);
    seats.forEach(x => { if (x && x.kind === 'bot') usedBots.add((x as { name: string }).name); });
    const wega = wegaOn && stakes.length > 0 && sit.length >= 2 && r(4) < 0.35;
    const stake = wega ? stakes[Math.floor(r(5) * stakes.length)] : 0;
    // een spel begint als wachtende tafel en gaat na 15 tot 40 seconden spelen
    const waiting = playing && end - start < 15000 + Math.floor(r(6) * 25001);
    tables.push({
      id: GHOST_UID + i + '-' + day + '-' + seg, name: '', host: GHOST_UID + sit[0].id, mode: wega ? 'wega' : 'klassiek',
      target: [5, 10, 10, 15, 20][Math.floor(r(7) * 5)], stake, pass_fee: Math.round(stake * 0.25), claim_sec: 5, ready_all: true, bot_level: 'normaal',
      seats, status: playing && !waiting ? 'playing' : 'open', allow_watch: false,
    });
  }
  return { tables, names };
}

// Ghosts als regels voor de ranglijst
export const ghostScoreRows = (ghosts: Ghost[]) => ghosts.filter(g => g.active).map(g => ({ user_id: GHOST_UID + g.id, name: g.name, coins: g.coins, games: g.games, wins: g.wins, changas: g.changas, points: 0, status: 'actief' }));

// Geloofwaardige begincijfers voor een nieuwe naam
export function newGhostStats() {
  const games = 30 + Math.floor(Math.random() * 220), wins = Math.round(games * (0.22 + Math.random() * 0.18));
  return { games, wins, changas: Math.round(wins * (0.04 + Math.random() * 0.08)), coins: 800 + Math.floor(Math.random() * 30) * 100 + Math.floor(Math.random() * 20) * 5 };
}
