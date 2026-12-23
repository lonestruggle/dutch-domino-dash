// Wegi v2: beheer. Voor beheerders en moderators; de server controleert bij elke actie opnieuw wat mag.
// Tabs: Overzicht · Spelers · Tafels · Instellingen (beheerder) · Logboek (beheerder).
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { supabase } from '@/integrations/supabase/client';
import { BG_KEY, WEGI_BG, loadWegiBg } from '@/components/wegi/WegiBackground';
import { DL_KEYS } from '@/pages/Download';
import { WegiLayout, fmt, card, untilText, type WegiCtx } from '@/components/wegi/WegiLayout';
import { wdb, wegi, type WdPlayer, type WdTable } from '@/lib/wegi/api';
import { activeOnly, type WdRestriction } from '@/lib/wegi/useWegiMe';
import { useOnlineCount } from '@/lib/wegi/online';
import { THEMES, applyTheme, loadTheme, saveTheme, themeById, useTheme } from '@/lib/wegi/theme';
import { GhostAdmin } from '@/components/wegi/GhostAdmin';

export default function WegiAdmin() {
  const { t } = useTranslation();
  return <WegiLayout title={t('wegiLobby.beheer')}>{c => (c.admin || c.mod) ? <Admin c={c} /> : <p>{t('wegiBeheer.geenToegang')}</p>}</WegiLayout>;
}

type Tab = 'overzicht' | 'spelers' | 'tafels' | 'instellingen' | 'ghosts' | 'log';
const KINDS = ['ban', 'chat', 'emotes', 'slam', 'mega', 'glide', 'create', 'coins', 'watch', 'avatar'];
const run = async (fn: () => Promise<unknown>, ok?: string) => { try { await fn(); if (ok) toast.success(ok); return true; } catch (e) { toast.error((e as Error).message); return false; } };
const chip = (on: boolean) => 'wchip px-3 py-1.5 rounded-full text-sm border transition ' + (on ? 'bg-w-accent text-w-ink border-w-accent font-semibold' : 'border-white/25 hover:bg-white/10');
type Names = Record<string, string>;

// twee keer tikken = doen (binnen 5 s)
function useArm() {
  const [armed, setArmed] = useState<{ id: string; until: number } | null>(null);
  return (id: string, fn: () => void) => {
    if (armed && armed.id === id && Date.now() < armed.until) { setArmed(null); fn(); }
    else setArmed({ id, until: Date.now() + 5000 });
  };
}

function Admin({ c }: { c: WegiCtx }) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>('overzicht');
  const [focus, setFocus] = useState<string | null>(null);   // speler die je opent vanuit Overzicht of Tafels
  const tabs: Tab[] = c.admin ? ['overzicht', 'spelers', 'tafels', 'instellingen', 'ghosts', 'log'] : ['overzicht', 'spelers', 'tafels'];
  const open = (uid: string) => { setFocus(uid); setTab('spelers'); };
  return (
    <>
      <div className="flex gap-2 flex-wrap items-center">
        {tabs.map(k => <Button key={k} size="sm" variant={tab === k ? 'default' : 'secondary'} onClick={() => setTab(k)}>{t('bh.tab_' + k)}</Button>)}
        <span className="ml-auto text-xs text-white/60">{c.admin ? t('bh.jijBeheerder') : t('bh.jijModerator')}</span>
      </div>
      {tab === 'overzicht' ? <Overview c={c} open={open} go={setTab} />
        : tab === 'spelers' ? <Players c={c} focus={focus} setFocus={setFocus} />
        : tab === 'tafels' ? <Tables c={c} open={open} />
        : tab === 'instellingen' ? <Settings c={c} />
        : tab === 'ghosts' ? (c.admin ? <GhostAdmin /> : null)
        : <Log />}
    </>
  );
}

