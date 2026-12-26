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
  light_ui?: boolean;  // lichte kaarten met donkere tekst (zie [data-wegi-light] in index.css)
  table: { glass: string; border: string; radius: string; font: string; gold: string };   // panelen op de 3D-tafel
  preview: { bg: string; border: string; radius: number; text: string; font?: string; btnBg: string; btnText: string; btnBorder: string; btnRadius: number; chipBg: string; chipText: string; chipBorder: string; shadow?: string };
}

// Een thema is een stijl: kleuren én de vorm van kaarten, knoppen en menu's (zie de regels voor [data-wegi-theme] in
// src/index.css en op de 3D-tafel). Klassiek = donker glas; Café = groen vilt, gouden randen, sierletter, menu als lijst.
export const THEMES: Theme[] = [
  { id: 'klassiek', nl: 'Klassiek', en: 'Classic', accent: '#EA580C', ink: '#FFFFFF', light: '#FDBA74', gold: '#FBBF24', card: '#000000', tint: '#000000', soft: '#F6F1E7', softInk: '#2A2118',
    table: { glass: 'rgba(16,22,34,.62)', border: '1px solid rgba(255,255,255,.14)', radius: '16px', font: "'Baloo 2',sans-serif", gold: '#ffc94a' },
    preview: { bg: 'rgba(0,0,0,.55)', border: '1px solid rgba(255,255,255,.15)', radius: 12, text: '#fff', btnBg: '#EA580C', btnText: '#fff', btnBorder: 'none', btnRadius: 10, chipBg: '#F6F1E7', chipText: '#2A2118', chipBorder: 'none' } },
  { id: 'cafe', nl: 'Café', en: 'Café', accent: '#D9A93A', ink: '#1A1405', light: '#F1D58A', gold: '#D9A93A', card: '#183A25', tint: '#000000', soft: '#F1E4C4', softInk: '#1A1405',
    table: { glass: 'rgba(18,50,31,.9)', border: '1px solid rgba(217,169,58,.7)', radius: '8px', font: "'Playfair Display',Georgia,serif", gold: '#d9a93a' },
    preview: { bg: '#183A25', border: '1px solid #D9A93A', radius: 6, text: '#F1E4C4', font: "'Playfair Display', Georgia, serif", btnBg: 'transparent', btnText: '#F1D58A', btnBorder: '1.5px solid #D9A93A', btnRadius: 4, chipBg: 'transparent', chipText: '#F1E4C4', chipBorder: '1px solid rgba(217,169,58,.5)' } },
  { id: 'krijtbord', nl: 'Krijtbord', en: 'Chalkboard', accent: '#F4E27A', ink: '#24302B', light: '#F4E27A', gold: '#F4E27A', card: '#1E2824', tint: '#000000', soft: '#F7F3E8', softInk: '#24302B',
    table: { glass: 'rgba(40,54,48,.92)', border: '2px dashed rgba(247,243,232,.55)', radius: '12px', font: "'Patrick Hand',cursive", gold: '#F4E27A' },
    preview: { bg: '#2F3D37', border: '2px dashed rgba(247,243,232,.6)', radius: 10, text: '#F7F3E8', font: "'Patrick Hand', cursive", btnBg: 'transparent', btnText: '#F7F3E8', btnBorder: '2px solid #F7F3E8', btnRadius: 12, chipBg: '#F4E27A', chipText: '#24302B', chipBorder: 'none', shadow: '0 0 0 5px #6B4423' } },
  { id: 'dominosteen', nl: 'Dominosteen', en: 'Domino tile', accent: '#1D1A16', ink: '#F6F0E2', light: '#1D1A16', gold: '#B07D10', card: '#FFFFFF', tint: '#000000', soft: '#FFFFFF', softInk: '#1D1A16', light_ui: true,
    table: { glass: 'rgba(29,26,22,.9)', border: '2px solid rgba(246,240,226,.85)', radius: '16px', font: "'Fredoka',sans-serif", gold: '#F6F0E2' },
    preview: { bg: '#F6F0E2', border: '2px solid #1D1A16', radius: 16, text: '#1D1A16', font: "'Fredoka', sans-serif", btnBg: '#1D1A16', btnText: '#F6F0E2', btnBorder: 'none', btnRadius: 999, chipBg: '#fff', chipText: '#1D1A16', chipBorder: '1.5px solid #1D1A16' } },
  { id: 'mahonie', nl: 'Mahonie', en: 'Mahogany', accent: '#C8874A', ink: '#1E0F07', light: '#E7B887', gold: '#D9A066', card: '#3B1E12', tint: '#000000', soft: '#F3E3CF', softInk: '#2A140A',
    table: { glass: 'rgba(52,26,15,.92)', border: '1.5px solid #B8763F', radius: '6px', font: "'Cinzel',Georgia,serif", gold: '#D9A066' },
    preview: { bg: '#4A2516', border: '1.5px solid #B8763F', radius: 6, text: '#F3E3CF', font: "'Cinzel', Georgia, serif", btnBg: '#C8874A', btnText: '#1E0F07', btnBorder: '1px solid #E7B887', btnRadius: 3, chipBg: 'transparent', chipText: '#F3E3CF', chipBorder: '1px solid #B8763F', shadow: 'inset 0 0 0 3px rgba(0,0,0,.25)' } },
  { id: 'marmer', nl: 'Marmer', en: 'Marble', accent: '#B8892B', ink: '#FFFFFF', light: '#8C6516', gold: '#B8892B', card: '#FFFFFF', tint: '#000000', soft: '#FFFFFF', softInk: '#2A2620', light_ui: true,
    table: { glass: 'rgba(30,28,26,.9)', border: '1.5px solid #C9A04A', radius: '10px', font: "'Cormorant Garamond',Georgia,serif", gold: '#D8B25A' },
    preview: { bg: 'linear-gradient(135deg,#f7f5f1 0%,#ebe7e0 45%,#f7f5f1 52%,#e4dfd6 100%)', border: '1.5px solid #C9A04A', radius: 10, text: '#2A2620', font: "'Cormorant Garamond', Georgia, serif", btnBg: '#B8892B', btnText: '#fff', btnBorder: 'none', btnRadius: 999, chipBg: '#fff', chipText: '#2A2620', chipBorder: '1px solid #C9A04A' } },
  { id: 'leer', nl: 'Leer', en: 'Leather', accent: '#C9A46A', ink: '#1F140B', light: '#E2C694', gold: '#C9A46A', card: '#2B1B10', tint: '#000000', soft: '#EFE2CC', softInk: '#1F140B',
    table: { glass: 'rgba(48,30,18,.93)', border: '1.5px dashed rgba(201,164,106,.8)', radius: '14px', font: "'Bitter',Georgia,serif", gold: '#C9A46A' },
    preview: { bg: '#3A2416', border: '1.5px dashed rgba(201,164,106,.85)', radius: 14, text: '#EFE2CC', font: "'Bitter', Georgia, serif", btnBg: '#C9A46A', btnText: '#1F140B', btnBorder: 'none', btnRadius: 10, chipBg: '#2B1B10', chipText: '#EFE2CC', chipBorder: '1.5px dashed rgba(201,164,106,.7)', shadow: '0 0 0 3px #2B1B10' } },
  { id: 'cognac', nl: 'Cognac', en: 'Cognac', accent: '#C9A227', ink: '#140A03', light: '#E6C766', gold: '#C9A227', card: '#2A1306', tint: '#000000', soft: '#F2E6C9', softInk: '#140A03',
    table: { glass: 'rgba(36,16,5,.93)', border: '1px solid #C9A227', radius: '4px', font: "'Cormorant Garamond',Georgia,serif", gold: '#E6C766' },
    preview: { bg: 'linear-gradient(160deg,#5C2A0B 0%,#2A1306 70%)', border: '1px solid #C9A227', radius: 4, text: '#F2E6C9', font: "'Cormorant Garamond', Georgia, serif", btnBg: '#0E0904', btnText: '#E6C766', btnBorder: '1px solid #C9A227', btnRadius: 2, chipBg: 'transparent', chipText: '#F2E6C9', chipBorder: '1px solid rgba(201,162,39,.6)', shadow: 'inset 0 0 0 3px #2A1306, inset 0 0 0 4px rgba(201,162,39,.55)' } },
  { id: 'whisky', nl: 'Whisky', en: 'Whisky', accent: '#E3A23B', ink: '#1E1206', light: '#F2C47A', gold: '#E3A23B', card: '#2E1C0F', tint: '#000000', soft: '#F4E7CE', softInk: '#1E1206',
    table: { glass: 'rgba(40,25,13,.93)', border: '2px solid #1A120B', radius: '8px', font: "'Alfa Slab One',Georgia,serif", gold: '#F2C47A' },
    preview: { bg: 'repeating-linear-gradient(90deg,#6B4023 0 22px,#5A351C 22px 24px,#74472A 24px 46px,#5A351C 46px 48px)', border: '2px solid #1A120B', radius: 8, text: '#F4E7CE', font: "'Alfa Slab One', Georgia, serif", btnBg: 'linear-gradient(180deg,#F0B24C,#B8651D)', btnText: '#1E1206', btnBorder: '1px solid #1A120B', btnRadius: 8, chipBg: '#F4E7CE', chipText: '#1E1206', chipBorder: '1px solid #1A120B', shadow: 'inset 0 6px 0 #2B2B2B, inset 0 -6px 0 #2B2B2B' } },
  { id: 'rum', nl: 'Rum', en: 'Rum', accent: '#D98A3D', ink: '#1A0C04', light: '#F0B46E', gold: '#D98A3D', card: '#1C0F08', tint: '#000000', soft: '#F6E3C8', softInk: '#1A0C04',
    table: { glass: 'rgba(28,15,8,.93)', border: '3px dashed #A77B4F', radius: '12px', font: "'Abril Fatface',Georgia,serif", gold: '#F0B46E' },
    preview: { bg: 'linear-gradient(180deg,#3A1D0C 0%,#1C0F08 100%)', border: '3px dashed #A77B4F', radius: 12, text: '#F6E3C8', font: "'Abril Fatface', Georgia, serif", btnBg: '#D98A3D', btnText: '#1A0C04', btnBorder: 'none', btnRadius: 999, chipBg: 'transparent', chipText: '#F6E3C8', chipBorder: '2px solid #A77B4F' } },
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
  if (t.light_ui) document.documentElement.dataset.wegiLight = '1'; else delete document.documentElement.dataset.wegiLight;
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
export const tableTheme = (t: Theme) => ({ id: t.id, ...t.table });
