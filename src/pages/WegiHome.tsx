// Wegi v2: de lobby. Tafels maken, aanschuiven en meekijken. Alles wat telt gebeurt op de server.
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { WegiLayout, fmt, card, type WegiCtx } from '@/components/wegi/WegiLayout';
import { wdb, wegi, type WdTable, type Seat } from '@/lib/wegi/api';

export default function WegiHome() {
  return <WegiLayout>{c => <Lobby c={c} />}</WegiLayout>;
}

function Lobby({ c }: { c: WegiCtx }) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const [tables, setTables] = useState<WdTable[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const tl = await wdb.from('wd_tables').select('*').in('status', ['open', 'playing']).order('created_at', { ascending: false }).limit(60);
    const rows: WdTable[] = tl.data || [];
    setTables(rows);
    const uids = [...new Set(rows.flatMap(r => [r.host, ...(r.seats || []).map(s => (s && s.kind === 'human' ? s.uid : null))]).filter(Boolean))] as string[];
    if (uids.length) {
      const p = await wdb.from('wd_players').select('user_id, name').in('user_id', uids);
      const m: Record<string, string> = {}; (p.data || []).forEach((r: { user_id: string; name: string }) => { m[r.user_id] = r.name; }); setNames(m);
    }
  }, []);

  useEffect(() => {
    load(); wegi('sweep').catch(() => {});
    const ch = wdb.channel('wegi-lobby').on('postgres_changes', { event: '*', schema: 'public', table: 'wd_tables' }, () => load()).subscribe();
    const iv = setInterval(load, 6000);
    return () => { clearInterval(iv); wdb.removeChannel(ch); };
  }, [load]);

  const run = async (fn: () => Promise<void>) => { if (busy) return; setBusy(true); try { await fn(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } };
  const mineAt = (tb: WdTable) => (tb.seats || []).some(s => s && s.kind === 'human' && s.uid === c.uid);
  const join = (tb: WdTable) => run(async () => {
    if (!mineAt(tb)) {
      const free = (tb.seats || []).findIndex(s => !s); if (free < 0) throw new Error(t('wegiLobby.vol'));
      await wegi('sit', { table: tb.id, seat: free });
    }
    nav('/wegi/tafel/' + tb.id);
  });

  // Sluiten: de eigenaar stopt (zoals in de tafel), een beheerder sluit zonder boete. Twee keer tikken om te bevestigen.
  const [armed, setArmed] = useState<{ id: string; until: number } | null>(null);
  const canClose = (tb: WdTable) => tb.host === c.uid || c.admin;
  const close = (tb: WdTable) => {
    if (armed && armed.id === tb.id && Date.now() < armed.until) {
      setArmed(null);
      run(async () => { await wegi(tb.host === c.uid ? 'stop' : 'adminClose', { table: tb.id }); toast.success(t('wegiLobby.gesloten')); await load(); });
      return;
    }
    setArmed({ id: tb.id, until: Date.now() + 6000 });
    toast(tb.host === c.uid && tb.status === 'playing' && tb.mode === 'wega' ? t('wegiLobby.zekerSluitenBoete') : t('wegiLobby.zekerSluiten'));
    setTimeout(() => setArmed(a => (a && a.id === tb.id && Date.now() >= a.until ? null : a)), 6100);
  };
  const closeProps = (tb: WdTable) => canClose(tb) ? { onClose: () => close(tb), closeArmed: !!armed && armed.id === tb.id && Date.now() < armed.until } : {};

  const open = tables.filter(x => x.status === 'open'), playing = tables.filter(x => x.status === 'playing');
  const offline = c.settings && !c.settings.online_allowed;
  return (
    <>
      {offline ? <div className={card + ' border-yellow-500/50'}>{t('wegiLobby.onlineUit')}</div> : null}
      <NewTable c={c} busy={busy} onCreate={a => run(async () => { const r = await wegi<{ table: string }>('createTable', a); nav('/wegi/tafel/' + r.table); })} />
      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-bold">{t('wegiLobby.openTafels')}</h2>
        {open.length ? open.map(tb => <TableRow key={tb.id} tb={tb} names={names} mine={mineAt(tb)} busy={busy} {...closeProps(tb)}
          action={mineAt(tb) ? t('wegiLobby.naarTafel') : t('wegiLobby.aanschuiven')} onAction={() => join(tb)} />)
          : <p className="text-sm text-white/60">{t('wegiTafel.geenTafels')}</p>}
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-bold">{t('wegiLobby.bezig')}</h2>
        {playing.length ? playing.map(tb => <TableRow key={tb.id} tb={tb} names={names} mine={mineAt(tb)} busy={busy} {...closeProps(tb)}
          action={mineAt(tb) ? t('wegiLobby.terug') : (tb.allow_watch !== false || c.admin) ? t('wegiLobby.meekijken') : ''} onAction={() => nav('/wegi/tafel/' + tb.id)} />)
          : <p className="text-sm text-white/60">{t('wegiLobby.niemandSpeelt')}</p>}
      </section>
    </>
  );
}

