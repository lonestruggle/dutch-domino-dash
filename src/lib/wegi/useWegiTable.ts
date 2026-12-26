// Wegi v2: één tafel volgen. Leest de openbare stand en ALLEEN je eigen hand (de database laat niets anders toe),
// houdt alles bij via realtime (met een rustige poll als vangnet) en laat de server elke seconde de tijd bijhouden (tick).
import { useCallback, useEffect, useRef, useState } from 'react';
import { wdb, wegi, type MyHand, type PublicState, type WdPlayer, type WdTable } from './api';

export interface TableView {
  table: WdTable | null;
  st: PublicState | null;     // openbare spelstand
  rev: number;
  hand: MyHand | null;        // jouw stenen (alleen als je meespeelt)
  allHands: MyHand[] | null;  // alleen voor een beheerder die NIET meespeelt (de database bepaalt dat)
  names: Record<string, string>;
  avatars: Record<string, Record<string, unknown> | null>;   // avatar per speler (uid)
  avatarsAll: boolean;                                       // beheer-instelling: avatars voor iedereen
  me: WdPlayer | null;
  mySeat: number;
  limits: TableLimits;                                       // wat jij aan tafel mag (schakelaars en je eigen beperkingen)
  loading: boolean;
  missing: boolean;
}

export interface TableLimits { chat: boolean; emotes: boolean; slam: boolean; mega: boolean; glide: boolean }
const ALL_OK: TableLimits = { chat: true, emotes: true, slam: true, mega: true, glide: true };

const POLL_MS = 2500, TICK_MS = 1000;

export function useWegiTable(tableId: string | undefined, uid: string | undefined) {
  const [v, setV] = useState<TableView>({ table: null, st: null, rev: -1, hand: null, allHands: null, names: {}, avatars: {}, avatarsAll: false, me: null, mySeat: -1, limits: ALL_OK, loading: true, missing: false });
  const alive = useRef(true), busy = useRef(false), again = useRef(false), revRef = useRef(-1);

  const load = useCallback(async () => {
    if (!tableId || !uid) return;
    if (busy.current) { again.current = true; return; }
    busy.current = true;
    try {
      let tries = 0;
      do {
        again.current = false; tries++;
        const [t, g, h, p, cfg, rs] = await Promise.all([
          wdb.from('wd_tables').select('*').eq('id', tableId).maybeSingle(),
          wdb.from('wd_games').select('state, rev, hand_no').eq('table_id', tableId).maybeSingle(),
          wdb.from('wd_hands').select('seat, user_id, hand_no, tiles').eq('table_id', tableId),
          wdb.from('wd_players').select('*').eq('user_id', uid).maybeSingle(),
          wdb.from('wd_settings').select('*').eq('id', 1).maybeSingle(),
          wdb.from('wd_restrictions').select('kind, until').eq('user_id', uid).is('lifted_at', null),
        ]);
        const nowMs = Date.now();
        const mine = new Set(((rs.data || []) as { kind: string; until: string | null }[]).filter(r => !r.until || Date.parse(r.until) > nowMs).map(r => r.kind));
        const c = cfg.data || {};
        const limits: TableLimits = { chat: c.chat_enabled !== false && !mine.has('chat'), emotes: c.emotes_enabled !== false && !mine.has('emotes'), slam: c.slam_enabled !== false && !mine.has('slam'), mega: c.mega_enabled !== false && !mine.has('mega'), glide: c.glide_enabled !== false && !mine.has('glide') };
        if (!alive.current) return;
        const table: WdTable | null = t.data || null;
        const st: PublicState | null = g.data ? g.data.state : null;
        const rows: (MyHand & { user_id: string | null })[] = h.data || [];
        const mineRow = rows.find(r => r.user_id === uid) || null;
        // De stand en je hand worden samen opgeslagen; lees je ze net tijdens een zet, dan nog eens
        const seatedNow = !!st && (st.seats || []).some(s => s && s.kind === 'human' && s.uid === uid);
        if (seatedNow && mineRow && mineRow.hand_no !== st!.handNo && tries < 3) { again.current = true; continue; }
        const seatsUid = (table?.seats || []).filter(Boolean).map(s => (s as { uid?: string }).uid).filter(Boolean) as string[];
        const names: Record<string, string> = {};
        const avatars: Record<string, Record<string, unknown> | null> = {};
        if (seatsUid.length) {
          const pn = await wdb.from('wd_players').select('user_id, name, avatar').in('user_id', seatsUid);
          (pn.data || []).forEach((r: { user_id: string; name: string; avatar: Record<string, unknown> | null }) => { names[r.user_id] = r.name; avatars[r.user_id] = r.avatar || null; });
        }
        const mySeat = (st?.seats || table?.seats || []).findIndex(s => s && s.kind === 'human' && s.uid === uid);
        revRef.current = g.data ? g.data.rev : -1;
        setV({
          table, st, rev: g.data ? g.data.rev : -1, names, avatars, avatarsAll: !!(cfg.data && cfg.data.avatars_for_all), me: p.data || null, mySeat, limits,
          hand: mineRow && seatedNow ? { seat: mineRow.seat, hand_no: mineRow.hand_no, tiles: mineRow.tiles } : null,
          allHands: mySeat < 0 && rows.length > 1 ? rows.map(r => ({ seat: r.seat, hand_no: r.hand_no, tiles: r.tiles })) : null,
          loading: false, missing: !table,
        });
      } while (again.current && alive.current);
    } finally { busy.current = false; }
  }, [tableId, uid]);

  // realtime: bij elke wijziging opnieuw lezen (de database stuurt alleen wat jij mag zien)
  useEffect(() => {
    alive.current = true;
    if (!tableId || !uid) return;
    load();
    const ch = wdb.channel('wegi-' + tableId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wd_games', filter: `table_id=eq.${tableId}` }, () => load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wd_hands', filter: `table_id=eq.${tableId}` }, () => load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wd_tables', filter: `id=eq.${tableId}` }, () => load())
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'wd_players', filter: `user_id=eq.${uid}` }, () => load())
      .subscribe();
    const poll = setInterval(load, POLL_MS);
    return () => { alive.current = false; clearInterval(poll); wdb.removeChannel(ch); };
  }, [tableId, uid, load]);

  // de tijd: wie meespeelt vraagt de server om de seconde te doen wat moet (bots, wachttijden)
  const playing = v.table?.status === 'playing' && v.mySeat >= 0;
  useEffect(() => {
    if (!playing || !tableId) return;
    let stop = false, running = false;
    const iv = setInterval(async () => {
      if (stop || running || document.hidden) return;
      running = true;
      try { const r = await wegi<{ changed?: boolean; rev?: number }>('tick', { table: tableId }); if (r && (r.changed || r.rev !== revRef.current)) load(); }
      catch { /* volgende keer weer */ }
      finally { running = false; }
    }, TICK_MS);
    return () => { stop = true; clearInterval(iv); };
  }, [playing, tableId, load]);

  return { ...v, reload: load };
}
