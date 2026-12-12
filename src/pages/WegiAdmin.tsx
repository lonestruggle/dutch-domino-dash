// Wegi v2: beheer. Alleen voor beheerders; de server controleert dat bij elke actie opnieuw.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { BG_KEY, WEGI_BG, loadWegiBg } from '@/components/wegi/WegiBackground';
import { DL_KEYS } from '@/pages/Download';
import { Input } from '@/components/ui/input';
import { WegiLayout, fmt, card, type WegiCtx } from '@/components/wegi/WegiLayout';
import { wdb, wegi, type WdPlayer, type WdTable } from '@/lib/wegi/api';

export default function WegiAdmin() {
  const { t } = useTranslation();
  return <WegiLayout title={t('wegiLobby.beheer')}>{c => c.admin ? <Admin c={c} /> : <p>{t('wegiBeheer.geenToegang')}</p>}</WegiLayout>;
}

type Tab = 'instellingen' | 'spelers' | 'tafels' | 'log';

function Admin({ c }: { c: WegiCtx }) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>('instellingen');
  const b = (k: Tab) => <Button key={k} size="sm" variant={tab === k ? 'default' : 'secondary'} onClick={() => setTab(k)}>{t('wegiBeheer.tab.' + k)}</Button>;
  return (
    <>
      <div className="flex gap-2 flex-wrap">{(['instellingen', 'spelers', 'tafels', 'log'] as Tab[]).map(b)}<Button size="sm" variant="secondary" asChild><Link to="/admin">{t('wegiBeheer.accounts')} →</Link></Button></div>
      {tab === 'instellingen' ? <div className="flex flex-col gap-4"><Settings c={c} /><BackgroundSetting /><DownloadLinks /></div> : tab === 'spelers' ? <Players uid={c.uid} /> : tab === 'tafels' ? <Tables /> : <Log />}
    </>
  );
}

const run = async (fn: () => Promise<unknown>, ok?: string) => { try { await fn(); if (ok) toast.success(ok); } catch (e) { toast.error((e as Error).message); } };

function Settings({ c }: { c: WegiCtx }) {
  const { t } = useTranslation();
  const s = c.settings;
  const [f, setF] = useState<Record<string, string | boolean>>({});
  useEffect(() => {
    if (!s) return;
    wdb.from('wd_settings_secret').select('invite_code').eq('id', 1).maybeSingle().then((r: { data: { invite_code: string } | null }) => {
      setF({
        registration_open: s.registration_open, online_allowed: s.online_allowed, bots_allowed: s.bots_allowed, wega_enabled: s.wega_enabled, avatars_for_all: !!s.avatars_for_all,
        start_coins: String(s.start_coins), daily_bonus: String(s.daily_bonus), wega_stakes: s.wega_stakes.join(', '), wega_claim_secs: s.wega_claim_secs.join(', '),
        invite_code: r.data ? r.data.invite_code : '',
      });
    });
  }, [s]);
  if (!s || !('start_coins' in f)) return <p className="text-white/70">{t('wegiTafel.laden')}</p>;
  const sw = (k: string) => <label key={k} className="flex items-center gap-2"><input type="checkbox" checked={!!f[k]} onChange={e => setF({ ...f, [k]: e.target.checked })} />{t('wegiBeheer.' + k)}</label>;
  const tx = (k: string) => <label key={k} className="flex flex-col text-xs gap-1 text-white/80">{t('wegiBeheer.' + k)}<Input className="text-black h-9" value={String(f[k])} onChange={e => setF({ ...f, [k]: e.target.value })} /></label>;
  return (
    <form className={card + ' flex flex-col gap-3 max-w-xl'} onSubmit={e => { e.preventDefault(); run(async () => { await wegi('adminSettings', f); await c.reload(); }, t('wegiBeheer.opgeslagen')); }}>
      {['registration_open', 'online_allowed', 'bots_allowed', 'wega_enabled', 'avatars_for_all'].map(sw)}
      <p className="text-xs text-white/60 -mt-2">{t('wegiBeheer.avatarsUitleg')}</p>
      <div className="grid sm:grid-cols-2 gap-3">{['start_coins', 'daily_bonus', 'wega_stakes', 'wega_claim_secs', 'invite_code'].map(tx)}</div>
      <p className="text-xs text-white/60">{t('wegiBeheer.uitlegLijst')}</p>
      <div><Button type="submit">{t('wegiBeheer.opslaan')}</Button></div>
    </form>
  );
}

