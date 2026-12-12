// Installeren als app (web-app): de browser biedt dat één keer aan via 'beforeinstallprompt'.
// We vangen dat meteen bij het opstarten op, zodat de knop op de downloadpagina het later kan gebruiken.
import { useEffect, useState } from 'react';

type Prompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
let deferred: Prompt | null = null;
const subs = new Set<() => void>();
const ping = () => subs.forEach(f => f());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e as Prompt; ping(); });
  window.addEventListener('appinstalled', () => { deferred = null; ping(); });
}

export type Platform = 'ios' | 'android' | 'windows' | 'mac' | 'linux' | 'other';
export function detectPlatform(): Platform {
  const ua = navigator.userAgent || '';
  const iPadOS = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;   // iPad doet zich voor als Mac
  if (/iPhone|iPad|iPod/.test(ua) || iPadOS) return 'ios';
  if (/Android/.test(ua)) return 'android';
  if (/Windows/.test(ua)) return 'windows';
  if (/Macintosh|Mac OS X/.test(ua)) return 'mac';
  if (/Linux/.test(ua)) return 'linux';
  return 'other';
}
export type Browser = 'safari' | 'chrome' | 'edge' | 'samsung' | 'firefox' | 'other';
export function detectBrowser(): Browser {
  const ua = navigator.userAgent || '';
  if (/SamsungBrowser/.test(ua)) return 'samsung';
  if (/Edg\//.test(ua)) return 'edge';
  if (/Firefox|FxiOS/.test(ua)) return 'firefox';
  if (/Chrome|CriOS/.test(ua)) return 'chrome';
  if (/Safari/.test(ua)) return 'safari';
  return 'other';
}
// Draait dit al als geïnstalleerde app (of als het pc-programma)? Dan is er niets te downloaden.
export function isInstalledApp(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia?.('(display-mode: standalone)').matches || nav.standalone === true || /Electron/.test(navigator.userAgent);
}

export function useInstallPrompt() {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force(n => n + 1); subs.add(f); return () => { subs.delete(f); }; }, []);
  return {
    canPrompt: !!deferred,
    prompt: async () => { if (!deferred) return false; const d = deferred; await d.prompt(); const r = await d.userChoice; deferred = null; ping(); return r.outcome === 'accepted'; },
  };
}
