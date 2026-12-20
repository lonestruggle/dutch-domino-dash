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
  it('staat uit: geen tafels', () => {
    expect(ghostTables({ ...cfg, tables_on: false }, ghosts, [10], true, T0).tables).toEqual([]);
  });
  it('bezig = zonder meekijken, open = wachtend; alleen actieve namen, niemand dubbel', () => {
    const { tables, names } = ghostTables(cfg, ghosts, [10, 25], true, T0);
    expect(tables.filter(t => t.status === 'playing')).toHaveLength(3);
    expect(tables.filter(t => t.status === 'open')).toHaveLength(2);
    expect(tables.every(t => t.allow_watch === false)).toBe(true);
    const uids = tables.flatMap(t => t.seats.filter(s => s && s.kind === 'human').map(s => (s as { uid: string }).uid));
    expect(new Set(uids).size).toBe(uids.length);
    expect(uids).not.toContain('ghost-d');   // de uitgezette naam
    expect(Object.values(names)).not.toContain('G3');
    // eerste open tafel: één speler tegen bots
    const solo = tables[3];
    expect(solo.seats.filter(s => s && s.kind === 'human')).toHaveLength(1);
    expect(solo.seats.filter(s => s && s.kind === 'bot')).toHaveLength(3);
  });
});
