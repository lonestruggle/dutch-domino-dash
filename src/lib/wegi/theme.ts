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

export const THEMES: Theme[] = [
  { id: 'klassiek', nl: 'Klassiek', en: 'Classic', accent: '#EA580C', ink: '#FFFFFF', light: '#FDBA74', gold: '#FBBF24', card: '#000000', tint: '#000000', soft: '#F6F1E7', softInk: '#2A2118' },
  { id: 'curacao', nl: 'Curaçao', en: 'Curaçao', accent: '#F9D71C', ink: '#2B2300', light: '#FDE68A', gold: '#2DD4E8', card: '#0A1C4A', tint: '#0A2A6B', soft: '#DCE8FF', softInk: '#0A1C4A' },
  { id: 'caribisch', nl: 'Caribisch', en: 'Caribbean', accent: '#FF6B4A', ink: '#FFFFFF', light: '#FFB4A2', gold: '#FFC857', card: '#0C3A41', tint: '#0B5560', soft: '#FFE9D6', softInk: '#4A2412' },
  { id: 'cafe', nl: 'Café', en: 'Café', accent: '#E8B33A', ink: '#2E2000', light: '#F3D58A', gold: '#E8B33A', card: '#16261A', tint: '#17361F', soft: '#F1E4C4', softInk: '#2E2000' },
  { id: 'zonsondergang', nl: 'Zonsondergang', en: 'Sunset', accent: '#F43F5E', ink: '#FFFFFF', light: '#FDA4AF', gold: '#FB923C', card: '#2A1035', tint: '#4A1450', soft: '#FFE4E6', softInk: '#4C0519' },
  { id: 'carnaval', nl: 'Carnaval', en: 'Carnival', accent: '#D946EF', ink: '#FFFFFF', light: '#F0ABFC', gold: '#A3E635', card: '#1C0F33', tint: '#3B0F6B', soft: '#F5E1FF', softInk: '#3B0764' },
  { id: 'oceaan', nl: 'Oceaan', en: 'Ocean', accent: '#06B6D4', ink: '#04252C', light: '#67E8F9', gold: '#FDE047', card: '#0A2230', tint: '#083344', soft: '#DDF7FC', softInk: '#083344' },
  { id: 'feestdagen', nl: 'Feestdagen', en: 'Holidays', accent: '#DC2626', ink: '#FFFFFF', light: '#FCA5A5', gold: '#FACC15', card: '#0E2416', tint: '#14532D', soft: '#FDECEC', softInk: '#5B0E0E' },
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