// Achtergrond van lobby en spel: een link, of een foto uploaden (zoals op de oude site)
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
  return (
    <div className={card + ' flex flex-col gap-3 max-w-xl'}>
      <h3 className="font-bold">{t('wegiBeheer.achtergrond')}</h3>
      <p className="text-xs text-white/60">{t('wegiBeheer.achtergrondUitleg')}</p>
      <img src={url || WEGI_BG} alt="" className="w-full max-w-sm aspect-video object-cover rounded-lg border border-white/15" />
      <Input className="text-black" placeholder="https://…" value={url} onChange={e => setUrl(e.target.value)} />
      <div className="flex gap-2 flex-wrap">
        <Button disabled={busy} onClick={() => { setBusy(true); run(() => save(url.trim()), t('wegiBeheer.opgeslagen')).finally(() => setBusy(false)); }}>{t('wegiBeheer.opslaan')}</Button>
        <Button asChild variant="secondary" disabled={busy}><label className="cursor-pointer">{t('wegiBeheer.uploaden')}<input type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) { setBusy(true); run(() => upload(f), t('wegiBeheer.opgeslagen')).finally(() => setBusy(false)); } }} /></label></Button>
        <Button variant="secondary" disabled={busy} onClick={() => { setBusy(true); run(async () => { await save(''); setUrl(''); }, t('wegiBeheer.opgeslagen')).finally(() => setBusy(false)); }}>{t('wegiBeheer.standaard')}</Button>
      </div>
    </div>
  );
}

// Downloadlinks voor de downloadpagina (Windows-programma en Mac-programma). Leeg = 'Binnenkort'.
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
    <div className={card + ' flex flex-col gap-3 max-w-xl'}>
      <h3 className="font-bold">{t('wegiBeheer.downloads')}</h3>
      <p className="text-xs text-white/60">{t('wegiBeheer.downloadsUitleg')}</p>
      <label className="flex flex-col gap-1 text-sm">{t('wegiBeheer.downloadWindows')}<Input className="text-black" placeholder="https://…" value={v.windows} onChange={e => setV({ ...v, windows: e.target.value })} /></label>
      <label className="flex flex-col gap-1 text-sm">{t('wegiBeheer.downloadMac')}<Input className="text-black" placeholder="https://…" value={v.mac} onChange={e => setV({ ...v, mac: e.target.value })} /></label>
      <div><Button disabled={busy} onClick={() => { setBusy(true); run(save, t('wegiBeheer.opgeslagen')).finally(() => setBusy(false)); }}>{t('wegiBeheer.opslaan')}</Button></div>
    </div>
  );
}

function Players({ uid }: { uid: string }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<WdPlayer[]>([]);
  const [admins, setAdmins] = useState<Set<string>>(new Set());
  const [amt, setAmt] = useState<Record<string, string>>({});
  const load = useCallback(async () => {
    let r = wdb.from('wd_players').select('*').order('created_at', { ascending: false }).limit(200);
    if (q.trim()) r = r.ilike('name', `%${q.trim()}%`);
    const d = await r; setRows(d.data || []);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ro = await (supabase.from as any)('user_roles').select('user_id').eq('role', 'admin');
    setAdmins(new Set(((ro.data || []) as { user_id: string }[]).map(x => x.user_id)));
  }, [q]);
  useEffect(() => { const tm = setTimeout(load, 250); return () => clearTimeout(tm); }, [load]);
  return (
    <div className={card + ' flex flex-col gap-3 overflow-x-auto'}>
      <Input className="text-black max-w-xs" placeholder={t('wegiBeheer.zoek')} value={q} onChange={e => setQ(e.target.value)} />
      <table className="w-full text-sm">
        <thead><tr className="text-left text-white/70"><th className="px-2">{t('wegiLobby.speler')}</th><th className="px-2 text-right">Coins</th><th className="px-2 text-right">{t('wegiLobby.gespeeld')}</th><th className="px-2">Status</th><th className="px-2">{t('wegiBeheer.coinsGeven')}</th><th /><th className="px-2">{t('wegiBeheer.beheerder')}</th></tr></thead>
        <tbody>{rows.map(p => (
          <tr key={p.user_id} className="border-t border-white/10">
            <td className="px-2 py-1.5">{p.name}</td><td className="px-2 text-right">{fmt(p.coins)}</td><td className="px-2 text-right">{fmt(p.games)}</td>
            <td className="px-2">{p.status === 'geband' ? <span className="text-red-300">{t('wegiBeheer.geblokkeerd')}</span> : t('wegiBeheer.actief')}</td>
            <td className="px-2"><div className="flex gap-1"><Input className="text-black h-8 w-24" placeholder="+100 / -50" value={amt[p.user_id] || ''} onChange={e => setAmt({ ...amt, [p.user_id]: e.target.value })} />
              <Button size="sm" variant="secondary" onClick={() => run(async () => { const n = Math.trunc(Number(amt[p.user_id])); if (!n) throw new Error(t('wegiBeheer.geefGetal')); await wegi('adminPlayer', { player: p.user_id, coins: n }); setAmt({ ...amt, [p.user_id]: '' }); await load(); }, t('wegiBeheer.gedaan'))}>OK</Button></div></td>
            <td className="px-2"><Button size="sm" variant={p.status === 'geband' ? 'secondary' : 'destructive'} onClick={() => run(async () => { await wegi('adminPlayer', { player: p.user_id, status: p.status === 'geband' ? 'actief' : 'geband' }); await load(); })}>{p.status === 'geband' ? t('wegiBeheer.deblokkeer') : t('wegiBeheer.blokkeer')}</Button></td>
            <td className="px-2">{p.user_id === uid ? <span className="text-white/60 text-xs">{t('wegiBeheer.jij')}</span> : (
              <Button size="sm" variant={admins.has(p.user_id) ? 'destructive' : 'secondary'} onClick={() => run(async () => { await wegi('adminRole', { player: p.user_id, admin: !admins.has(p.user_id) }); await load(); }, t('wegiBeheer.gedaan'))}>
                {admins.has(p.user_id) ? t('wegiBeheer.beheerderAf') : t('wegiBeheer.maakBeheerder')}
              </Button>)}</td>
          </tr>))}
        </tbody>
      </table>
    </div>
  );
}

