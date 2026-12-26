// Wegi v2: de lobby. Tafels maken, aanschuiven en meekijken. Alles wat telt gebeurt op de server.
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { WegiLayout, fmt, card, type WegiCtx } from '@/components/wegi/WegiLayout';
import { wdb, wegi, type WdTable, type Seat, type TableLook } from '@/lib/wegi/api';
import { Users, Coins, Check } from 'lucide-react';
import { ghostTables, isGhostId } from '@/lib/wegi/ghosts';
import { useGhostCfg, useGhostList, useNow } from '@/lib/wegi/useGhosts';

export default function WegiHome() {
  return <WegiLayout>{c => <Lobby c={c} />}</WegiLayout>;
}

function Lobby({ c }: { c: WegiCtx }) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const [tables, setTables] = useState<WdTable[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);   // zolang je een tafel maakt: alleen het formulier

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
    if (isGhostId(tb.id)) throw new Error(t('wegiLobby.vol'));   // ghost-tafel: er gebeurt niets
    if (!mineAt(tb)) {
      const free = (tb.seats || []).findIndex(s => !s); if (free < 0) throw new Error(t('wegiLobby.vol'));
      await wegi('sit', { table: tb.id, seat: free });
    }
    nav('/wegi/tafel/' + tb.id);
  });

  // Sluiten: de eigenaar stopt (zoals in de tafel), een beheerder sluit zonder boete. Twee keer tikken om te bevestigen.
  const [armed, setArmed] = useState<{ id: string; until: number } | null>(null);
  const canClose = (tb: WdTable) => !isGhostId(tb.id) && (tb.host === c.uid || c.admin);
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

  // ghost-tafels (beheer → Ghost-spelers): alleen weergave, onder de echte tafels. Een beheerder ziet er een spookje bij.
  const ghostCfg = useGhostCfg(), ghostList = useGhostList(ghostCfg.tables_on), ghostNow = useNow(5000);
  const gh = ghostTables(ghostCfg, ghostList, c.settings?.wega_stakes?.length ? c.settings.wega_stakes : [10, 25, 50, 100], !c.settings || c.settings.wega_enabled, ghostNow);
  const allNames = { ...names, ...gh.names };
  // namen aan tafel: alleen voor wie er zelf zit en voor beheerders/moderators; de rest ziet alleen hoeveel stoelen bezet zijn
  const seeNames = (tb: WdTable) => c.admin || c.mod || mineAt(tb);
  const all = [...tables, ...gh.tables.map(g => ({ ...g, name: (c.admin ? '👻 ' : '') + t('wegiLobby.tafelVan', { name: gh.names[g.host] }) }))];
  const open = all.filter(x => x.status === 'open'), playing = all.filter(x => x.status === 'playing');
  const offline = c.settings && !c.settings.online_allowed;
  return (
    <>
      {offline ? <div className={card + ' border-yellow-500/50'}>{t('wegiLobby.onlineUit')}</div> : null}
      <NewTable c={c} busy={busy} open={creating} setOpen={setCreating} onCreate={a => run(async () => { const r = await wegi<{ table: string }>('createTable', a); nav('/wegi/tafel/' + r.table); })} />
      {creating ? null : <>
      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-bold">{t('wegiLobby.openTafels')}</h2>
        {open.length ? open.map(tb => <TableRow key={tb.id} tb={tb} names={allNames} showNames={seeNames(tb)} mine={mineAt(tb)} busy={busy} {...closeProps(tb)}
          action={mineAt(tb) ? t('wegiLobby.naarTafel') : t('wegiLobby.aanschuiven')} onAction={() => join(tb)} />)
          : <p className="text-sm text-white/60">{t('wegiTafel.geenTafels')}</p>}
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-bold">{t('wegiLobby.bezig')}</h2>
        {playing.length ? playing.map(tb => <TableRow key={tb.id} tb={tb} names={allNames} showNames={seeNames(tb)} mine={mineAt(tb)} busy={busy} {...closeProps(tb)}
          action={isGhostId(tb.id) ? '' : mineAt(tb) ? t('wegiLobby.terug') : (tb.allow_watch !== false || c.admin) ? t('wegiLobby.meekijken') : ''} onAction={() => nav('/wegi/tafel/' + tb.id)} />)
          : <p className="text-sm text-white/60">{t('wegiLobby.niemandSpeelt')}</p>}
      </section>
      </>}
    </>
  );
}

