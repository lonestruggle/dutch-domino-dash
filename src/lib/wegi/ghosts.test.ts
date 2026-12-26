import { describe, it, expect } from 'vitest';
import { GHOST_DEFAULT, cleanCfg, ghostOnline, ghostTables, type Ghost } from './ghosts';

const T0 = Date.UTC(2026, 11, 20, 9, 0, 0);
const ghosts: Ghost[] = 'abcdefghijklmnop'.split('').map((c, i) => ({ id: c, name: 'G' + i, active: i !== 3, coins: 1, games: 1, wins: 0, changas: 0 }));

describe('online teller', () => {
  it('staat uit: geen verzonnen aantal', () => {
    expect(ghostOnline({ ...GHOST_DEFAULT, online_on: false }, T0)).toBeNull();
  });
  it('blijft tussen minimum en maximum en beweegt in kleine stapjes', () => {
    const cfg = cleanCfg({ online_on: true, online_mode: 'bereik', online_min: 12, online_max: 26 });
    let prev = ghostOnline(cfg, T0)!, changes = 0;
    for (let s = 1; s <= 3600; s++) {
      const v = ghostOnline(cfg, T0 + s * 1000)!;
      expect(v).toBeGreaterThanOrEqual(12); expect(v).toBeLessThanOrEqual(26);
      expect(Math.abs(v - prev)).toBeLessThanOrEqual(2);
      if (v !== prev) changes++;
      prev = v;
    }
    // om de 1 à 2 minuten: in een uur tussen de 30 en 60 wissels
    expect(changes).toBeGreaterThanOrEqual(30); expect(changes).toBeLessThanOrEqual(60);
  });
  it('basisgetal met speling', () => {
    const cfg = cleanCfg({ online_on: true, online_mode: 'basis', online_base: 20, online_spread: 3 });
    for (let m = 0; m < 600; m++) { const v = ghostOnline(cfg, T0 + m * 60000)!; expect(v).toBeGreaterThanOrEqual(17); expect(v).toBeLessThanOrEqual(23); }
  });
  it('is voor iedereen op hetzelfde moment gelijk', () => {
    const cfg = cleanCfg({ online_on: true });
    expect(ghostOnline(cfg, T0 + 5000)).toBe(ghostOnline(cfg, T0 + 5000));
  });
});

describe('ghost-tafels', () => {
  const cfg = cleanCfg({ tables_on: true, tables_playing: 3, tables_open: 2 });
  const at = (now: number) => ghostTables(cfg, ghosts, [10, 25], true, now);
  const slot = (id: string) => Number(id.split('-')[1]);
  it('staat uit: geen tafels', () => {
    expect(ghostTables({ ...cfg, tables_on: false }, ghosts, [10], true, T0).tables).toEqual([]);
  });
  it('wisselvallig: nooit meer dan ingesteld, soms geen enkele tafel, en niet steeds hetzelfde aantal', () => {
    const counts = new Set<number>();
    for (let s = 0; s <= 6 * 3600; s += 10) {
      const { tables } = at(T0 + s * 1000);
      expect(tables.filter(t => slot(t.id) < 3).length).toBeLessThanOrEqual(3);
      expect(tables.filter(t => slot(t.id) >= 3).length).toBeLessThanOrEqual(2);
      counts.add(tables.length);
    }
    expect(counts.has(0)).toBe(true);
    expect(counts.size).toBeGreaterThanOrEqual(4);
  });
  it('een tafel blijft 2 tot 5 minuten staan', () => {
    const first = new Map<string, number>(), last = new Map<string, number>();
    const from = 600, to = 3 * 3600;
    for (let s = 0; s <= to + 600; s++) for (const t of at(T0 + s * 1000).tables) { if (!first.has(t.id)) first.set(t.id, s); last.set(t.id, s); }
    let n = 0;
    for (const [id, a] of first) {
      if (a < from || a > to) continue;   // alleen tafels die we van begin tot eind zagen
      const dur = last.get(id)! - a + 1; n++;
      expect(dur).toBeGreaterThanOrEqual(119); expect(dur).toBeLessThanOrEqual(301);
    }
    expect(n).toBeGreaterThan(20);
  });
  it('altijd zonder meekijken; alleen actieve namen, niemand dubbel; soort tafel klopt', () => {
    let solos = 0, playing = 0;
    for (let m = 0; m < 600; m++) {
      const { tables, names } = at(T0 + m * 60000);
      expect(tables.every(t => t.allow_watch === false)).toBe(true);
      const uids = tables.flatMap(t => t.seats.filter(s => s && s.kind === 'human').map(s => (s as { uid: string }).uid));
      expect(new Set(uids).size).toBe(uids.length);
      // dezelfde bot zit niet aan twee tafels, zolang er genoeg botnamen zijn (5)
      const bots = tables.flatMap(t => t.seats.filter(s => s && s.kind === 'bot').map(s => (s as { name: string }).name));
      for (const t of tables) { const b = t.seats.filter(s => s && s.kind === 'bot').map(s => (s as { name: string }).name); expect(new Set(b).size).toBe(b.length); }
      if (bots.length <= 5) expect(new Set(bots).size).toBe(bots.length);
      expect(uids).not.toContain('ghost-d');   // de uitgezette naam
      expect(Object.values(names)).not.toContain('G3');
      for (const t of tables) {
        const humans = t.seats.filter(s => s && s.kind === 'human').length, bots = t.seats.filter(s => s && s.kind === 'bot').length;
        if (t.status === 'playing') { playing++; expect(slot(t.id)).toBeLessThan(3); expect(humans + bots).toBe(4); }
        if (slot(t.id) === 3) { solos++; expect(t.status).toBe('open'); expect(humans).toBe(1); expect(bots).toBe(3); }   // één speler tegen bots
        if (slot(t.id) === 4) { expect(t.status).toBe('open'); expect(bots).toBe(0); expect(humans).toBeGreaterThanOrEqual(1); }   // ghosts die niet starten (minder als de namen op zijn)
      }
    }
    expect(solos).toBeGreaterThan(0); expect(playing).toBeGreaterThan(0);
  });
  it('is voor iedereen op hetzelfde moment gelijk', () => {
    expect(at(T0 + 123456)).toEqual(at(T0 + 123456));
  });
});
