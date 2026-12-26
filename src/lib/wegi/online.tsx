// Hoeveel mensen zijn er nu online? Elke open Wegi Domino-pagina meldt zich aan bij één realtime kanaal (Supabase presence).
// Een ingelogde speler telt één keer (ook met meerdere tabbladen of apparaten); een bezoeker zonder account telt per apparaat.
// useOnlineCount is precies wie er op dit moment is; de badge kan een door de beheerder ingesteld aantal tonen (zie ghosts.ts).
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { ghostOnline } from './ghosts';
import { useGhostCfg, useNow } from './useGhosts';

let count = 0, curKey = '';
let ch: ReturnType<typeof supabase.channel> | null = null;
const subs = new Set<(n: number) => void>();

function deviceKey() {
  try { let k = localStorage.getItem('wegi_device'); if (!k) { k = 'g-' + (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2)); localStorage.setItem('wegi_device', k); } return k; }
  catch { return 'g-' + Math.random().toString(36).slice(2); }
}
function start(uid: string | null) {
  const key = uid ? 'u-' + uid : deviceKey();
  if (ch && key === curKey) return;
  if (ch) { supabase.removeChannel(ch); ch = null; }
  curKey = key;
  const c = supabase.channel('wegi-online', { config: { presence: { key } } });
  c.on('presence', { event: 'sync' }, () => { count = Object.keys(c.presenceState()).length; subs.forEach(f => f(count)); })
    .subscribe(status => { if (status === 'SUBSCRIBED') c.track({ since: Date.now() }); });
  ch = c;
}

// één keer in de app: houdt de aanmelding bij, ook na in- of uitloggen
export function OnlinePresence() {
  const { user } = useAuth();
  useEffect(() => { start(user?.id ?? null); }, [user?.id]);
  return null;
}

export function useOnlineCount() {
  const [n, setN] = useState(count);
  useEffect(() => { subs.add(setN); setN(count); return () => { subs.delete(setN); }; }, []);
  return n;
}

// Wat bezoekers zien: het echte aantal, of (als de beheerder de ghost-teller aan heeft gezet) het ingestelde aantal als dat hoger is
export function useShownOnline() {
  const real = useOnlineCount(), cfg = useGhostCfg(), now = useNow();
  const g = ghostOnline(cfg, now);
  return g === null ? real : Math.max(real, g);
}

// groen bolletje met het aantal; verschijnt pas als het kanaal verbonden is
export function OnlineBadge({ className = '' }: { className?: string }) {
  const { t } = useTranslation();
  const n = useShownOnline();
  if (n < 1) return null;
  return (
    <span className={'inline-flex h-8 items-center gap-1.5 rounded-full bg-black/45 px-3 text-xs font-semibold text-white ' + className} title={t('online.uitleg')} aria-label={t('online.aria', { n })}>
      <span className="relative flex h-2 w-2" aria-hidden>
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60 motion-reduce:hidden" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
      </span>
      {t('online.aantal', { n })}
    </span>
  );
}