function TableRow({ tb, names, showNames, mine, busy, action, onAction, onClose, closeArmed }: { tb: WdTable; names: Record<string, string>; showNames: boolean; mine: boolean; busy: boolean; action: string; onAction: () => void; onClose?: () => void; closeArmed?: boolean }) {
  const { t } = useTranslation();
  const seats = tb.seats || [null, null, null, null];
  const who = (s: Seat) => !s ? t('wegiTafel.vrij') : s.kind === 'bot' ? `🤖 ${s.name}` : (names[s.uid] || '…');
  return (
    <div className={card + ' flex flex-wrap items-center justify-between gap-3' + (mine ? ' border-w-accent/70' : '')}>
      <div className="flex flex-col">
        <b>{tb.name}</b>
        <span className="text-xs text-white/70">
          {tb.mode === 'wega' ? t('wegiTafel.infoWega', { stake: fmt(tb.stake), pass: fmt(tb.pass_fee), claim: tb.claim_sec }) : t('wegiTafel.infoKlassiek', { target: tb.target })}
          {showNames ? ' · ' + t('wegiLobby.host', { name: names[tb.host] || '…' }) : ''}{tb.allow_watch === false ? ' · 🚫👁' : ''}
        </span>
        {showNames ? <span className="text-xs text-white/80 mt-1">{seats.map(who).join(' · ')}</span> : null}
      </div>
      <div className="flex items-center gap-2">
        <span className="text-sm text-white/70">{seats.filter(Boolean).length}/4</span>
        {action ? <Button size="sm" disabled={busy} onClick={onAction}>{action}</Button> : <span className="text-xs text-white/60">{t('wegiLobby.geenKijkers')}</span>}
        {onClose ? <Button size="sm" variant={closeArmed ? 'destructive' : 'outline'} className={closeArmed ? '' : 'border-white/30 bg-white/10 text-white hover:bg-white/20'} disabled={busy} onClick={onClose}>{closeArmed ? t('wegiTafel.zeker') : t('wegiLobby.sluiten')}</Button> : null}
      </div>
    </div>
  );
}

