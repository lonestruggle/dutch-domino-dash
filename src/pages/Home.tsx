import { Link, useNavigate } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { WegiBackground } from '@/components/wegi/WegiBackground';
import { Helmet } from 'react-helmet-async';
import { toast } from 'sonner';
import { useAnalytics } from '@/hooks/useAnalytics';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { setAppLanguage } from '@/i18n';
import { DominoIcon } from '@/components/DominoIcon';
import { useWegiMe } from '@/lib/wegi/useWegiMe';
import { wegi } from '@/lib/wegi/api';
import { Globe, Menu, Trophy, UserCircle, Shield, Dices, Users, Bot, Coins, ChevronRight, LogOut, Download } from 'lucide-react';
import { isInstalledApp } from '@/lib/install';
import { OnlineBadge } from '@/lib/wegi/online';

// Homepagina in dezelfde stijl als de lobby: foto met een lichte laag, grote knoppen.
// Taal en uitloggen zitten in het menu rechtsboven. Beheer zie je alleen als beheerder of moderator.
const nlDay = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });
const fmt = (n: number) => new Intl.NumberFormat('nl-NL').format(n);

const tile = 'wtile flex flex-col gap-2 rounded-2xl border border-white/15 bg-w-card/45 p-4 min-h-[108px] text-white hover:bg-w-card/55 transition-colors';