// ---------------------------------------------------------------- overzicht
function Overview({ c, open, go }: { c: WegiCtx; open: (uid: string) => void; go: (t: Tab) => void }) {
  const { t, i18n } = useTranslation();
  const online = useOnlineCount();
  const [n, setN] = useState({ open: 0, playing: 0, players: 0 });
  const [rs, setRs] = useState<WdRestriction[]>([]);
  const [names, setNames] = useState<Names>({});
  const [adm, setAdm] = useState<Set<string>>(new Set());
  const load = useCallback(async () => {
    setAdm(await adminIds());
    const [tb, pl, r] = await Promise.all([
      wdb.from('wd_tables').select('status').in('status', ['open', 'playing']),
      wdb.from('wd_players').select('user_id', { count: 'exact', head: true }),
      wdb.from('wd_restrictions').select('*').is('lifted_at', null).order('created_at', { ascending: false }).limit(200),
    ]);
    const rows = (tb.data || []) as { status: string }[];
    setN({ open: rows.filter(x => x.status === 'open').length, playing: rows.filter(x => x.status === 'playing').length, players: pl.count || 0 });
    const act = activeOnly(r.data || []); setRs(act);
    setNames(await nameMap(act.flatMap(x => [x.user_id, x.created_by || ''])));
  }, []);
  useEffect(() => { load(); const iv = setInterval(load, 15000); return () => clearInterval(iv); }, [load]);
  const maint = !!c.settings?.maintenance;
  const tile = (label: string, v: number | string, on?: () => void) => (
    <button onClick={on} className={card + ' text-left flex flex-col ' + (on ? 'hover:bg-white/10' : 'cursor-default')}><span className="text-xs text-white/70">{label}</span><b className="text-2xl">{v}</b></button>
  );
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {tile(t('bh.online'), online)}
        {tile(t('bh.tafelsOpen'), n.open, () => go('tafels'))}
        {tile(t('bh.tafelsBezig'), n.playing, () => go('tafels'))}
        {tile(t('bh.spelers'), fmt(n.players), () => go('spelers'))}
        {tile(t('bh.beperkingen'), rs.length)}
      </div>
      <div className={card + ' flex flex-wrap items-center gap-3 ' + (maint ? 'border-sky-300/60' : '')}>
        <span className="text-xl">🛠️</span>
        <div className="flex flex-col"><b>{t('bh.onderhoud')}: {maint ? t('bh.aan') : t('bh.uit')}</b><span className="text-xs text-white/70">{t('bh.onderhoudUitleg')}</span></div>
        {c.admin ? <Button className="ml-auto" size="sm" variant={maint ? 'secondary' : 'destructive'} onClick={() => run(async () => { await wegi('adminSettings', { maintenance: !maint }); await c.reload(); }, t('bh.opgeslagen'))}>{maint ? t('bh.onderhoudUit') : t('bh.onderhoudAan')}</Button> : null}
      </div>
      <div className={card + ' flex flex-col gap-2'}>
        <h3 className="font-bold">{t('bh.actieveBeperkingen')}</h3>
        {!rs.length ? <p className="text-sm text-white/60">{t('bh.geenBeperkingen')}</p> : rs.map(r => (
          <div key={r.id} className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-2 text-sm">
            <button className="font-semibold underline-offset-2 hover:underline" onClick={() => open(r.user_id)}>{names[r.user_id] || '…'}</button>
            <span className="rounded bg-white/10 px-2">{t('beperking.k_' + r.kind)}</span>
            <span className="text-white/70">{untilText(t, r.until, i18n.language)}</span>
            {r.reason ? <span className="text-white/70">· {r.reason}</span> : null}
            <span className="text-xs text-white/50">{t('bh.door', { n: names[r.created_by || ''] || '?' })}</span>
            {c.admin || !adm.has(r.created_by || '') ? <Button size="sm" variant="secondary" className="ml-auto h-7" onClick={() => run(async () => { await wegi('modLift', { id: r.id }); await load(); }, t('bh.opgeheven'))}>{t('bh.opheffen')}</Button> : <span className="ml-auto text-xs text-white/50">{t('bh.alleenBeheerderOpheffen')}</span>}
          </div>))}
      </div>
    </div>
  );
}

async function adminIds(): Promise<Set<string>> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ro = await (supabase.from as any)('user_roles').select('user_id').eq('role', 'admin');
  return new Set(((ro.data || []) as { user_id: string }[]).map(x => x.user_id));
}
async function nameMap(ids: string[]): Promise<Names> {
  const u = [...new Set(ids.filter(Boolean))]; if (!u.length) return {};
  const p = await wdb.from('wd_players').select('user_id, name').in('user_id', u);
  const m: Names = {}; (p.data || []).forEach((x: { user_id: string; name: string }) => { m[x.user_id] = x.name; }); return m;
}

