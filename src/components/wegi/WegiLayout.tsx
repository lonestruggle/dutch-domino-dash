// Wegi v2: de rand om lobby, ranglijst, profiel en beheer. Regelt ook inloggen en je spelersnaam kiezen.
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DominoIcon } from '@/components/DominoIcon';
import { OnlineBadge } from '@/lib/wegi/online';
import { useWegiMe } from '@/lib/wegi/useWegiMe';
import { wegi, type WdPlayer } from '@/lib/wegi/api';
import type { WdSettings, WdRestriction } from '@/lib/wegi/useWegiMe';
import { WegiBackground } from '@/components/wegi/WegiBackground';

export const fmt = (n: number) => Number(n || 0).toLocaleString('nl-NL');

export interface WegiCtx { me: WdPlayer; settings: WdSettings | null; admin: boolean; mod: boolean; limits: WdRestriction[]; uid: string; reload: () => Promise<void> }

// "tot 14 dec 15:00" of "altijd"
export function untilText(t: (k: string, o?: Record<string, unknown>) => string, until: string | null, lang: string) {
  if (!until) return t('beperking.altijd');
  return t('beperking.tot', { d: new Date(until).toLocaleString(lang === 'en' ? 'en-GB' : 'nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) });
}

// Wat er op jou staat: je ziet welke beperking, tot wanneer en waarom
function LimitsBanner({ limits }: { limits: WdRestriction[] }) {
  const { t, i18n } = useTranslation();
  if (!limits.length) return null;
  return (
    <div className="rounded-xl border border-amber-300/40 bg-amber-500/15 p-3 text-sm flex flex-col gap-1">
      <b>{t('beperking.kop')}</b>
      {limits.map(r => (
        <span key={r.id}>• {t('beperking.k_' + r.kind)} — {untilText(t, r.until, i18n.language)}{r.reason ? ` · ${t('beperking.reden')}: ${r.reason}` : ''}</span>
      ))}
    </div>
  );
}

export function WegiLayout({ children, title }: { children: (c: WegiCtx) => React.ReactNode; title?: string }) {
  const { t } = useTranslation();
  const { t: tt, i18n } = useTranslation();
  const { user, authLoading, me, settings, admin, mod, limits, reload } = useWegiMe();
  const ban = limits.find(r => r.kind === 'ban');
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => { if (busy) return; setBusy(true); try { await fn(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } };

  let body: React.ReactNode;
  if (authLoading || (user && me === undefined)) body = <p className="text-white/70">{t('wegiTafel.laden')}</p>;
  else if (!user) body = (
    <div className="flex flex-col gap-3 items-start">
      <p>{t('wegiTafel.eerstInloggen')}</p>
      <div className="flex gap-2"><Button asChild><Link to="/auth">{t('wegiTafel.inloggen')}</Link></Button><Button asChild variant="outline" className="bg-transparent text-white border-white/40"><Link to="/auth?tab=signup">{t('wegiLobby.registreren')}</Link></Button></div>
    </div>
  );
  else if (me === null) body = <Register needCode={settings ? !settings.registration_open : null} busy={busy} onSubmit={(code) => run(async () => { await wegi('register', { code }); await reload(); toast.success(t('wegiLobby.welkom', { n: fmt(settings?.start_coins || 0) })); })} />;
  else if (me && me.status === 'geband') body = <p>{t('wegiLobby.geband')}</p>;
  else if (ban && !admin) body = (
    <div className={card + ' max-w-md flex flex-col gap-2'}>
      <b>{t('beperking.geblokkeerd')}</b>
      <span>{untilText(tt, ban.until, i18n.language)}</span>
      {ban.reason ? <span>{t('beperking.reden')}: {ban.reason}</span> : null}
    </div>
  );
  else body = (
    <>
      {settings?.maintenance ? <div className="rounded-xl border border-sky-300/40 bg-sky-500/15 p-3 text-sm">🛠️ {admin ? t('beperking.onderhoudBeheer') : t('beperking.onderhoud')}</div> : null}
      <LimitsBanner limits={limits.filter(r => r.kind !== 'ban')} />
      {children({ me: me!, settings, admin, mod, limits, uid: user.id, reload })}
    </>
  );

  // Dagbonus: alleen zichtbaar zolang je hem vandaag (Nederlandse tijd) nog niet hebt gehaald
  const nlDay = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });   // JJJJ-MM-DD, zoals de server
  const raw = String(me?.bonus_day || '');
  const lastBonus = raw.includes('T') ? nlDay(new Date(raw)) : raw.slice(0, 10);
  const bonusOpen = !!me && lastBonus !== nlDay(new Date());
  return (
    <div className="relative isolate min-h-screen text-white">
      <WegiBackground />
      <header className="whead border-b border-white/15 bg-w-card/55 backdrop-blur">
        <div className="max-w-5xl mx-auto px-4 py-3 flex flex-wrap items-center gap-3 justify-between">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-2"><DominoIcon className="h-7 w-7 text-white" size={28} /><b className="text-lg">Wegi Domino</b></span>
            <Link to="/" className="px-3 py-1.5 rounded-md text-sm hover:bg-white/10 border border-white/20">{t('wegiLobby.home')}</Link>
            <OnlineBadge />
          </div>
          {me ? (
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-white/10 px-3 py-1 text-sm">{me.name} · 🪙 {fmt(me.coins)}</span>
              {bonusOpen ? <Button size="sm" variant="secondary" disabled={busy} onClick={() => run(async () => { const r = await wegi<{ amount: number }>('bonus'); toast.success(t('wegiTafel.bonusOk', { n: fmt(r.amount) })); await reload(); })}>{t('wegiTafel.dagbonus')}</Button> : null}
            </div>
          ) : null}
        </div>
      </header>
      <main className="max-w-5xl mx-auto p-4 md:p-6 flex flex-col gap-4">
        {title ? <h1 className="text-2xl font-bold">{title}</h1> : null}
        {body}
      </main>
    </div>
  );
}

// Je spelersnaam is je accountnaam: zonder uitnodigingscode word je meteen aangemeld.
function Register({ needCode, busy, onSubmit }: { needCode: boolean | null; busy: boolean; onSubmit: (code: string) => void }) {
  const { t } = useTranslation();
  const [code, setCode] = useState('');
  const auto = useRef(false);
  const [tried, setTried] = useState(false);
  useEffect(() => {
    if (needCode === false && !auto.current) { auto.current = true; setTried(true); onSubmit(''); }
  }, [needCode, onSubmit]);
  if (needCode !== true) {
    // lukt het aanmelden niet (bijvoorbeeld omdat je naam al bezet is), dan staat de reden in de melding
    if (tried && !busy) return (
      <div className="flex flex-col gap-3 items-start rounded-xl bg-w-card/45 p-5 max-w-sm">
        <p>{t('wegiLobby.aanmeldenMislukt')}</p>
        <Button onClick={() => onSubmit('')}>{t('wegiLobby.opnieuw')}</Button>
      </div>
    );
    return <p className="text-white/70">{t('wegiTafel.laden')}</p>;
  }
  return (
    <form className="flex flex-col gap-3 w-full max-w-sm rounded-xl bg-w-card/45 p-5" onSubmit={e => { e.preventDefault(); onSubmit(code); }}>
      <h2 className="text-xl font-bold">{t('wegiLobby.codeNodig')}</h2>
      <p className="text-sm text-white/70">{t('wegiLobby.codeUitleg')}</p>
      <Input className="text-black" value={code} onChange={e => setCode(e.target.value)} placeholder={t('wegiTafel.code')} required />
      <Button type="submit" disabled={busy}>{t('wegiTafel.verder')}</Button>
    </form>
  );
}

export const card = 'wcard rounded-xl border border-white/15 bg-w-card/45 p-4';