export default function Home() {
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();
  const lang = (i18n.resolvedLanguage || i18n.language || 'nl').slice(0, 2);
  const { trackPageView } = useAnalytics();
  const { signOut, isAuthenticated } = useAuth();
  const { user, me, admin, mod, reload, settings } = useWegiMe();
  const [username, setUsername] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => { trackPageView('home'); }, [trackPageView]);

  useEffect(() => {
    if (!user) { setUsername(''); return; }
    supabase.from('profiles').select('username').eq('user_id', user.id).maybeSingle()
      .then(({ data }) => setUsername(data?.username || ''));
  }, [user]);

  // menu sluiten bij klikken ernaast
  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menuOpen]);

  const raw = String(me?.bonus_day || '');
  const lastBonus = raw.includes('T') ? nlDay(new Date(raw)) : raw.slice(0, 10);
  const bonusOpen = !!me && lastBonus !== nlDay(new Date());
  const claimBonus = async () => {
    setBusy(true);
    try { const r = await wegi<{ amount: number }>('bonus'); toast.success(t('wegiTafel.bonusOk', { n: fmt(r.amount) })); await reload(); }
    catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  };
  const handleSignOut = async () => { setMenuOpen(false); await signOut(); navigate('/'); };
  const name = me?.name || username;
  const loggedIn = isAuthenticated && !!user;

  return (
    <div className="relative min-h-screen text-white font-sans">
      <Helmet>
        <html lang={lang} />
        <title>{t('home.metaTitle')}</title>
        <meta name="description" content={t('home.metaDescription')} />
        <meta property="og:title" content={t('home.metaTitle')} />
        <meta property="og:description" content={t('home.metaDescription')} />
      </Helmet>

      {/* achtergrond: dezelfde als op alle andere pagina's */}
      <WegiBackground />

      <div className="relative mx-auto flex min-h-screen max-w-5xl flex-col gap-6 px-4 pb-6 pt-4 sm:px-6">
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <DominoIcon className="h-8 w-8 text-white" size={32} />
            <span className="wbrand text-xl font-extrabold">{t('home.brand')}</span>
            <OnlineBadge className="ml-1" />
          </div>
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              aria-label={t('home.menu')}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(o => !o)}
              className="flex h-11 items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-3 text-sm font-semibold hover:bg-white/20"
            >
              <Globe className="h-4 w-4" aria-hidden />
              {lang.toUpperCase()}
              <Menu className="h-4 w-4" aria-hidden />
            </button>
            {menuOpen ? (
              <div className="absolute right-0 top-12 z-20 flex w-56 flex-col gap-1 rounded-2xl border border-white/15 bg-[rgb(var(--w-card))] p-2 shadow-2xl">
                <div className="px-2 pt-1 text-xs text-white/60">{t('home.taal')}</div>
                <div className="flex gap-1.5 px-1 pb-1">
                  <button type="button" onClick={() => { setAppLanguage('nl'); setMenuOpen(false); }} className={`h-10 flex-1 rounded-lg border border-white/20 text-sm font-semibold ${lang === 'nl' ? 'bg-w-accent text-w-ink' : 'hover:bg-white/10'}`}>Nederlands</button>
                  <button type="button" onClick={() => { setAppLanguage('en'); setMenuOpen(false); }} className={`h-10 flex-1 rounded-lg border border-white/20 text-sm font-semibold ${lang === 'en' ? 'bg-w-accent text-w-ink' : 'hover:bg-white/10'}`}>English</button>
                </div>
                {loggedIn ? (
                  <>
                    <div className="h-px bg-white/10" />
                    <button type="button" onClick={handleSignOut} className="flex h-11 items-center gap-2 rounded-lg px-2 text-left text-sm font-semibold text-red-300 hover:bg-white/10">
                      <LogOut className="h-4 w-4" aria-hidden />{t('home.uitloggen')}
                    </button>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
        </header>

        {loggedIn ? (
          <>
            <section className="flex flex-col gap-2.5">
              <div className="text-sm text-white/85 [text-shadow:0_1px_10px_rgba(0,0,0,0.75)]">{t('home.welkomTerug')}</div>
              {/* naam met je coins erachter; de dagbonus (met bedrag) ernaast zolang je hem vandaag nog niet hebt gehad */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <h1 className="text-3xl font-extrabold tracking-tight [text-shadow:0_1px_10px_rgba(0,0,0,0.75)]">{name || '…'}</h1>
                {me ? (
                  <div className="wpill flex h-9 items-center gap-1.5 rounded-full bg-w-card/50 px-3 text-[15px] font-bold" aria-label={t('home.coins', { n: fmt(me.coins) })}>
                    <Coins className="h-4 w-4 text-w-gold" aria-hidden />
                    {fmt(me.coins)}
                  </div>
                ) : null}
                {me && bonusOpen ? (
                  <button type="button" disabled={busy} onClick={claimBonus} className="wsec flex h-9 items-center gap-1.5 rounded-full bg-[#f4efe6] px-3.5 text-sm font-bold text-neutral-900 hover:bg-white disabled:opacity-60">
                    {t('home.dagbonusPlus', { n: fmt(settings?.daily_bonus ?? 0) })}
                  </button>
                ) : null}
              </div>
            </section>

            <div className="flex flex-wrap gap-4">
              <section className="wcard wfeature flex min-w-0 flex-[999_1_480px] flex-col gap-3 self-start rounded-[18px] border border-white/15 bg-w-card/50 p-5 sm:p-7">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-w-accent/20">
                    <DominoIcon className="h-6 w-6 text-w-light" size={24} />
                  </div>
                  <h2 className="text-2xl font-extrabold">{t('home.multiplayer')}</h2>
                </div>
                <p className="text-[15px] leading-relaxed text-white/85">{t('home.multiplayerDesc')}</p>
                <Link to="/wegi" className="wbtn flex h-11 w-full items-center justify-center rounded-xl bg-w-accent text-w-ink px-6 text-base font-extrabold hover:bg-w-accent/90 sm:w-fit">
                  {t('home.joinMultiplayer')}
                </Link>
              </section>

              <div className="wtiles grid min-w-0 flex-[1_1_300px] grid-cols-2 gap-3">
                <Link to="/mens" className={tile}>
                  <Dices className="h-6 w-6" aria-hidden />
                  <span className="text-[15px] font-bold leading-tight">{t('home.mensTitle')}</span>
                </Link>
                <Link to="/wegi/ranglijst" className={tile}>
                  <Trophy className="h-6 w-6" aria-hidden />
                  <span className="text-[15px] font-bold">{t('home.ranglijst')}</span>
                </Link>
                {!isInstalledApp() ? (
                  <Link to="/download" className={tile}>
                    <Download className="h-6 w-6" aria-hidden />
                    <span className="text-[15px] font-bold">{t('home.download')}</span>
                    <span className="text-[13px] text-white/70">{t('home.downloadSub')}</span>
                  </Link>
                ) : null}
                <Link to="/wegi/profiel" className={tile}>
                  <UserCircle className="h-6 w-6" aria-hidden />
                  <span className="text-[15px] font-bold">{t('home.profiel')}</span>
                  <span className="text-[13px] text-white/70">{t('home.profielSub')}</span>
                </Link>
                {admin || mod ? (
                  <Link to="/wegi/beheer" className="wtile flex min-h-[108px] flex-col gap-2 rounded-2xl border border-w-accent/50 bg-w-accent/15 p-4 text-white hover:bg-w-accent/25">
                    <Shield className="h-6 w-6 text-w-light" aria-hidden />
                    <span className="text-[15px] font-bold">{t('home.beheer')}</span>
                    <span className="text-[13px] text-w-light">{t('home.beheerSub')}</span>
                  </Link>
                ) : null}
              </div>
            </div>
          </>
        ) : (
          <>
            <section className="flex max-w-xl flex-col gap-3 pt-2">
              <h1 className="text-[34px] font-extrabold leading-[1.08] tracking-tight sm:text-5xl [text-shadow:0_1px_10px_rgba(0,0,0,0.75)]">{t('home.gastTitel')}</h1>
              <p className="text-base leading-relaxed text-white/90 [text-shadow:0_1px_10px_rgba(0,0,0,0.75)]">{t('home.gastTekst')}</p>
            </section>
            <section className="flex max-w-xl flex-col gap-2.5 sm:flex-row">
              <Link to="/auth" className="wbtn flex h-[54px] w-full flex-none sm:flex-1 items-center justify-center rounded-2xl bg-w-accent text-w-ink text-[17px] font-extrabold hover:bg-w-accent/90">{t('home.inloggen')}</Link>
              <Link to="/auth?tab=signup" className="flex h-[54px] w-full flex-none sm:flex-1 items-center justify-center rounded-2xl border border-white/35 bg-white/10 text-[17px] font-bold hover:bg-white/20">{t('home.accountMaken')}</Link>
            </section>
            <section className="wcard flex max-w-xl flex-col gap-3 rounded-[18px] border border-white/15 bg-w-card/50 p-4">
              {[
                { icon: Users, title: t('home.f1'), sub: t('home.f1Sub') },
                { icon: Coins, title: t('home.f2'), sub: t('home.f2Sub') },
                { icon: Bot, title: t('home.f3'), sub: t('home.f3Sub') },
              ].map(({ icon: Icon, title, sub }) => (
                <div key={title} className="flex items-start gap-3">
                  <Icon className="mt-0.5 h-5 w-5 flex-none text-w-light" aria-hidden />
                  <div><div className="text-[15px] font-bold">{title}</div><div className="mt-0.5 text-sm text-white/75">{sub}</div></div>
                </div>
              ))}
            </section>
            {!isInstalledApp() ? (
              <Link to="/download" className="wcard flex max-w-xl items-center gap-3.5 rounded-2xl border border-white/15 bg-w-card/45 p-4 hover:bg-w-card/55">
                <Download className="h-6 w-6" aria-hidden />
                <div className="flex-1"><div className="text-[15px] font-bold">{t('home.download')}</div><div className="mt-0.5 text-[13px] text-white/70">{t('home.downloadSub')}</div></div>
                <ChevronRight className="h-5 w-5" aria-hidden />
              </Link>
            ) : null}
            <Link to="/mens" className="wcard flex max-w-xl items-center gap-3.5 rounded-2xl border border-white/15 bg-w-card/45 p-4 hover:bg-w-card/55">
              <Dices className="h-6 w-6" aria-hidden />
              <div className="flex-1"><div className="text-[15px] font-bold">{t('home.mensTitle')}</div><div className="mt-0.5 text-[13px] text-white/70">{t('home.mensSub')}</div></div>
              <ChevronRight className="h-5 w-5" aria-hidden />
            </Link>
          </>
        )}

        <p className="mt-auto text-center text-xs text-white/85 [text-shadow:0_1px_10px_rgba(0,0,0,0.75)]">{t('home.voet')}</p>
      </div>
    </div>
  );
}