// Tikbare keuzeknoppen in plaats van een uitklapmenu (op de telefoon geen systeemvenster)
function Chips<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { v: T; l: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs text-white/80">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
        {options.map(o => {
          const on = o.v === value;
          return (
            <button key={String(o.v)} type="button" role="radio" aria-checked={on} onClick={() => onChange(o.v)}
              className={'wchip min-h-9 rounded-full border px-3.5 text-sm font-semibold transition-colors ' + (on ? 'border-w-accent bg-w-accent text-w-ink' : 'border-white/20 bg-w-card/50 text-white/85 hover:bg-white/10')}>
              {o.l}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// De twee spellen als kaarten: wat het is in één regel
function ModeCards({ value, wegaOn, onChange }: { value: 'klassiek' | 'wega' | null; wegaOn: boolean; onChange: (m: 'klassiek' | 'wega') => void }) {
  const { t } = useTranslation();
  const items = [
    { v: 'klassiek' as const, icon: Users, title: t('wegiTafel.klassiek'), text: t('wegiLobby.modeKlassiek') },
    ...(wegaOn ? [{ v: 'wega' as const, icon: Coins, title: t('wegiTafel.wegaNaam'), text: t('wegiLobby.modeWega') }] : []),
  ];
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs text-white/80">{t('wegiTafel.spel')}</span>
      <div role="radiogroup" aria-label={t('wegiTafel.spel')} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {items.map(it => {
          const on = it.v === value, Icon = it.icon;
          return (
            <button key={it.v} type="button" role="radio" aria-checked={on} onClick={() => onChange(it.v)}
              className={'wmode relative flex items-center gap-3 rounded-xl border p-3 text-left transition-colors ' + (on ? 'border-w-accent bg-w-accent/20' : 'border-white/15 bg-w-card/45 hover:bg-white/10')}>
              <span className={'grid h-10 w-10 shrink-0 place-items-center rounded-lg ' + (on ? 'bg-w-accent text-w-ink' : 'bg-white/10 text-white/85')}><Icon className="h-5 w-5" /></span>
              <span className="flex flex-col">
                <span className="font-bold">{it.title}</span>
                <span className="text-xs text-white/70">{it.text}</span>
              </span>
              {on ? <Check className="absolute right-3 top-3 h-4 w-4 text-w-light" aria-hidden="true" /> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const NumberChips = Chips<number>;
const StringChips = Chips<string>;

// Het uiterlijk van de tafel: de maker kiest, iedereen aan de tafel ziet het. Dezelfde lijsten als de server (LOOKS).
const LOOK_OPTS: { k: keyof TableLook; ids: string[] }[] = [
  { k: 'model', ids: ['klassiek', 'cafe', 'pro', 'lounge', 'steiger', 'marmer'] },
  { k: 'table', ids: ['walnoot', 'eiken', 'mahonie', 'ebben', 'groen', 'blauw', 'rood', 'zwartvilt', 'steiger', 'marmerwit', 'marmerzwart', 'marmergroen'] },
  { k: 'tile', ids: ['ivoor', 'wit', 'zwart', 'marmer'] },
  { k: 'back', ids: ['w-groen', 'w-rood', 'w-blauw', 'w-zwart', 'curacao', 'palm', 'marmer', 'hout'] },
  { k: 'mood', ids: ['avond', 'dag', 'nacht'] },
];
// elk tafelmodel heeft een eigen standaard tafelblad (zoals op de 3D-tafel); daarna kun je het blad nog wijzigen
const MODEL_SURF: Record<string, string> = { klassiek: 'walnoot', cafe: 'eiken', pro: 'groen', lounge: 'mahonie', steiger: 'steiger', marmer: 'marmerwit' };
const LOOK_DEFAULT: TableLook = { model: 'klassiek', table: 'walnoot', tile: 'ivoor', back: 'w-groen', mood: 'avond' };
const loadLook = (): TableLook => { try { return { ...LOOK_DEFAULT, ...JSON.parse(localStorage.getItem('wegi_look') || '{}') }; } catch { return { ...LOOK_DEFAULT }; } };

// De regels van het gekozen spel: dichtgeklapt, open met één tik
function Rules({ mode }: { mode: 'klassiek' | 'wega' }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const spel = mode === 'wega' ? t('wegiTafel.wegaNaam') : t('wegiTafel.klassiek');
  return (
    <div className="flex flex-col gap-2">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="self-start rounded-full border border-white/25 bg-w-card/45 px-3.5 py-1.5 text-sm font-semibold hover:bg-white/10">
        {open ? t('wegiLobby.verbergRegels') : t('wegiLobby.toonRegels')}
      </button>
      {open ? (
        <div className="rounded-lg border border-white/15 bg-w-card/45 p-3 text-sm">
          <b className="block mb-1">{t('wegiLobby.regels', { spel })}</b>
          <ul className="list-disc pl-5 flex flex-col gap-0.5 text-white/85">
            {(t(mode === 'wega' ? 'wegiLobby.regelsWega' : 'wegiLobby.regelsKlassiek', { returnObjects: true }) as string[]).map((r, i) => <li key={i}>{r}</li>)}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

// Het uiterlijk: dichtgeklapt zie je je keuze in kleine plaatjes; met Aanpassen klap je de keuzes open
function LookPicker({ value, onChange }: { value: TableLook; onChange: (l: TableLook) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  if (!open) return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/15 bg-w-card/40 p-3">
      <span className="text-sm font-bold w-full sm:w-auto">{t('look.kop')}</span>
      <div className="flex gap-1.5">
        {LOOK_OPTS.map(o => <img key={o.k} src={`/wegi/looks/${o.k}-${value[o.k]}.jpg`} alt={t(`look.o.${o.k}.${value[o.k]}`)} title={t('look.' + o.k) + ': ' + t(`look.o.${o.k}.${value[o.k]}`)}
          className={'h-10 w-10 rounded border border-white/20 bg-w-card/45 ' + (o.k === 'tile' || o.k === 'back' ? 'object-contain' : 'object-cover')} />)}
      </div>
      <button type="button" aria-expanded={false} onClick={() => setOpen(true)} className="ml-auto rounded-full border border-white/25 bg-w-card/45 px-3.5 py-1.5 text-sm font-semibold hover:bg-white/10">{t('look.aanpassen')}</button>
    </div>
  );
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-white/15 bg-w-card/40 p-3">
      <div className="flex items-center gap-2"><span className="text-sm font-bold">{t('look.kop')}</span>
        <button type="button" aria-expanded onClick={() => setOpen(false)} className="ml-auto rounded-full bg-w-accent px-3.5 py-1.5 text-sm font-semibold text-w-ink">{t('look.klaar')}</button></div>
      {LOOK_OPTS.map(o => (
        <div key={o.k} className="flex flex-col gap-1.5">
          <span className="text-xs text-white/80">{t('look.' + o.k)}</span>
          <div role="radiogroup" aria-label={t('look.' + o.k)} className="flex gap-2 overflow-x-auto pb-1">
            {o.ids.map(id => {
              const on = value[o.k] === id;
              return (
                <button key={id} type="button" role="radio" aria-checked={on} onClick={() => onChange(o.k === 'model' ? { ...value, model: id, table: MODEL_SURF[id] || value.table } : { ...value, [o.k]: id })}
                  className={'flex w-[70px] shrink-0 flex-col items-center gap-1 rounded-lg border p-1 text-[11px] leading-tight transition-colors ' + (on ? 'border-w-accent bg-w-accent/25' : 'border-white/15 bg-w-card/45 hover:bg-white/10')}>
                  <img src={`/wegi/looks/${o.k}-${id}.jpg`} alt="" loading="lazy" className={'h-12 w-full rounded ' + (o.k === 'tile' || o.k === 'back' ? 'object-contain' : 'object-cover')} />
                  <span className="text-center">{t(`look.o.${o.k}.${id}`)}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function NewTable({ c, busy, open, setOpen, onCreate }: { c: WegiCtx; busy: boolean; open: boolean; setOpen: (o: boolean) => void; onCreate: (a: Record<string, unknown>) => void }) {
  const { t } = useTranslation();
  const stakes = c.settings?.wega_stakes?.length ? c.settings.wega_stakes : [10, 25, 50, 100];
  const claims = c.settings?.wega_claim_secs?.length ? c.settings.wega_claim_secs : [3, 5, 8];
  const wegaOn = !c.settings || c.settings.wega_enabled;
  const [name, setName] = useState('');
  const [mode, setMode] = useState<'klassiek' | 'wega' | null>(null);   // eerst het spel kiezen, dan pas opties en regels
  const [look, setLook] = useState<TableLook>(loadLook);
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
  const lab = 'flex flex-col text-xs gap-1 text-white/80';
  const coins = c.me.coins;
  return (
    <form className={card + ' flex flex-col gap-4'} onSubmit={e => {
      e.preventDefault(); if (!mode) return;
      try { localStorage.setItem('wegi_look', JSON.stringify(look)); } catch { /* geen opslag */ }
      onCreate({ name, mode, target, stake, passPct, claimSec, readyAll, level, allowWatch, look });
    }}>
      <label className={lab}>{t('wegiLobby.naamTafel')}<Input className="text-black h-9 w-full max-w-xs" value={name} maxLength={30} onChange={e => setName(e.target.value)} placeholder={t('wegiLobby.tafelVan', { name: c.me.name })} /></label>
      <ModeCards value={mode} wegaOn={wegaOn} onChange={setMode} />
      {!mode ? <p className="text-sm text-white/70">{t('wegiLobby.kiesEerstSpel')}</p> : <>
      <Rules mode={mode} />
      {mode === 'klassiek'
        ? <NumberChips label={t('wegiTafel.spelenTot')} value={target} onChange={setTarget} options={[5, 10, 15, 20].map(n => ({ v: n, l: String(n) }))} />
        : <>
          <NumberChips label={t('wegiTafel.potprijs')} value={stake} onChange={setStake} options={stakes.map(n => ({ v: n, l: fmt(n) }))} />
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            <NumberChips label={t('wegiLobby.pasgeld')} value={passPct} onChange={setPassPct} options={[10, 25, 50].map(n => ({ v: n, l: n + '%' }))} />
            <NumberChips label={t('wegiLobby.claimtijd')} value={claimSec} onChange={setClaimSec} options={claims.map(n => ({ v: n, l: n + ' s' }))} />
          </div>
        </>}
      <StringChips label={t('wegiLobby.botsNiveau')} value={level} onChange={setLevel} options={['makkelijk', 'normaal', 'moeilijk', 'expert'].map(n => ({ v: n, l: t('wegiTafel.niveau.' + n) }))} />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={allowWatch} onChange={e => setAllowWatch(e.target.checked)} />{t('wegiLobby.kijkersToestaan')}</label>
      {mode === 'wega' ? <>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={readyAll} onChange={e => setReadyAll(e.target.checked)} />{t('wegiLobby.iedereenKlaar')}</label>
        {quote ? <p className="text-sm text-white/80">
          {t('wegiLobby.pasgeldIs', { n: fmt(quote.passFee) })} <b>{t('wegiLobby.minimaal', { n: fmt(quote.need) })}</b>{' '}
          {coins >= quote.need ? t('wegiLobby.kunSpelen', { worst: Math.floor(coins / quote.need), gewoon: Math.floor(coins / stake), stake: fmt(stake) }) : t('wegiLobby.teWeinig')}
        </p> : null}
      </> : null}
      <LookPicker value={look} onChange={setLook} />
      </>}
      <div className="flex gap-2"><Button type="submit" disabled={busy || !mode}>{t('wegiLobby.maak')}</Button><Button type="button" variant="ghost" onClick={() => setOpen(false)}>{t('wegiLobby.annuleer')}</Button></div>
    </form>
  );
}
