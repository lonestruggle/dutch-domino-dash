// Wegi v2: thema's. Eén thema geldt voor de hele site (en de 3D-tafel); de beheerder kiest het in Beheer → Instellingen.
// Het thema staat in app_settings onder THEME_KEY. Elke kleur is een CSS-variabele met "r g b", zodat Tailwind er
// doorzichtigheid op kan zetten (bg-w-accent/20 enz., zie tailwind.config.ts).
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

export const THEME_KEY = 'wegi_theme';
const CACHE = 'wegi_theme_cache';

export interface Theme {
  id: string;
  nl: string; en: string;
  accent: string;      // knoppen, gekozen keuzes
  ink: string;         // tekst op de accentkleur
  light: string;       // lichte accenttint voor tekst en iconen op donker
  gold: string;        // coins en tweede kleur
  card: string;        // kaarten en balken (met doorzichtigheid erover)
  tint: string;        // kleurwaas over de achtergrondfoto
  soft: string;        // tweede knoppen (Verlaten, Dagbonus)
  softInk: string;
}

// Een thema is een stijl: kleuren én de vorm van kaarten, knoppen en menu's (zie de regels voor [data-wegi-theme] in
// src/index.css en op de 3D-tafel). Klassiek = donker glas; Café = groen vilt, gouden randen, sierletter, menu als lijst.
export const THEMES: Theme[] = [
  { id: 'klassiek', nl: 'Klassiek', en: 'Classic', accent: '#EA580C', ink: '#FFFFFF', light: '#FDBA74', gold: '#FBBF24', card: '#000000', tint: '#000000', soft: '#F6F1E7', softInk: '#2A2118' },
  { id: 'cafe', nl: 'Café', en: 'Café', accent: '#D9A93A', ink: '#1A1405', light: '#F1D58A', gold: '#D9A93A', card: '#183A25', tint: '#000000', soft: '#F1E4C4', softInk: '#1A1405' },
];
export const DEFAULT_THEME = 'klassiek';
export const themeById = (id: string | null | undefined) => THEMES.find(t => t.id === id) || THEMES[0];

const rgb = (hex: string) => { const n = parseInt(hex.slice(1), 16); return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`; };
// voor de knoppen (shadcn gebruikt "h s% l%")
function hsl(hex: string) {
  const n = parseInt(hex.slice(1), 16), r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  let h = 0, s = 0;
  if (d) { s = d / (1 - Math.abs(2 * l - 1)); h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
  return `${Math.round(h)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%`;
}

export function applyTheme(t: Theme) {
  const s = document.documentElement.style;
  s.setProperty('--w-accent', rgb(t.accent)); s.setProperty('--w-ink', rgb(t.ink)); s.setProperty('--w-light', rgb(t.light));
  s.setProperty('--w-gold', rgb(t.gold)); s.setProperty('--w-card', rgb(t.card)); s.setProperty('--w-tint', rgb(t.tint));
  s.setProperty('--primary', hsl(t.accent)); s.setProperty('--primary-foreground', hsl(t.ink)); s.setProperty('--ring', hsl(t.accent));
  s.setProperty('--secondary', hsl(t.soft)); s.setProperty('--secondary-foreground', hsl(t.softInk));
  document.documentElement.dataset.wegiTheme = t.id;
  try { localStorage.setItem(CACHE, t.id); } catch { /* geen opslag */ }
  window.dispatchEvent(new CustomEvent('wegi-theme', { detail: t }));
}

// eerst wat dit apparaat de vorige keer zag (geen flits), daarna wat er in de database staat
export async function loadTheme() {
  try { applyTheme(themeById(localStorage.getItem(CACHE))); } catch { applyTheme(THEMES[0]); }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase.from as any)('app_settings').select('setting_value').eq('setting_key', THEME_KEY).maybeSingle();
  if (!error) applyTheme(themeById(data?.setting_value));   // bij een fout: houd wat dit apparaat al had
}

export async function saveTheme(id: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase.from as any)('app_settings').upsert({ setting_key: THEME_KEY, setting_value: id }, { onConflict: 'setting_key' });
  if (error) throw error;
  applyTheme(themeById(id));
}

export function useTheme() {
  const [t, setT] = useState<Theme>(() => themeById(document.documentElement.dataset.wegiTheme));
  useEffect(() => { const f = (e: Event) => setT((e as CustomEvent<Theme>).detail); window.addEventListener('wegi-theme', f); return () => window.removeEventListener('wegi-theme', f); }, []);
  return t;
}

// wat de 3D-tafel nodig heeft
export const tableTheme = (t: Theme) => ({ id: t.id, accent: t.accent, ink: t.ink, light: t.light, card: t.card });