// ---------------------------------------------------------------- spelers
type Role = 'user' | 'moderator' | 'admin';
function Players({ c, focus, setFocus }: { c: WegiCtx; focus: string | null; setFocus: (u: string | null) => void }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<WdPlayer[]>([]);
  const [roles, setRoles] = useState<Record<string, Role>>({});
  const [rs, setRs] = useState<WdRestriction[]>([]);
  const load = useCallback(async () => {
    let r = wdb.from('wd_players').select('*').order('created_at', { ascending: false }).limit(200);
    if (q.trim()) r = r.ilike('name', `%${q.trim()}%`);
    const [d, ro, re] = await Promise.all([
      r,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (supabase.from as any)('user_roles').select('user_id, role').in('role', ['admin', 'moderator']),
      wdb.from('wd_restrictions').select('*').is('lifted_at', null),
    ]);
    let list: WdPlayer[] = d.data || [];
    if (focus && !list.some(p => p.user_id === focus)) { const f = await wdb.from('wd_players').select('*').eq('user_id', focus).maybeSingle(); if (f.data) list = [f.data, ...list]; }
    setRows(list);
    const m: Record<string, Role> = {};
    ((ro.data || []) as { user_id: string; role: Role }[]).forEach(x => { if (m[x.user_id] !== 'admin') m[x.user_id] = x.role; });
    setRoles(m); setRs(activeOnly(re.data || []));
  }, [q, focus]);
  useEffect(() => { const tm = setTimeout(load, 250); return () => clearTimeout(tm); }, [load]);
  return (
    <div className="flex flex-col gap-2">
      <Input className="text-black max-w-xs" placeholder={t('wegiBeheer.zoek')} value={q} onChange={e => setQ(e.target.value)} />
      {rows.map(p => {
        const mine = rs.filter(r => r.user_id === p.user_id), role = roles[p.user_id] || 'user', openNow = focus === p.user_id;
        return (
          <div key={p.user_id} className={card + ' flex flex-col gap-3 ' + (openNow ? 'border-amber-300/60' : '')}>
            <button className="flex flex-wrap items-center gap-2 text-left" onClick={() => setFocus(openNow ? null : p.user_id)}>
              <b>{p.name}</b>
              {role !== 'user' ? <span className="rounded bg-amber-400/20 text-amber-200 px-2 text-xs">{t('bh.rol_' + role)}</span> : null}
              {p.user_id === c.uid ? <span className="text-xs text-white/60">({t('wegiBeheer.jij')})</span> : null}
              {p.status === 'geband' ? <span className="rounded bg-red-500/30 px-2 text-xs">{t('bh.blokVoorAltijd')}</span> : null}
              {mine.map(r => <span key={r.id} className="rounded bg-red-500/20 px-2 text-xs">{t('beperking.k_' + r.kind)}</span>)}
              <span className="ml-auto text-sm text-white/70">🪙 {fmt(p.coins)} · {t('bh.partijen', { n: fmt(p.games) })}</span>
              <span className="text-white/50">{openNow ? '▲' : '▼'}</span>
            </button>
            {openNow ? <PlayerDetail c={c} p={p} role={role} limits={mine} adm={roles} reload={load} /> : null}
          </div>
        );
      })}
      {!rows.length ? <p className="text-sm text-white/60">{t('bh.niemand')}</p> : null}
    </div>
  );
}

