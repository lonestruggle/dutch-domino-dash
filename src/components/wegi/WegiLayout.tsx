// Wegi v2: de rand om lobby, ranglijst, profiel en beheer. Regelt ook inloggen en je spelersnaam kiezen.
import { useEffect, useRef, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { DominoIcon } from '@/components/DominoIcon';
import { useWegiMe } from '@/lib/wegi/useWegiMe';
import { wegi, type WdPlayer } from '@/lib/wegi/api';
import type { WdSettings } from '@/lib/wegi/useWegiMe';
import { WegiBackground } from '@/components/wegi/WegiBackground';

export const fmt = (n: number) => Number(n || 0).toLocaleString('nl-NL');

export interface WegiCtx { me: WdPlayer; settings: WdSettings | null; admin: boolean; uid: string; reload: () => Promise<void> }

export function WegiLayout({ children, title }: { children: (c: WegiCtx) => React.ReactNode; title?: string }) {
  const { t } = useTranslation();
  const { user, authLoading, me, settings, admin, reload } = useWegiMe();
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
  else body = children({ me: me!, settings, admin, uid: user.id, reload });

  const tab = ({ isActive }: { isActive: boolean }) => `px-3 py-1.5 rounded-md text-sm ${isActive ? 'bg-white/20 font-semibold' : 'hover:bg-white/10'}`;
  return (
    <div className="relative isolate min-h-screen text-white">
      <WegiBackground />
      <header className="border-b border-white/15 bg-black/25 backdrop-blur">
        <div className="max-w-5xl mx-auto px-4 py-3 flex flex-wrap items-center gap-3 justify-between">
          <Link to="/" className="flex items-center gap-2"><DominoIcon className="h-7 w-7 text-white" size={28} /><b className="text-lg">Wegi Domino</b></Link>
          <nav className="flex flex-wrap gap-1">
            <NavLink end to="/" className={tab}>{t('wegiLobby.home')}</NavLink>
            <NavLink end to="/wegi" className={tab}>{t('wegiLobby.lobby')}</NavLink>
            <NavLink to="/wegi/ranglijst" className={tab}>{t('wegiLobby.ranglijst')}</NavLink>
            <NavLink to="/wegi/profiel" className={tab}>{t('wegiLobby.profiel')}</NavLink>
            {admin ? <NavLink to="/wegi/beheer" className={tab}>{t('wegiLobby.beheer')}</NavLink> : null}
          </nav>
          <div className="flex items-center gap-2">
            {me ? <>
              <span className="rounded-full bg-white/10 px-3 py-1 text-sm">{me.name} · 🪙 {fmt(me.coins)}</span>
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => run(async () => { const r = await wegi<{ amount: number }>('bonus'); toast.success(t('wegiTafel.bonusOk', { n: fmt(r.amount) })); await reload(); })}>{t('wegiTafel.dagbonus')}</Button>
            </> : null}
            <LanguageSwitcher variant="light" />
          </div>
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
      <div className="flex flex-col gap-3 items-start rounded-xl bg-black/30 p-5 max-w-sm">
        <p>{t('wegiLobby.aanmeldenMislukt')}</p>
        <Button onClick={() => onSubmit('')}>{t('wegiLobby.opnieuw')}</Button>
      </div>
    );
    return <p className="text-white/70">{t('wegiTafel.laden')}</p>;
  }
  return (
    <form className="flex flex-col gap-3 w-full max-w-sm rounded-xl bg-black/30 p-5" onSubmit={e => { e.preventDefault(); onSubmit(code); }}>
      <h2 className="text-xl font-bold">{t('wegiLobby.codeNodig')}</h2>
      <p className="text-sm text-white/70">{t('wegiLobby.codeUitleg')}</p>
      <Input className="text-black" value={code} onChange={e => setCode(e.target.value)} placeholder={t('wegiTafel.code')} required />
      <Button type="submit" disabled={busy}>{t('wegiTafel.verder')}</Button>
    </form>
  );
}

export const card = 'rounded-xl border border-white/15 bg-black/30 p-4';