function Tables() {
  const { t } = useTranslation();
  const [rows, setRows] = useState<WdTable[]>([]);
  const load = useCallback(async () => { const r = await wdb.from('wd_tables').select('*').in('status', ['open', 'playing']).order('created_at', { ascending: false }); setRows(r.data || []); }, []);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="flex flex-col gap-2">
      {rows.map(tb => (
        <div key={tb.id} className={card + ' flex flex-wrap justify-between items-center gap-2'}>
          <span><b>{tb.name}</b> <span className="text-xs text-white/70">{tb.mode} · {tb.status} · {(tb.seats || []).filter(Boolean).length}/4</span></span>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" asChild><Link to={'/wegi/tafel/' + tb.id}>{t('wegiLobby.meekijken')}</Link></Button>
            <Button size="sm" variant="destructive" onClick={() => run(async () => { await wegi('adminClose', { table: tb.id }); await load(); }, t('wegiBeheer.gesloten'))}>{t('wegiBeheer.sluit')}</Button>
          </div>
        </div>))}
      {!rows.length ? <p className="text-sm text-white/60">{t('wegiTafel.geenTafels')}</p> : null}
    </div>
  );
}

function Log() {
  const { i18n } = useTranslation();
  const [rows, setRows] = useState<{ id: number; actor: string; action: string; target: string | null; details: unknown; created_at: string }[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    wdb.from('wd_admin_log').select('*').order('created_at', { ascending: false }).limit(100).then(async (r: { data: typeof rows | null }) => {
      const d = r.data || []; setRows(d);
      const ids = [...new Set(d.flatMap(x => [x.actor, x.target]).filter(Boolean))];
      if (ids.length) { const p = await wdb.from('wd_players').select('user_id, name').in('user_id', ids); const m: Record<string, string> = {}; (p.data || []).forEach((x: { user_id: string; name: string }) => { m[x.user_id] = x.name; }); setNames(m); }
    });
  }, []);
  return (
    <div className={card + ' overflow-x-auto'}>
      <table className="w-full text-sm"><tbody>{rows.map(r => (
        <tr key={r.id} className="border-t border-white/10">
          <td className="px-2 py-1 whitespace-nowrap">{new Date(r.created_at).toLocaleString(i18n.language?.startsWith('en') ? 'en-GB' : 'nl-NL', { dateStyle: 'short', timeStyle: 'short' })}</td>
          <td className="px-2">{names[r.actor] || r.actor?.slice(0, 8)}</td><td className="px-2">{r.action}</td><td className="px-2">{r.target ? names[r.target] || r.target.slice(0, 8) : ''}</td>
          <td className="px-2 text-xs text-white/60">{r.details ? JSON.stringify(r.details).slice(0, 120) : ''}</td>
        </tr>))}</tbody></table>
    </div>
  );
}