function PlayerDetail({ c, p, role, limits, adm, reload }: { c: WegiCtx; p: WdPlayer; role: Role; limits: WdRestriction[]; adm: Record<string, Role>; reload: () => Promise<void> }) {
  const { t, i18n } = useTranslation();
  const self = p.user_id === c.uid;
  const shielded = role === 'admin' || (role === 'moderator' && !c.admin);   // wie jij niet mag beperken
  const [kinds, setKinds] = useState<string[]>([]);
  const toggle = (k: string) => setKinds(kinds.includes(k) ? kinds.filter(x => x !== k) : [...kinds, k]);
  const [hours, setHours] = useState<number | null>(24);
  const [reason, setReason] = useState('');
  const [coins, setCoins] = useState('');
  const [pw, setPw] = useState('');
  const [email, setEmail] = useState<string | null>(null);
  const arm = useArm();
  const durs: { h: number | null; k: string }[] = [{ h: 1, k: 'd1u' }, { h: 24, k: 'd1d' }, { h: 168, k: 'd7d' }, ...(c.admin ? [{ h: null, k: 'dAltijd' }] : [])];
  const restrict = () => run(async () => { if (!kinds.length) throw new Error(t('bh.kiesIets')); await wegi('modRestrict', { player: p.user_id, kinds, hours, reason }); setReason(''); setKinds([]); await reload(); }, t('bh.beperkingGezet'));
  return (
    <div className="flex flex-col gap-4 border-t border-white/10 pt-3">
      <div className="grid sm:grid-cols-4 gap-2 text-sm">
        <span>🪙 {fmt(p.coins)}</span><span>{t('bh.partijen', { n: fmt(p.games) })}</span><span>{t('bh.gewonnen', { n: fmt(p.wins) })}</span><span>Changa: {fmt(p.changas)}</span>
      </div>

      <section className="flex flex-col gap-2">
        <h4 className="font-semibold">{t('bh.beperkingen')}</h4>
        {limits.length ? limits.map(r => (
          <div key={r.id} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="rounded bg-red-500/20 px-2">{t('beperking.k_' + r.kind)}</span>
            <span className="text-white/70">{untilText(t, r.until, i18n.language)}{r.reason ? ' · ' + r.reason : ''}</span>
            {c.admin || adm[r.created_by || ''] !== 'admin' ? <Button size="sm" variant="secondary" className="h-7" onClick={() => run(async () => { await wegi('modLift', { id: r.id }); await reload(); }, t('bh.opgeheven'))}>{t('bh.opheffen')}</Button> : <span className="text-xs text-white/50">{t('bh.alleenBeheerderOpheffen')}</span>}
          </div>)) : <p className="text-sm text-white/60">{t('bh.geenBeperkingenSpeler')}</p>}
        {self ? <p className="text-xs text-white/60">{t('bh.nietJezelf')}</p> : shielded ? <p className="text-xs text-white/60">{t('bh.beschermd')}</p> : (
          <div className="flex flex-col gap-2 rounded-lg bg-w-card/35 p-3">
            <span className="text-xs text-white/70">{t('bh.watUit')}</span>
            <div className="flex flex-wrap gap-1.5">{KINDS.map(k => <button key={k} type="button" aria-pressed={kinds.includes(k)} className={chip(kinds.includes(k))} onClick={() => toggle(k)}>{kinds.includes(k) ? '✓ ' : ''}{t('beperking.k_' + k)}</button>)}</div>
            <span className="text-xs text-white/70">{t('bh.hoeLang')}</span>
            <div className="flex flex-wrap gap-1.5">{durs.map(d => <button key={d.k} className={chip(hours === d.h)} onClick={() => setHours(d.h)}>{t('bh.' + d.k)}</button>)}</div>
            <Input className="text-black" maxLength={200} placeholder={t('bh.redenPlaceholder')} value={reason} onChange={e => setReason(e.target.value)} />
            <p className="text-xs text-white/60">{t('bh.redenUitleg')}</p>
            <div><Button variant="destructive" disabled={!kinds.length} onClick={restrict}>{kinds.length > 1 ? t('bh.zetBeperkingen', { n: kinds.length }) : kinds[0] === 'ban' ? t('bh.bannen') : t('bh.zetBeperking')}</Button></div>
          </div>
        )}
      </section>

      {c.admin && !self ? (
        <section className="flex flex-col gap-3">
          <h4 className="font-semibold">{t('bh.alleenBeheerder')}</h4>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm w-28">{t('bh.rol')}</span>
            {(['user', 'moderator', 'admin'] as Role[]).map(r => <button key={r} className={chip(role === r)} onClick={() => role !== r && arm('rol' + r, () => run(async () => { await wegi('adminRole', { player: p.user_id, role: r }); await reload(); }, t('bh.gedaan')))}>{t('bh.rol_' + r)}</button>)}
            <span className="text-xs text-white/50">{t('bh.tweeKeer')}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm w-28">Coins</span>
            <Input className="text-black h-9 w-32" placeholder="+100 / -50" value={coins} onChange={e => setCoins(e.target.value)} />
            <Button size="sm" variant="secondary" onClick={() => run(async () => { const n = Math.trunc(Number(coins)); if (!n) throw new Error(t('wegiBeheer.geefGetal')); await wegi('adminPlayer', { player: p.user_id, coins: n }); setCoins(''); await reload(); }, t('bh.gedaan'))}>{t('bh.boeken')}</Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm w-28">{t('bh.email')}</span>
            {email !== null ? <span className="text-sm select-all">{email || t('bh.geenEmail')}</span>
              : <Button size="sm" variant="secondary" onClick={async () => { const r = await supabase.rpc('get_email_by_username', { _username: p.name }); setEmail(r.error ? '' : String(r.data || '')); }}>{t('bh.toonEmail')}</Button>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm w-28">{t('bh.wachtwoord')}</span>
            <Input className="text-black h-9 w-48" type="password" autoComplete="new-password" placeholder={t('bh.nieuwWachtwoord')} value={pw} onChange={e => setPw(e.target.value)} />
            <Button size="sm" variant="secondary" onClick={() => run(async () => {
              if (pw.length < 8 || !/(?=.*[A-Za-z])(?=.*\d)/.test(pw)) throw new Error(t('bh.wachtwoordEis'));
              const { error } = await supabase.functions.invoke('reset-user-password', { body: { userId: p.user_id, newPassword: pw } }); if (error) throw error; setPw('');
            }, t('bh.wachtwoordGezet'))}>{t('bh.zetWachtwoord')}</Button>
            <Button size="sm" variant="secondary" onClick={() => arm('uit', () => run(async () => { const { error } = await supabase.functions.invoke('force-logout', { body: { userId: p.user_id } }); if (error) throw error; }, t('bh.uitgelogd')))}>{t('bh.forceerUitloggen')}</Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm w-28">{t('bh.blokkeren')}</span>
            <Button size="sm" variant={p.status === 'geband' ? 'secondary' : 'destructive'} onClick={() => arm('blok', () => run(async () => { await wegi('adminPlayer', { player: p.user_id, status: p.status === 'geband' ? 'actief' : 'geband' }); await reload(); }, t('bh.gedaan')))}>
              {p.status === 'geband' ? t('wegiBeheer.deblokkeer') : t('bh.blokkeerAltijd')}
            </Button>
            <span className="text-xs text-white/50">{t('bh.tweeKeer')}</span>
          </div>
        </section>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------- tafels
function Tables({ c, open }: { c: WegiCtx; open: (uid: string) => void }) {
  const { t } = useTranslation();
  const [rows, setRows] = useState<WdTable[]>([]);
  const [names, setNames] = useState<Names>({});
  const [admins, setAdmins] = useState<Set<string>>(new Set());
  const arm = useArm();
  const load = useCallback(async () => {
    const r = await wdb.from('wd_tables').select('*').in('status', ['open', 'playing']).order('created_at', { ascending: false });
    const list: WdTable[] = r.data || []; setRows(list);
    const ids = list.flatMap(tb => (tb.seats || []).map(s => (s && s.kind === 'human' ? s.uid : ''))).concat(list.map(tb => tb.host));
    setNames(await nameMap(ids));
    setAdmins(await adminIds());
  }, []);
  useEffect(() => { load(); const iv = setInterval(load, 10000); return () => clearInterval(iv); }, [load]);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-white/60">{t('bh.tafelsUitleg')}</p>
      {rows.map(tb => (
        <div key={tb.id} className={card + ' flex flex-col gap-2'}>
          <div className="flex flex-wrap items-center gap-2">
            <b>{tb.name}</b>
            <span className="text-xs text-white/70">{tb.mode === 'wega' ? t('wegiTafel.wegaNaam') : t('wegiLobby.modeKlassiek')} · {tb.status === 'playing' ? t('bh.bezig') : t('bh.wacht')} · {(tb.seats || []).filter(Boolean).length}/4{tb.allow_watch === false ? ' · ' + t('bh.geenKijkers') : ''}</span>
            <div className="ml-auto flex gap-2">
              <Button size="sm" variant="secondary" asChild><Link to={'/wegi/tafel/' + tb.id}>{t('wegiLobby.meekijken')}</Link></Button>
              <Button size="sm" variant="destructive" onClick={() => arm('sluit' + tb.id, () => run(async () => { await wegi('adminClose', { table: tb.id }); await load(); }, t('wegiBeheer.gesloten')))}>{t('wegiBeheer.sluit')}</Button>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {(tb.seats || []).map((s, i) => s ? (
              <span key={i} className="flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-sm">
                {s.kind === 'bot' ? <>🤖 {s.name}</> : <>
                  <button className="hover:underline" onClick={() => open(s.uid)}>{names[s.uid] || '…'}</button>
                  {s.uid !== c.uid && (c.admin || !admins.has(s.uid)) ? (
                    <button title={t('bh.vanTafelUitleg')} className="ml-1 rounded bg-red-500/40 px-1.5 text-xs hover:bg-red-500/60" onClick={() => arm('kick' + tb.id + s.uid, () => run(async () => { await wegi('modKick', { table: tb.id, player: s.uid }); await load(); }, t('bh.vanTafelGehaald')))}>{t('bh.vanTafel')}</button>
                  ) : null}
                </>}
              </span>
            ) : null)}
          </div>
        </div>))}
      {!rows.length ? <p className="text-sm text-white/60">{t('wegiTafel.geenTafels')}</p> : null}
    </div>
  );
}

// ---------------------------------------------------------------- instellingen (alleen beheerder)
const GROUPS: { k: string; sw: string[]; tx: string[] }[] = [
  { k: 'toegang', sw: ['maintenance', 'online_allowed', 'registration_open'], tx: ['invite_code'] },
  { k: 'spel', sw: ['bots_allowed', 'wega_enabled', 'watch_enabled'], tx: ['wega_stakes', 'wega_claim_secs'] },
  { k: 'aanTafel', sw: ['chat_enabled', 'emotes_enabled', 'slam_enabled', 'mega_enabled', 'glide_enabled', 'avatars_for_all'], tx: [] },
  { k: 'coins', sw: [], tx: ['start_coins', 'daily_bonus'] },
];
function Settings({ c }: { c: WegiCtx }) {
  const { t } = useTranslation();
  const s = c.settings;
  const [f, setF] = useState<Record<string, string | boolean>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!s) return;
    wdb.from('wd_settings_secret').select('invite_code').eq('id', 1).maybeSingle().then((r: { data: { invite_code: string } | null }) => {
      setF({
        registration_open: s.registration_open, online_allowed: s.online_allowed, bots_allowed: s.bots_allowed, wega_enabled: s.wega_enabled, avatars_for_all: !!s.avatars_for_all,
        chat_enabled: s.chat_enabled !== false, emotes_enabled: s.emotes_enabled !== false, slam_enabled: s.slam_enabled !== false, mega_enabled: s.mega_enabled !== false, glide_enabled: s.glide_enabled !== false, watch_enabled: s.watch_enabled !== false, maintenance: !!s.maintenance,
        start_coins: String(s.start_coins), daily_bonus: String(s.daily_bonus), wega_stakes: s.wega_stakes.join(', '), wega_claim_secs: s.wega_claim_secs.join(', '),
        invite_code: r.data ? r.data.invite_code : '',
      });
    });
  }, [s]);
  if (!s || !('start_coins' in f)) return <p className="text-white/70">{t('wegiTafel.laden')}</p>;
  const sw = (k: string) => (
    <label key={k} className="flex items-start gap-3 py-1.5 cursor-pointer">
      <input type="checkbox" className="mt-1 h-4 w-4" checked={!!f[k]} onChange={e => setF({ ...f, [k]: e.target.checked })} />
      <span className="flex flex-col"><span>{t('bh.s_' + k)}</span><span className="text-xs text-white/60">{t('bh.u_' + k)}</span></span>
    </label>
  );
  const tx = (k: string) => (
    <label key={k} className="flex flex-col text-sm gap-1">{t('bh.s_' + k)}<Input className="text-black h-9" value={String(f[k])} onChange={e => setF({ ...f, [k]: e.target.value })} /><span className="text-xs text-white/60">{t('bh.u_' + k)}</span></label>
  );
  return (
    <div className="flex flex-col gap-4">
      <form className="flex flex-col gap-4" onSubmit={e => { e.preventDefault(); setBusy(true); run(async () => { await wegi('adminSettings', f); await c.reload(); }, t('bh.opgeslagen')).finally(() => setBusy(false)); }}>
        <div className="grid md:grid-cols-2 gap-4">
          {GROUPS.map(g => (
            <section key={g.k} className={card + ' flex flex-col gap-1'}>
              <h3 className="font-bold mb-1">{t('bh.g_' + g.k)}</h3>
              {g.sw.map(sw)}
              {g.tx.length ? <div className="grid gap-3 mt-2">{g.tx.map(tx)}</div> : null}
            </section>
          ))}
        </div>
        <div className="sticky bottom-3 flex justify-end"><Button type="submit" disabled={busy} className="shadow-lg">{t('bh.opslaanInstellingen')}</Button></div>
      </form>
      <ThemeSetting />
      <div className="grid md:grid-cols-2 gap-4"><BackgroundSetting /><DownloadLinks /></div>
    </div>
  );
}

// Thema van de hele site en de 3D-tafel: tik er één aan, je ziet het meteen; Opslaan zet het voor iedereen
function ThemeSetting() {
  const { t, i18n } = useTranslation();
  const cur = useTheme();
  const [saved, setSaved] = useState(cur.id);
  const [busy, setBusy] = useState(false);
  useEffect(() => { /* bij verlaten zonder opslaan: terug naar het opgeslagen thema */ return () => { loadTheme(); }; }, []);
  const en = i18n.language?.startsWith('en');
  return (
    <section className={card + ' flex flex-col gap-3'}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-bold">{t('bh.thema')}</h3>
        <span className="text-xs text-white/60">{t('bh.themaUitleg')}</span>
      </div>
      <div role="radiogroup" aria-label={t('bh.thema')} className="grid sm:grid-cols-2 gap-3">
        {THEMES.map(th => {
          const on = cur.id === th.id, cafe = th.id === 'cafe';
          return (
            <button key={th.id} type="button" role="radio" aria-checked={on} onClick={() => applyTheme(th)}
              className={'flex flex-col gap-2 rounded-xl border-2 p-2 text-left transition ' + (on ? 'border-white' : 'border-transparent hover:border-white/40')}>
              {/* klein voorbeeld van de stijl */}
              <span className="flex flex-col gap-1.5 p-2.5" style={cafe ? { background: '#183A25', border: '1px solid #D9A93A', borderRadius: 6 } : { background: 'rgba(0,0,0,.55)', border: '1px solid rgba(255,255,255,.15)', borderRadius: 12 }}>
                <span className="text-sm font-bold text-white" style={cafe ? { fontFamily: "'Playfair Display', Georgia, serif" } : undefined}>Domino spelen</span>
                <span className="flex gap-1.5">
                  <span className="px-3 py-1 text-xs font-bold" style={cafe ? { border: '1.5px solid #D9A93A', color: '#F1D58A', borderRadius: 4 } : { background: '#EA580C', color: '#fff', borderRadius: 10 }}>Naar de lobby</span>
                  <span className="px-2 py-1 text-xs" style={cafe ? { border: '1px solid rgba(217,169,58,.5)', color: '#F1E4C4', borderRadius: 4 } : { background: '#F6F1E7', color: '#2A2118', borderRadius: 8 }}>10</span>
                </span>
              </span>
              <span className="flex items-center justify-between gap-1 px-1 text-sm font-semibold text-white">
                <span>{en ? th.en : th.nl} <span className="font-normal text-white/60">· {t('bh.themaSub_' + th.id)}</span></span>
                {th.id === saved ? <span className="rounded px-1.5 text-[10px]" style={{ background: th.accent, color: th.ink }}>{t('bh.themaActief')}</span> : null}</span>
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || cur.id === saved} onClick={() => { setBusy(true); run(async () => { await saveTheme(cur.id); setSaved(cur.id); }, t('bh.opgeslagen')).finally(() => setBusy(false)); }}>{t('bh.themaOpslaan')}</Button>
        {cur.id !== saved ? <Button variant="secondary" onClick={() => applyTheme(themeById(saved))}>{t('bh.themaTerug')}</Button> : null}
      </div>
    </section>
  );
}

// Achtergrond van de hele site: een link, of een foto uploaden
function BackgroundSetting() {
  const { t } = useTranslation();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { loadWegiBg(true).then(u => setUrl(u === WEGI_BG ? '' : u)); }, []);
  const save = async (value: string) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase.from as any)('app_settings').upsert({ setting_key: BG_KEY, setting_value: value || null }, { onConflict: 'setting_key' });
    if (error) throw error;
    await loadWegiBg(true);
  };
  const upload = async (file: File) => {
    const ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
    const path = `beta-bg-${Date.now()}.${ext}`;
    const up = await supabase.storage.from('table-backgrounds').upload(path, file, { upsert: false });
    if (up.error) throw up.error;
    const { data: { publicUrl } } = supabase.storage.from('table-backgrounds').getPublicUrl(path);
    await save(publicUrl); setUrl(publicUrl);
  };
  const go = (fn: () => Promise<unknown>) => { setBusy(true); run(fn, t('bh.opgeslagen')).finally(() => setBusy(false)); };
  return (
    <section className={card + ' flex flex-col gap-3'}>
      <h3 className="font-bold">{t('bh.g_uiterlijk')}</h3>
      <p className="text-xs text-white/60">{t('wegiBeheer.achtergrondUitleg')}</p>
      <img src={url || WEGI_BG} alt="" className="w-full max-w-sm aspect-video object-cover rounded-lg border border-white/15" />
      <Input className="text-black" placeholder="https://…" value={url} onChange={e => setUrl(e.target.value)} />
      <div className="flex gap-2 flex-wrap">
        <Button disabled={busy} onClick={() => go(() => save(url.trim()))}>{t('wegiBeheer.opslaan')}</Button>
        <Button asChild variant="secondary" disabled={busy}><label className="cursor-pointer">{t('wegiBeheer.uploaden')}<input type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) go(() => upload(f)); }} /></label></Button>
        <Button variant="secondary" disabled={busy} onClick={() => go(async () => { await save(''); setUrl(''); })}>{t('wegiBeheer.standaard')}</Button>
      </div>
    </section>
  );
}

