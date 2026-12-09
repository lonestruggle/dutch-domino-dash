// Wegi v2: eenvoudige lobby om de nieuwe spelserver te testen (fase 3).
// De volledige lobby, profielen en beheer komen in fase 4.
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/hooks/useAuth';
import { wdb, wegi, type WdPlayer, type WdTable } from '@/lib/wegi/api';

const fmt = (n: number) => Number(n || 0).toLocaleString('nl-NL');

export default function WegiHome() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const { user, loading } = useAuth();
  const [me, setMe] = useState<WdPlayer | null | undefined>(undefined);
  const [settings, setSettings] = useState<{ registration_open: boolean; wega_stakes: number[] } | null>(null);
  const [tables, setTables] = useState<WdTable[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    const [p, s, tl] = await Promise.all([
      wdb.from('wd_players').select('*').eq('user_id', user.id).maybeSingle(),
      wdb.from('wd_settings').select('*').eq('id', 1).maybeSingle(),
      wdb.from('wd_tables').select('*').in('status', ['open', 'playing']).order('created_at', { ascending: false }).limit(40),
    ]);
    setMe(p.data || null); setSettings(s.data || null); setTables(tl.data || []);
  }, [user]);

  useEffect(() => {
    if (!user) return;
    load(); wegi('sweep').catch(() => {});
    const iv = setInterval(load, 5000);
    return () => clearInterval(iv);
  }, [user, load]);

  const run = async (fn: () => Promise<void>) => { if (busy) return; setBusy(true); try { await fn(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } };

  if (loading) return <Page><p className="text-muted-foreground">{t('wegiTafel.laden')}</p></Page>;
  if (!user) return <Page><p>{t('wegiTafel.eerstInloggen')}</p><Button asChild><Link to="/auth">{t('wegiTafel.inloggen')}</Link></Button></Page>;
  if (me === undefined) return <Page><p className="text-muted-foreground">{t('wegiTafel.laden')}</p></Page>;
  if (me === null) return <Page><Register needCode={settings ? !settings.registration_open : false} busy={busy} onSubmit={(name, code) => run(async () => { await wegi('register', { name, code }); await load(); })} /></Page>;

  return (
    <Page>
      <div className="flex items-center justify-between w-full flex-wrap gap-2">
        <h1 className="text-2xl font-bold">Wegi Domino</h1>
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-muted px-3 py-1 text-sm">{me.name} · 🪙 {fmt(me.coins)}</span>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => run(async () => { const r = await wegi<{ amount: number }>('bonus'); toast.success(t('wegiTafel.bonusOk', { n: fmt(r.amount) })); await load(); })}>{t('wegiTafel.dagbonus')}</Button>
        </div>
      </div>
      <p className="rounded-lg border p-3 text-sm text-muted-foreground">{t('wegiTafel.testLobby')}</p>
      <NewTable stakes={settings?.wega_stakes || [10, 25, 50, 100]} busy={busy} onCreate={a => run(async () => { const r = await wegi<{ table: string }>('createTable', a); nav('/wegi/tafel/' + r.table); })} />
      <h2 className="text-lg font-bold mt-2">{t('wegiTafel.tafels')}</h2>
      {tables.length ? tables.map(tb => (
        <Link key={tb.id} to={'/wegi/tafel/' + tb.id} className="w-full rounded-lg border p-3 flex justify-between hover:bg-muted">
          <span><b>{tb.name}</b> <span className="text-xs text-muted-foreground">{tb.mode === 'wega' ? `Wega di sen · ${fmt(tb.stake)}` : `${t('wegiTafel.klassiek')} · ${t('wegiTafel.tot', { n: tb.target })}`}</span></span>
          <span className="text-sm">{tb.status === 'open' ? t('wegiTafel.open') : t('wegiTafel.speelt')} · {(tb.seats || []).filter(Boolean).length}/4</span>
        </Link>
      )) : <p className="text-sm text-muted-foreground">{t('wegiTafel.geenTafels')}</p>}
    </Page>
  );
}

function Page({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-background text-foreground"><div className="max-w-2xl mx-auto p-4 md:p-6 flex flex-col gap-3 items-start">{children}</div></div>;
}

function Register({ needCode, busy, onSubmit }: { needCode: boolean; busy: boolean; onSubmit: (name: string, code: string) => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState(''), [code, setCode] = useState('');
  return (
    <form className="flex flex-col gap-3 w-full max-w-sm" onSubmit={e => { e.preventDefault(); onSubmit(name, code); }}>
      <h1 className="text-2xl font-bold">{t('wegiTafel.kiesNaam')}</h1>
      <p className="text-sm text-muted-foreground">{t('wegiTafel.kiesNaamUitleg')}</p>
      <Input value={name} onChange={e => setName(e.target.value)} placeholder={t('wegiTafel.naam')} maxLength={18} required minLength={2} />
      {needCode ? <Input value={code} onChange={e => setCode(e.target.value)} placeholder={t('wegiTafel.code')} required /> : null}
      <Button type="submit" disabled={busy}>{t('wegiTafel.verder')}</Button>
    </form>
  );
}

function NewTable({ stakes, busy, onCreate }: { stakes: number[]; busy: boolean; onCreate: (a: Record<string, unknown>) => void }) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<'klassiek' | 'wega'>('klassiek');
  const [target, setTarget] = useState(10), [stake, setStake] = useState(stakes[0] || 10), [level, setLevel] = useState('normaal');
  const sel = 'rounded-md border bg-background px-2 py-1 text-sm';
  return (
    <form className="w-full rounded-lg border p-3 flex flex-wrap gap-2 items-end" onSubmit={e => { e.preventDefault(); onCreate({ mode, target, stake, level, readyAll: true }); }}>
      <label className="flex flex-col text-xs gap-1">{t('wegiTafel.spel')}
        <select className={sel} value={mode} onChange={e => setMode(e.target.value as 'klassiek' | 'wega')}><option value="klassiek">{t('wegiTafel.klassiek')}</option><option value="wega">Wega di sen</option></select></label>
      {mode === 'klassiek'
        ? <label className="flex flex-col text-xs gap-1">{t('wegiTafel.spelenTot')}<select className={sel} value={target} onChange={e => setTarget(+e.target.value)}>{[5, 10, 15, 20].map(n => <option key={n} value={n}>{n}</option>)}</select></label>
        : <label className="flex flex-col text-xs gap-1">{t('wegiTafel.potprijs')}<select className={sel} value={stake} onChange={e => setStake(+e.target.value)}>{stakes.map(n => <option key={n} value={n}>{n}</option>)}</select></label>}
      <label className="flex flex-col text-xs gap-1">{t('wegiTafel.bots')}<select className={sel} value={level} onChange={e => setLevel(e.target.value)}>{['makkelijk', 'normaal', 'moeilijk', 'expert'].map(n => <option key={n} value={n}>{t('wegiTafel.niveau.' + n)}</option>)}</select></label>
      <Button type="submit" disabled={busy}>{t('wegiTafel.nieuweTafel')}</Button>
    </form>
  );
}
