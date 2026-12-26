import { Link } from 'react-router-dom';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Helmet } from 'react-helmet-async';
import { ArrowLeft, Smartphone, Monitor, Laptop, Download as DownloadIcon, Share, PlusSquare, CheckCircle2, MoreVertical } from 'lucide-react';
import { WegiBackground } from '@/components/wegi/WegiBackground';
import { DominoIcon } from '@/components/DominoIcon';
import { supabase } from '@/integrations/supabase/client';
import { detectPlatform, detectBrowser, isInstalledApp, useInstallPrompt, type Platform } from '@/lib/install';

// Downloadpagina: herkent het apparaat en zet de juiste keuze vooraan; de rest staat eronder.
// Telefoon (en Chrome/Edge op pc/Mac): installeren als app. Windows en Mac: een programma om te downloaden;
// de links stelt een beheerder in (Beheer → Instellingen). Zolang er geen link is, staat er 'Binnenkort'.
export const DL_KEYS = { windows: 'download_windows_url', mac: 'download_mac_url' } as const;

type Kind = 'app' | 'windows' | 'mac';
const card = 'flex flex-col gap-3 rounded-[18px] border border-white/15 bg-w-card/55 p-5';
const btn = 'flex h-[52px] items-center justify-center gap-2 rounded-2xl bg-w-accent text-w-ink px-5 text-[16px] font-extrabold hover:bg-w-accent/90 disabled:opacity-60';
const btn2 = 'flex h-11 items-center justify-center gap-2 rounded-xl border border-white/30 bg-white/10 px-4 text-sm font-bold hover:bg-white/20';

function Steps({ items }: { items: React.ReactNode[] }) {
  return <ol className="flex flex-col gap-2 text-[15px] text-white/90">{items.map((x, i) => (
    <li key={i} className="flex items-start gap-2.5"><span className="mt-0.5 flex h-6 w-6 flex-none items-center justify-center rounded-full bg-w-accent/25 text-xs font-bold text-w-light">{i + 1}</span><span className="leading-relaxed">{x}</span></li>
  ))}</ol>;
}