// Downloadlinks voor de downloadpagina (Windows en Mac). Leeg = 'Binnenkort'.
function DownloadLinks() {
  const { t } = useTranslation();
  const [v, setV] = useState({ windows: '', mac: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (supabase.from as any)('app_settings').select('setting_key,setting_value').in('setting_key', [DL_KEYS.windows, DL_KEYS.mac])
      .then(({ data }: { data: { setting_key: string; setting_value: string | null }[] | null }) => {
        const get = (k: string) => (data || []).find(r => r.setting_key === k)?.setting_value || '';
        setV({ windows: get(DL_KEYS.windows), mac: get(DL_KEYS.mac) });
      });
  }, []);
  const save = async () => {
    for (const k of ['windows', 'mac'] as const) {
      const val = v[k].trim();
      if (val && !/^https:\/\//.test(val)) throw new Error(t('wegiBeheer.downloadsUitleg'));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase.from as any)('app_settings').upsert({ setting_key: DL_KEYS[k], setting_value: val || null }, { onConflict: 'setting_key' });
      if (error) throw error;
    }
  };
  return (
    <section className={card + ' flex flex-col gap-3'}>
      <h3 className="font-bold">{t('wegiBeheer.downloads')}</h3>
      <p className="text-xs text-white/60">{t('wegiBeheer.downloadsUitleg')}</p>
      <label className="flex flex-col gap-1 text-sm">{t('wegiBeheer.downloadWindows')}<Input className="text-black" placeholder="https://…" value={v.windows} onChange={e => setV({ ...v, windows: e.target.value })} /></label>
      <label className="flex flex-col gap-1 text-sm">{t('wegiBeheer.downloadMac')}<Input className="text-black" placeholder="https://…" value={v.mac} onChange={e => setV({ ...v, mac: e.target.value })} /></label>
      <div><Button disabled={busy} onClick={() => { setBusy(true); run(save, t('bh.opgeslagen')).finally(() => setBusy(false)); }}>{t('wegiBeheer.opslaan')}</Button></div>
    </section>
  );
}

// ---------------------------------------------------------------- logboek (alleen beheerder)
type LogRow = { id: number; actor: string; action: string; target: string | null; details: Record<string, unknown> | null; created_at: string };
function Log() {
  const { t, i18n } = useTranslation();
  const [rows, setRows] = useState<LogRow[]>([]);
  const [names, setNames] = useState<Names>({});
  useEffect(() => {
    wdb.from('wd_admin_log').select('*').order('created_at', { ascending: false }).limit(150).then(async (r: { data: LogRow[] | null }) => {
      const d = r.data || []; setRows(d);
      setNames(await nameMap(d.flatMap(x => [x.actor, x.target || ''])));
    });
  }, []);
  const lang = i18n.language?.startsWith('en') ? 'en' : 'nl';
  const who = (id: string | null) => (id ? names[id] || t('bh.onbekend') : '');
  const line = (r: LogRow) => {
    const d = r.details || {};
    const base = { a: who(r.actor), b: who(r.target) };
    switch (r.action) {
      case 'beperking': return t('bh.l_beperking', { ...base, k: t('beperking.k_' + d.kind), u: untilText(t, (d.until as string) || null, lang), r: d.reason ? ' — ' + d.reason : '' });
      case 'beperking opgeheven': return t('bh.l_opgeheven', { ...base, k: t('beperking.k_' + d.kind) });
      case 'van tafel gehaald': return t('bh.l_kick', base);
      case 'tafel sluiten': return t('bh.l_sluit', base);
      case 'instellingen': return t('bh.l_instellingen', base);
      case 'beheerder gemaakt': case 'beheerder afgenomen': case 'moderator gemaakt': case 'gewone speler gemaakt':
        return t('bh.l_rol', { ...base, r: t('bh.rol_' + (r.action === 'beheerder gemaakt' ? 'admin' : r.action === 'moderator gemaakt' ? 'moderator' : 'user')) });
      case 'speler': return d.coins ? t('bh.l_coins', { ...base, n: (Number(d.coins) > 0 ? '+' : '') + fmt(Number(d.coins)) }) : d.status ? t(d.status === 'geband' ? 'bh.l_blok' : 'bh.l_deblok', base) : t('bh.l_anders', { ...base, x: r.action });
      case 'stenen bekeken (pakken)': return t('bh.l_peek', base);
      default: return t('bh.l_anders', { ...base, x: r.action });
    }
  };
  return (
    <div className={card + ' flex flex-col'}>
      {rows.map(r => (
        <div key={r.id} className="flex gap-3 border-t border-white/10 py-1.5 text-sm first:border-0">
          <span className="text-white/60 whitespace-nowrap">{new Date(r.created_at).toLocaleString(lang === 'en' ? 'en-GB' : 'nl-NL', { dateStyle: 'short', timeStyle: 'short' })}</span>
          <span>{line(r)}</span>
        </div>))}
      {!rows.length ? <p className="text-sm text-white/60">{t('bh.leegLog')}</p> : null}
    </div>
  );
}
