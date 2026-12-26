// Wegi v2: een tafel. Wachtruimte zolang de tafel open is, daarna de 3D-tafel.
// De 3D-tafel krijgt de openbare stand plus ALLEEN jouw stenen; elke zet gaat naar de server, die beslist.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { useWegiTable } from '@/lib/wegi/useWegiTable';
import { WegiBackground } from '@/components/wegi/WegiBackground';
import { wegi, seatName, type PublicState, type MyHand, type Seat } from '@/lib/wegi/api';
import { useTheme, tableTheme } from '@/lib/wegi/theme';

const SPEL_URL = '/wegi/spel/index.html?net=1';
const fmt = (n: number) => Number(n || 0).toLocaleString('nl-NL');

export default function WegiTable() {
  const { id } = useParams();
  const { t, i18n } = useTranslation();
  const nav = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const v = useWegiTable(id, user?.id);
  const [admin, setAdmin] = useState(false);
  // meekijken: om de 5 s melden we ons bij de server; terug komt het aantal zichtbare kijkers
  const [watchers, setWatchers] = useState(0);
  const [denied, setDenied] = useState(false);
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem('wegi-onzichtbaar') === '1'; } catch { return false; } });
  const toggleHidden = useCallback(() => setHidden(h => { const n = !h; try { localStorage.setItem('wegi-onzichtbaar', n ? '1' : '0'); } catch { /* geen opslag */ } return n; }), []);
  const tableStatus = v.table?.status;
  useEffect(() => {
    if (!id || !user || !tableStatus || tableStatus === 'closed') return;
    let stop = false;
    const ping = () => wegi<{ watchers: number }>('watch', { table: id, hidden: admin && hidden })
      .then(r => { if (!stop) { setWatchers(r.watchers || 0); setDenied(false); } })
      .catch(e => { if (!stop && /meekijken/.test(String((e as Error).message))) setDenied(true); });
    ping(); const iv = setInterval(ping, 5000);
    return () => { stop = true; clearInterval(iv); };
  }, [id, user, tableStatus, admin, hidden]);

  useEffect(() => {
    if (!user) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (supabase.rpc as any)('has_role', { _user_id: user.id, _role: 'admin' }).then((r: { data: boolean }) => setAdmin(!!r.data)).catch(() => {});
  }, [user]);

  if (authLoading) return <Shell><p className="text-white/70">{t('wegiTafel.laden')}</p></Shell>;
  if (!user) return <Shell><p>{t('wegiTafel.eerstInloggen')}</p><Button asChild><Link to="/auth">{t('wegiTafel.inloggen')}</Link></Button></Shell>;
  if (v.loading) return <Shell><p className="text-white/70">{t('wegiTafel.laden')}</p></Shell>;
  if (v.missing || !v.table) return <Shell><h2 className="text-xl font-bold">{t('wegiTafel.bestaatNiet')}</h2><Button asChild><Link to="/wegi">{t('wegiTafel.naarLobby')}</Link></Button></Shell>;

  const tb = v.table;
  const eye: Eye = { n: watchers, admin, spectator: v.mySeat < 0 && !(tb.seats || []).some(x => x && x.kind === 'human' && x.uid === user.id), hidden, toggle: toggleHidden };
  if (denied && !admin && eye.spectator && tb.status !== 'closed') return <Shell><p>{t('wegiLobby.magNietKijken')}</p><Button asChild><Link to="/wegi">{t('wegiTafel.naarLobby')}</Link></Button></Shell>;
  if (tb.status === 'closed') return (
    <Shell>
      <h2 className="text-xl font-bold">{t('wegiTafel.gesloten')}</h2>
      <p className="text-white/70">{t('wegiTafel.reden.' + (tb.reason || 'inactief'), { defaultValue: '' })}</p>
      {v.st?.log?.[0] ? <p className="text-sm">{String(v.st.log[0])}</p> : null}
      <Button asChild><Link to="/wegi">{t('wegiTafel.naarLobby')}</Link></Button>
    </Shell>
  );
  if (tb.status === 'open' || !v.st) return <WaitingRoom v={v} uid={user.id} admin={admin} eye={eye} onGone={() => nav('/wegi')} />;
  return <Table3D v={v} uid={user.id} admin={admin} eye={eye} lang={i18n.language?.startsWith('en') ? 'en' : 'nl'} />;
}

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="relative isolate min-h-screen text-white"><WegiBackground /><div className="max-w-xl mx-auto p-6 flex flex-col gap-4 items-start">{children}</div></div>;
}