export default function DownloadPage() {
  const { t, i18n } = useTranslation();
  const lang = (i18n.resolvedLanguage || i18n.language || 'nl').slice(0, 2);
  const platform = useMemo<Platform>(() => detectPlatform(), []);
  const browser = useMemo(() => detectBrowser(), []);
  const installed = useMemo(() => isInstalledApp(), []);
  const { canPrompt, prompt } = useInstallPrompt();
  const [links, setLinks] = useState<{ windows: string; mac: string }>({ windows: '', mac: '' });
  const [done, setDone] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (supabase.from as any)('app_settings').select('setting_key,setting_value').in('setting_key', [DL_KEYS.windows, DL_KEYS.mac])
      .then(({ data }: { data: { setting_key: string; setting_value: string | null }[] | null }) => {
        const get = (k: string) => (data || []).find(r => r.setting_key === k)?.setting_value || '';
        setLinks({ windows: get(DL_KEYS.windows), mac: get(DL_KEYS.mac) });
      });
  }, []);

  // volgorde: wat bij dit apparaat hoort eerst
  const order: Kind[] = platform === 'windows' ? (links.windows ? ['windows', 'app', 'mac'] : ['app', 'windows', 'mac'])
    : platform === 'mac' ? (links.mac ? ['mac', 'app', 'windows'] : ['app', 'mac', 'windows'])
    : ['app', 'windows', 'mac'];
  const mine = t(`download.apparaat.${platform}`);

  const appSteps = (): React.ReactNode[] => {
    if (platform === 'ios') return [
      browser === 'safari' ? t('download.ios1') : t('download.iosSafari'),
      <span key="s">{t('download.ios2a')} <Share className="inline h-4 w-4 -translate-y-0.5" aria-label={t('download.delen')} /> {t('download.ios2b')}</span>,
      <span key="p">{t('download.ios3a')} <PlusSquare className="inline h-4 w-4 -translate-y-0.5" aria-hidden /> <b>{t('download.ios3b')}</b></span>,
      t('download.ios4'),
    ];
    if (platform === 'android') return browser === 'firefox'
      ? [t('download.ffAndroid')]
      : [<span key="m">{t('download.and1a')} <MoreVertical className="inline h-4 w-4 -translate-y-0.5" aria-hidden /> {t('download.and1b')}</span>, <b key="i">{t('download.and2')}</b>, t('download.and3')];
    if (platform === 'mac' && browser === 'safari') return [t('download.macSafari1'), <b key="d">{t('download.macSafari2')}</b>];
    if (browser === 'firefox') return [t('download.ffDesktop')];
    return [t('download.desk1'), t('download.desk2')];
  };

  const AppCard = (
    <section key="app" className={card}>
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-w-accent/20"><Smartphone className="h-6 w-6 text-w-light" aria-hidden /></div>
        <div><h2 className="text-xl font-extrabold">{t('download.appTitel')}</h2><p className="text-sm text-white/70">{t('download.appSub')}</p></div>
      </div>
      <p className="text-[15px] leading-relaxed text-white/85">{t('download.appUitleg')}</p>
      {installed ? <p className="flex items-center gap-2 font-bold text-emerald-300"><CheckCircle2 className="h-5 w-5" aria-hidden />{t('download.alGeinstalleerd')}</p>
        : done ? <p className="flex items-center gap-2 font-bold text-emerald-300"><CheckCircle2 className="h-5 w-5" aria-hidden />{t('download.gelukt')}</p>
        : canPrompt ? <button type="button" className={btn} onClick={async () => setDone(await prompt())}><DownloadIcon className="h-5 w-5" aria-hidden />{t('download.installeren')}</button>
        : <Steps items={appSteps()} />}
    </section>
  );
  const ProgCard = (kind: 'windows' | 'mac') => {
    const url = links[kind], Icon = kind === 'windows' ? Monitor : Laptop;
    return (
      <section key={kind} className={card}>
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/10"><Icon className="h-6 w-6" aria-hidden /></div>
          <div><h2 className="text-xl font-extrabold">{t(`download.${kind}Titel`)}</h2><p className="text-sm text-white/70">{t(`download.${kind}Sub`)}</p></div>
        </div>
        {url ? <>
          <a href={url} className={btn} rel="noopener" download><DownloadIcon className="h-5 w-5" aria-hidden />{t(`download.${kind}Knop`)}</a>
          <p className="text-[13px] leading-relaxed text-white/65">{t(`download.${kind}Waarschuwing`)}</p>
        </> : <p className="inline-flex w-fit rounded-full border border-white/20 bg-white/5 px-3 py-1 text-sm font-semibold text-white/75">{t('download.binnenkort')}</p>}
      </section>
    );
  };
  const cards = order.map(k => (k === 'app' ? AppCard : ProgCard(k)));

  return (
    <div className="relative min-h-screen text-white font-sans">
      <Helmet><html lang={lang} /><title>{t('download.metaTitel')}</title><meta name="description" content={t('download.metaTekst')} /></Helmet>
      <WegiBackground />
      <div className="relative mx-auto flex min-h-screen max-w-3xl flex-col gap-5 px-4 pb-8 pt-4 sm:px-6">
        <header className="flex items-center justify-between gap-3">
          <Link to="/" className={btn2}><ArrowLeft className="h-4 w-4" aria-hidden />{t('download.home')}</Link>
          <div className="flex items-center gap-2"><DominoIcon className="h-7 w-7 text-white" size={28} /><span className="text-lg font-extrabold">Wegi Domino</span></div>
        </header>
        <section className="flex flex-col gap-1.5">
          <h1 className="text-3xl font-extrabold tracking-tight [text-shadow:0_1px_10px_rgba(0,0,0,0.75)]">{t('download.titel')}</h1>
          <p className="text-[15px] text-white/85 [text-shadow:0_1px_10px_rgba(0,0,0,0.75)]">{t('download.herkend', { apparaat: mine })}</p>
        </section>
        {cards[0]}
        {cards.length > 1 ? <h2 className="pt-1 text-sm font-bold uppercase tracking-wide text-white/70">{t('download.andere')}</h2> : null}
        <div className="grid gap-4 sm:grid-cols-2">{cards.slice(1)}</div>
      </div>
    </div>
  );
}