function TableRow({ tb, names, mine, busy, action, onAction, onClose, closeArmed }: { tb: WdTable; names: Record<string, string>; mine: boolean; busy: boolean; action: string; onAction: () => void; onClose?: () => void; closeArmed?: boolean }) {
  const { t } = useTranslation();
  const seats = tb.seats || [null, null, null, null];
  const who = (s: Seat) => !s ? t('wegiTafel.vrij') : s.kind === 'bot' ? `🤖 ${s.name}` : (names[s.uid] || '…');
  return (
    <div className={card + ' flex flex-wrap items-center justify-between gap-3' + (mine ? ' border-yellow-400/60' : '')}>
      <div className="flex flex-col">
        <b>{tb.name}</b>
        <span className="text-xs text-white/70">
          {tb.mode === 'wega' ? t('wegiTafel.infoWega', { stake: fmt(tb.stake), pass: fmt(tb.pass_fee), claim: tb.claim_sec }) : t('wegiTafel.infoKlassiek', { target: tb.target })}
          {' · '}{t('wegiLobby.host', { name: names[tb.host] || '…' })}{tb.allow_watch === false ? ' · 🚫👁' : ''}
        </span>
        <span className="text-xs text-white/80 mt-1">{seats.map(who).join(' · ')}</span>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-sm text-white/70">{seats.filter(Boolean).length}/4</span>
        {action ? <Button size="sm" disabled={busy} onClick={onAction}>{action}</Button> : <span className="text-xs text-white/60">{t('wegiLobby.geenKijkers')}</span>}
        {onClose ? <Button size="sm" variant={closeArmed ? 'destructive' : 'outline'} className={closeArmed ? '' : 'border-white/30 bg-white/10 text-white hover:bg-white/20'} disabled={busy} onClick={onClose}>{closeArmed ? t('wegiTafel.zeker') : t('wegiLobby.sluiten')}</Button> : null}
      </div>
    </div>
  );
}