type V = ReturnType<typeof useWegiTable>;
type Eye = { n: number; admin: boolean; spectator: boolean; hidden: boolean; toggle: () => void };

// Het oog: hoeveel mensen er meekijken. Een meekijkende beheerder kan kiezen of hij meetelt.
function EyeBadge({ eye }: { eye: Eye }) {
  const { t } = useTranslation();
  return (
    <>
      {eye.n > 0 ? <span className="rounded-full bg-white/10 px-3 py-1 text-sm" title={t(eye.n === 1 ? 'wegiLobby.kijkers' : 'wegiLobby.kijkersMv', { n: eye.n })}>👁 {eye.n}</span> : null}
      {eye.admin && eye.spectator ? (
        <Button size="sm" variant="secondary" onClick={eye.toggle}>{eye.hidden ? '🙈 ' + t('wegiLobby.onzichtbaar') : '👁 ' + t('wegiLobby.zichtbaar')}</Button>
      ) : null}
    </>
  );
}

// ---------- wachtruimte ----------
function WaitingRoom({ v, uid, admin, eye, onGone }: { v: V; uid: string; admin: boolean; eye: Eye; onGone: () => void }) {
  const { t } = useTranslation();
  const tb = v.table!, seats = tb.seats || [null, null, null, null];
  const isHost = tb.host === uid, mine = seats.findIndex(s => s && s.kind === 'human' && s.uid === uid);
  const [busy, setBusy] = useState(false);
  const run = async (action: string, args: Record<string, unknown>) => {
    if (busy) return; setBusy(true);
    try { await wegi(action, { table: tb.id, ...args }); await v.reload(); }
    catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  };
  const label = [t('wegiTafel.zuid'), t('wegiTafel.west'), t('wegiTafel.noord'), t('wegiTafel.oost')];
  return (
    <div className="relative isolate min-h-screen text-white">
      <WegiBackground />
      <div className="max-w-3xl mx-auto p-4 md:p-6 flex flex-col gap-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <Link to="/wegi" className="text-sm text-white/70">← {t('wegiTafel.naarLobby')}</Link>
            <h1 className="text-2xl font-bold">{tb.name}</h1>
            <p className="text-sm text-white/70">
              {tb.mode === 'wega'
                ? t('wegiTafel.infoWega', { stake: fmt(tb.stake), pass: fmt(tb.pass_fee), claim: tb.claim_sec })
                : t('wegiTafel.infoKlassiek', { target: tb.target })} · {t('wegiTafel.bots')} {tb.bot_level}
            </p>
          </div>
          <div className="flex items-center gap-2"><EyeBadge eye={eye} />{v.me ? <span className="rounded-full bg-white/10 px-3 py-1 text-sm">🪙 {fmt(v.me.coins)}</span> : null}</div>
        </div>
        <p className="rounded-lg border border-white/15 bg-w-card/45 p-3 text-sm">{tb.mode === 'wega' ? t('wegiTafel.uitlegWega') : t('wegiTafel.uitlegKlassiek')}</p>
        <div className="grid sm:grid-cols-2 gap-2">
          {seats.map((s, i) => (
            <div key={i} className="rounded-lg border border-white/15 bg-w-card/45 px-3 py-1.5 flex items-center justify-between gap-2">
              <div className="flex flex-col">
                <b className="text-sm">{s ? seatName(s, v.names) + (s.kind === 'bot' ? ' 🤖' : '') : t('wegiTafel.vrij')}</b>
                <span className="text-[11px] text-white/60">{label[i]}{tb.mode === 'wega' ? '' : ` · ${t('wegiTafel.team')} ${i % 2 + 1}`}</span>
              </div>
              <div className="flex gap-1.5">
                {!s && mine < 0 ? <Button size="sm" className="h-7 px-2.5 text-xs" disabled={busy} onClick={() => run('sit', { seat: i })}>{t('wegiTafel.zitten')}</Button> : null}
                {!s && mine >= 0 && !isHost ? <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs border-white/30 bg-white/10 text-white hover:bg-white/20" disabled={busy} onClick={() => run('sit', { seat: i })}>{t('wegiTafel.wissel')}</Button> : null}
                {!s && isHost ? <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs border-white/30 bg-white/10 text-white hover:bg-white/20" disabled={busy} onClick={() => run('setBot', { seat: i, on: true })}>+ Bot</Button> : null}
                {s && s.kind === 'bot' && isHost ? <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs border-white/30 bg-white/10 text-white hover:bg-white/20" disabled={busy} onClick={() => run('setBot', { seat: i, on: false })}>{t('wegiTafel.weg')}</Button> : null}
                {i === mine && !isHost ? <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs border-white/30 bg-white/10 text-white hover:bg-white/20" disabled={busy} onClick={() => run('stand', {})}>{t('wegiTafel.opstaan')}</Button> : null}
              </div>
            </div>
          ))}
        </div>
        <div className="flex gap-2 flex-wrap">
          {isHost
            ? <Button className="flex-1" disabled={busy} onClick={() => run('start', {})}>{t('wegiTafel.start')}</Button>
            : <div className="flex-1 rounded-lg border border-white/15 bg-w-card/45 p-3 text-sm text-white/70">{t('wegiTafel.wachtOpHost', { name: v.names[tb.host] || '…' })}</div>}
          {isHost || admin ? <Button variant="outline" className="border-white/30 bg-white/10 text-white hover:bg-white/20" disabled={busy} onClick={async () => { await run(isHost ? 'stop' : 'adminClose', {}); onGone(); }}>{t('wegiTafel.opheffen')}</Button> : null}
        </div>
      </div>
    </div>
  );
}

// ---------- de 3D-tafel ----------
// Wat de 3D-tafel krijgt: de openbare stand, plus bij 'dealt' alleen jouw eigen stenen (de rest null = onbekend)
function frameState(st: PublicState, mySeat: number, hand: MyHand | null, all: MyHand[] | null) {
  const c: PublicState = { ...st };
  delete c.log; delete c.played;
  if (mySeat >= 0) {
    if (!hand || hand.hand_no !== st.handNo) return null;   // je eigen stenen zijn er nog niet: even wachten
    c.dealt = st.seats.map((_, g) => (g === mySeat ? hand.tiles.dealt : null));
  } else if (all) {
    c.dealt = st.seats.map((_, g) => { const r = all.find(x => x.seat === g && x.hand_no === st.handNo); return r ? r.tiles.dealt : null; });
  } else c.dealt = st.seats.map(() => null);
  return c;
}

// Per stoel (vaste volgorde van de server): de avatar van de speler, of null voor een bot of lege stoel
function avatarMsg(st: PublicState, v: V) {
  return {
    avatars: st.seats.map(x => (x && x.kind === 'human' && x.uid ? v.avatars[x.uid] || null : null)),
    bots: st.seats.map(x => !!x && x.kind !== 'human'),
    avatarsAll: v.avatarsAll,
  };
}

function Table3D({ v, uid, admin, eye, lang }: { v: V; uid: string; admin: boolean; eye: Eye; lang: 'nl' | 'en' }) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const tb = v.table!, st = v.st!, me = v.mySeat;
  const frame = useRef<HTMLIFrameElement>(null), ready = useRef(false), lastSent = useRef('');
  const vr = useRef(v); vr.current = v;

  const post = useCallback((m: Record<string, unknown>) => {
    const w = frame.current?.contentWindow; if (w && ready.current) w.postMessage({ wegi: 1, ...m }, window.location.origin);
  }, []);
  const blind = !(me < 0 && v.allHands);   // alleen een meekijkende beheerder ziet alles
  const view = useMemo(() => frameState(st, me, v.hand, v.allHands), [st, me, v.hand, v.allHands]);

  // nieuwe stand naar de 3D-tafel
  useEffect(() => {
    if (!view) return;
    const key = v.rev + ':' + (v.hand ? v.hand.hand_no + JSON.stringify(v.hand.tiles.now) : '');
    if (key === lastSent.current) return;
    lastSent.current = key; post({ type: 'state', st: view });
  }, [view, v.rev, v.hand, post]);
  useEffect(() => { if (v.me) post({ type: 'coins', n: v.me.coins }); }, [v.me, post]);
  // avatars van de spelers aan tafel: bij elke wijziging naar de 3D-tafel
  const avKey = JSON.stringify(avatarMsg(st, v));
  const lastAv = useRef('');
  useEffect(() => { if (!ready.current || avKey === lastAv.current) return; lastAv.current = avKey; post({ type: 'avatars', ...avatarMsg(st, vr.current) }); }, [avKey, post]);

  const act = useCallback(async (a: Record<string, unknown>) => {
    try { await wegi('act', { table: tb.id, act: a }); vr.current.reload(); }
    catch (e) {
      toast.error((e as Error).message);
      const cur = vr.current, f = cur.st && frameState(cur.st, cur.mySeat, cur.hand, cur.allHands);
      if (f) post({ type: 'state', st: f });   // de tafel weer gelijk zetten met de server
    }
  }, [tb.id, post]);

  // berichten van de 3D-tafel
  useEffect(() => {
    const on = (e: MessageEvent) => {
      const m = e.data; if (!m || !m.wegi || !frame.current || e.source !== frame.current.contentWindow) return;
      const cur = vr.current, s = cur.st; if (!s) return;
      if (m.type === 'ready') {
        ready.current = true; lastSent.current = '';
        const f = frameState(s, cur.mySeat, cur.hand, cur.allHands);
        post({ type: 'init', lang, admin, blind: !(cur.mySeat < 0 && cur.allHands), mySeat: cur.mySeat, ...avatarMsg(s, cur),
          names: s.seats.map(x => seatName(x, cur.names)), empty: s.seats.map(x => !x),
          target: s.target, mode: s.mode, stake: s.stake || 0, coins: cur.me ? cur.me.coins : 0, limits: cur.limits, look: cur.table?.look || undefined, theme: tableTheme(themeNow.current), st: f || undefined });
        return;
      }
      if (m.type === 'avatar' && cur.mySeat >= 0) {   // je eigen avatar bewaren, zodat iedereen hem ziet
        wegi('avatar', { cfg: m.cfg ?? null }).then(() => vr.current.reload(), (e) => toast.error((e as Error).message));
        return;
      }
      if (cur.mySeat < 0) return;   // meekijken: niets versturen
      if (m.type === 'peekDeal' && admin) {   // beheerder aan tafel: verdeling ophalen om tijdens het pakken open te zien
        wegi<{ hand: number; dealt: number[][][]; closed: number[][] }>('peekDeal', { table: tb.id })
          .then(r => post({ type: 'deal', id: m.id, ok: true, ...r }), (e) => post({ type: 'deal', id: m.id, ok: false, error: (e as Error).message }));
        return;
      }
      if (m.type === 'choose' && admin && m.hand === s.handNo) {   // beheerder kiest een steen (en geeft er een eigen voor terug)
        wegi('act', { table: tb.id, act: { type: 'choose', take: m.take, give: m.give } })
          .then(() => { post({ type: 'chosen', id: m.id, ok: true }); vr.current.reload(); }, (e) => post({ type: 'chosen', id: m.id, ok: false, error: (e as Error).message }));
        return;
      }
      if (m.type === 'move' && m.hand === s.handNo) act({ type: m.foul ? 'foul' : 'play', tile: [m.a, m.b], side: m.side, fx: m.fx });
      else if (m.type === 'rdy') act({ type: 'ready' });
      else if (m.type === 'next') act({ type: 'next' });
      else if (m.type === 'picked' && m.hand === s.handNo) act({ type: 'picked' });
      else if (m.type === 'again') nav('/wegi');
      else if (m.type === 'chat') wegi('emote', { table: tb.id, text: String(m.text).slice(0, 40) }).catch((e) => toast.error((e as Error).message));
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, [act, post, lang, admin, nav, tb.id]);

  // emotes en praatjes: de server schrijft ze weg (na controle), iedereen die de tafel mag zien krijgt ze live
  useEffect(() => {
    const c = supabase.channel('wegi-chat-' + tb.id).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'wd_chat', filter: `table_id=eq.${tb.id}` }, ({ new: row }) => {
      const r = row as { seat?: number; text?: string };
      if (r && typeof r.seat === 'number') post({ type: 'chat', seat: r.seat, text: String(r.text || '').slice(0, 40) });
    }).subscribe();
    return () => { supabase.removeChannel(c); };
  }, [tb.id, post]);
  // het thema van de site naar de 3D-tafel
  const theme = useTheme();
  const themeNow = useRef(theme); themeNow.current = theme;
  useEffect(() => { post({ type: 'theme', theme: tableTheme(theme) }); }, [theme, post]);
  // het uiterlijk dat de maker van de tafel koos
  const lookKey = JSON.stringify(v.table?.look || {});
  useEffect(() => { if (lookKey !== '{}') post({ type: 'look', look: JSON.parse(lookKey) }); }, [lookKey, post]);
  // wat jij mag (chat, emotes, Slam/Mega/Glijden): bij elke wijziging naar de 3D-tafel
  const limKey = JSON.stringify(v.limits);
  useEffect(() => { post({ type: 'limits', limits: vr.current.limits }); }, [limKey, post]);
  // van tafel gehaald door het beheer
  const wasSeated = useRef(me >= 0);
  useEffect(() => {
    if (wasSeated.current && me < 0 && tb.status === 'playing') toast.warning(t('wegiTafel.vanTafel'));
    wasSeated.current = me >= 0;
  }, [me, tb.status, t]);

  // verlaten en stoppen: eerst tikken = "Zeker?", binnen 6 s nog eens = doen
  const [armed, setArmed] = useState<{ id: string; until: number } | null>(null);
  const isOver = st.over || st.phase === 'gameEnd' || tb.status !== 'playing';
  const inHand = st.phase === 'claim' || st.phase === 'play';
  const wegaFine = fmt((st.stake || 0) * Math.max(1, st.seats.filter(Boolean).length - 1));
  const armText = (bid: string) => bid === 'close' ? t('wegiLobby.zekerSluitenBeheer') : bid === 'leave'
    ? (st.mode === 'wega' ? t('wegiTafel.zekerBoete', { n: wegaFine }) + (inHand ? ' ' + t('wegiTafel.enHand') : '') : t('wegiTafel.zekerPartij'))
    : (st.mode === 'wega' ? (inHand && me >= 0 ? t('wegiTafel.zekerBoete', { n: wegaFine }) : t('wegiTafel.zekerStop')) : (me >= 0 ? t('wegiTafel.zekerTeam') : t('wegiTafel.zekerStop')));
  const tap = async (bid: string) => {
    if (armed && armed.id === bid && Date.now() < armed.until) {
      setArmed(null);
      try { await wegi(bid === 'leave' ? 'leave' : bid === 'close' ? 'adminClose' : 'stop', { table: tb.id }); nav('/wegi'); } catch (e) { toast.error((e as Error).message); }
      return;
    }
    setArmed({ id: bid, until: Date.now() + 6000 }); toast(armText(bid) + ' · ' + t('wegiTafel.nogEens'));
    setTimeout(() => setArmed(a => (a && a.id === bid && Date.now() >= a.until ? null : a)), 6100);
  };
  const on = (bid: string) => !!armed && armed.id === bid && Date.now() < armed.until;

  const names = st.seats.map(x => seatName(x, v.names));
  return (
    <div className="min-h-screen bg-black text-white flex flex-col">
      <div className="flex items-center justify-between flex-wrap gap-2 px-3 py-2 bg-neutral-900">
        <div className="flex items-center gap-3"><Link to="/wegi" className="text-sm opacity-80">← {t('wegiTafel.naarLobby')}</Link><b>{tb.name}</b></div>
        <div className="flex items-center gap-2 flex-wrap text-sm">
          <EyeBadge eye={eye} />
          {st.mode === 'wega'
            ? <><span className="rounded-full bg-w-gold/30 px-3 py-1">{t('wegiTafel.potPill', { stake: fmt(st.stake), pass: fmt(st.passFee || 0) })}</span>
                {v.me ? <span className="rounded-full bg-white/10 px-3 py-1">🪙 {fmt(v.me.coins)}</span> : null}
                {st.official === false ? <span className="rounded-full bg-white/10 px-3 py-1">{t('wegiTafel.oefenen')}</span> : null}</>
            : <><span className="rounded-full bg-w-accent/30 px-3 py-1">{t('wegiTafel.team')} 1 ({names[0]} & {names[2]}): {st.score?.[0] ?? 0}</span>
                <span className="rounded-full bg-teal-600/30 px-3 py-1">{t('wegiTafel.team')} 2 ({names[1]} & {names[3]}): {st.score?.[1] ?? 0}</span>
                <span className="rounded-full bg-white/10 px-3 py-1">{t('wegiTafel.tot', { n: st.target })}</span></>}
          {me < 0 ? <span className="rounded-full bg-white/10 px-3 py-1">{t('wegiTafel.meekijken')}</span> : null}
          {!isOver && me >= 0 ? <Button size="sm" variant={on('leave') ? 'destructive' : 'secondary'} onClick={() => tap('leave')}>{on('leave') ? t('wegiTafel.zeker') : t('wegiTafel.verlaten')}</Button> : null}
          {!isOver && tb.host === uid ? <Button size="sm" variant={on('stop') ? 'destructive' : 'secondary'} onClick={() => tap('stop')}>{on('stop') ? t('wegiTafel.zeker') : t('wegiTafel.stoppen')}</Button> : null}
          {!isOver && admin && tb.host !== uid ? <Button size="sm" variant={on('close') ? 'destructive' : 'secondary'} onClick={() => tap('close')}>{on('close') ? t('wegiTafel.zeker') : t('wegiLobby.sluiten')}</Button> : null}
        </div>
      </div>
      <div className="relative flex-1 min-h-[420px]">
        <iframe ref={frame} src={SPEL_URL} title={t('wegiTafel.titel3d')} className="absolute inset-0 w-full h-full border-0" allow="autoplay; fullscreen" />
        <ClaimBar st={st} canClaim={me >= 0} onClaim={() => act({ type: 'claim' })} />
        {me >= 0 && !view ? <div className="absolute top-3 left-1/2 -translate-x-1/2 rounded bg-black/70 px-3 py-1 text-sm">{t('wegiTafel.stenenLaden')}</div> : null}
      </div>
      {blind ? null : <div className="px-3 py-1 text-xs bg-red-900">{t('wegiTafel.beheerZiet')}</div>}
    </div>
  );
}

// Wega: de steen die nu wordt afgeroepen. Heb jij hem? Claim binnen de claimtijd en jij begint.
function ClaimBar({ st, canClaim, onClaim }: { st: PublicState; canClaim: boolean; onClaim: () => void }) {
  const { t } = useTranslation();
  const c = st.mode === 'wega' && st.phase === 'claim' ? st.called : null;
  const key = c ? `${st.handNo}:${st.callIdx}:${st.callAt}` : '';
  const [shownKey, setShownKey] = useState('');
  useEffect(() => { setShownKey(key); }, [key]);
  if (!c) return null;
  return (
    <div role="status" className="absolute left-1/2 -translate-x-1/2 top-3 rounded-2xl bg-black/80 px-4 py-2 flex flex-col gap-1 min-w-[260px]">
      <div className="flex items-center gap-3 justify-center">
        <span>📣 {t('wegiTafel.afgeroepen')}</span>
        <span className="rounded bg-white text-black font-bold px-2">{c[0]}|{c[1]}</span>
        {canClaim ? <Button size="sm" onClick={onClaim}>{t('wegiTafel.claim')}</Button> : null}
      </div>
      <div className="h-1 bg-white/20 rounded overflow-hidden">
        <i key={shownKey} className="block h-full bg-w-accent" style={{ animation: `wegiClaim ${st.claimMs || 5000}ms linear forwards` }} />
      </div>
      <style>{'@keyframes wegiClaim{from{width:100%}to{width:0%}}'}</style>
    </div>
  );
}

export type { Seat };
