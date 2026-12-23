// Wegi v2: één achtergrond voor de hele site (home, lobby, tafel, ranglijst, profiel, beheer).
// Standaard de foto van de homepagina. In Beheer kan een beheerder een andere foto kiezen (instelling wegi_background_url).
// De oude instelling beta_page_background_url wordt niet meer gebruikt: daar stond een foto met een stock-watermerk.
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

export const WEGI_BG = '/lovable-uploads/c7e39ae4-84d3-4fb2-a05f-4ea95a7010d7.png';
export const BG_KEY = 'wegi_background_url';

let cached: string | null = null;
let pending: Promise<string> | null = null;
export function loadWegiBg(force = false): Promise<string> {
  if (cached && !force) return Promise.resolve(cached);
  if (!pending || force) {
    pending = Promise.resolve(supabase.from('app_settings').select('setting_value').eq('setting_key', BG_KEY).maybeSingle())
      .then(({ data }) => { const v = data?.setting_value; cached = typeof v === 'string' && v ? v : WEGI_BG; return cached; })
      .catch(() => { cached = WEGI_BG; return cached; });
  }
  return pending;
}

export function WegiBackground() {
  const [url, setUrl] = useState<string | null>(cached ?? WEGI_BG);
  useEffect(() => { let on = true; loadWegiBg().then(u => { if (on) setUrl(u); }); return () => { on = false; }; }, []);
  return (
    <>
      <div className="pointer-events-none fixed inset-0 -z-10 bg-neutral-950" aria-hidden="true" />
      {url ? <div className="pointer-events-none fixed inset-0 -z-10 bg-cover bg-center" style={{ backgroundImage: `url('${url}')` }} aria-hidden="true" /> : null}
      <div className="pointer-events-none fixed inset-0 -z-10" style={{ background: 'linear-gradient(180deg, rgb(var(--w-tint) / 0.38) 0%, rgb(var(--w-tint) / 0.68) 100%)' }} aria-hidden="true" />
    </>
  );
}