function NewTable({ c, busy, onCreate }: { c: WegiCtx; busy: boolean; onCreate: (a: Record<string, unknown>) => void }) {
  const { t } = useTranslation();
  const stakes = c.settings?.wega_stakes?.length ? c.settings.wega_stakes : [10, 25, 50, 100];
  const claims = c.settings?.wega_claim_secs?.length ? c.settings.wega_claim_secs : [3, 5, 8];
  const wegaOn = !c.settings || c.settings.wega_enabled;
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [mode, setMode] = useState<'klassiek' | 'wega'>('klassiek');
  const [target, setTarget] = useState(10), [stake, setStake] = useState(stakes[0]), [passPct, setPassPct] = useState(25);
  const [claimSec, setClaimSec] = useState(claims.includes(5) ? 5 : claims[0]), [readyAll, setReadyAll] = useState(true), [level, setLevel] = useState('normaal'), [allowWatch, setAllowWatch] = useState(true);
  const [quote, setQuote] = useState<{ passFee: number; need: number } | null>(null);

  useEffect(() => {
    if (mode !== 'wega' || !open) return;
    let stop = false;
    const tm = setTimeout(() => { wegi<{ passFee: number; need: number }>('quote', { stake, passPct }).then(q => { if (!stop) setQuote(q); }).catch(() => {}); }, 200);
    return () => { stop = true; clearTimeout(tm); };
  }, [mode, stake, passPct, open]);

  if (!open) return <div><Button onClick={() => setOpen(true)}>+ {t('wegiTafel.nieuweTafel')}</Button></div>;
  const sel = 'rounded-md border border-white/20 bg-black/40 px-2 py-1.5 text-sm';
  const lab = 'flex flex-col text-xs gap-1 text-white/80';
  const coins = c.me.coins;
  return (
    <form className={card + ' flex flex-col gap-3'} onSubmit={e => { e.preventDefault(); onCreate({ name, mode, target, stake, passPct, claimSec, readyAll, level, allowWatch }); }}>
      <div className="flex flex-wrap gap-3 items-end">
        <label className={lab}>{t('wegiLobby.naamTafel')}<Input className="text-black h-9 w-52" value={name} maxLength={30} onChange={e => setName(e.target.value)} placeholder={t('wegiLobby.tafelVan', { name: c.me.name })} /></label>
        <label className={lab}>{t('wegiTafel.spel')}
          <select className={sel} value={mode} onChange={e => setMode(e.target.value as 'klassiek' | 'wega')}><option value="klassiek">{t('wegiTafel.klassiek')}</option>{wegaOn ? <option value="wega">Wega di sen</option> : null}</select></label>
        {mode === 'klassiek'
          ? <label className={lab}>{t('wegiTafel.spelenTot')}<select className={sel} value={target} onChange={e => setTarget(+e.target.value)}>{[5, 10, 15, 20].map(n => <option key={n} value={n}>{n}</option>)}</select></label>
          : <>
            <label className={lab}>{t('wegiTafel.potprijs')}<select className={sel} value={stake} onChange={e => setStake(+e.target.value)}>{stakes.map(n => <option key={n} value={n}>{fmt(n)}</option>)}</select></label>
            <label className={lab}>{t('wegiLobby.pasgeld')}<select className={sel} value={passPct} onChange={e => setPassPct(+e.target.value)}>{[10, 25, 50].map(n => <option key={n} value={n}>{n}%</option>)}</select></label>
            <label className={lab}>{t('wegiLobby.claimtijd')}<select className={sel} value={claimSec} onChange={e => setClaimSec(+e.target.value)}>{claims.map(n => <option key={n} value={n}>{n} s</option>)}</select></label>
          </>}
        <label className={lab}>{t('wegiTafel.bots')}<select className={sel} value={level} onChange={e => setLevel(e.target.value)}>{['makkelijk', 'normaal', 'moeilijk', 'expert'].map(n => <option key={n} value={n}>{t('wegiTafel.niveau.' + n)}</option>)}</select></label>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={allowWatch} onChange={e => setAllowWatch(e.target.checked)} />{t('wegiLobby.kijkersToestaan')}</label>
      {mode === 'wega' ? <>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={readyAll} onChange={e => setReadyAll(e.target.checked)} />{t('wegiLobby.iedereenKlaar')}</label>
        {quote ? <p className="text-sm text-white/80">
          {t('wegiLobby.pasgeldIs', { n: fmt(quote.passFee) })} <b>{t('wegiLobby.minimaal', { n: fmt(quote.need) })}</b>{' '}
          {coins >= quote.need ? t('wegiLobby.kunSpelen', { worst: Math.floor(coins / quote.need), gewoon: Math.floor(coins / stake), stake: fmt(stake) }) : t('wegiLobby.teWeinig')}
        </p> : null}
      </> : null}
      <div className="flex gap-2"><Button type="submit" disabled={busy}>{t('wegiLobby.maak')}</Button><Button type="button" variant="ghost" onClick={() => setOpen(false)}>{t('wegiLobby.annuleer')}</Button></div>
    </form>
  );
}
