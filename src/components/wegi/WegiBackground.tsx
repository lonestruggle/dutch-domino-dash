// Wegi v2: de achtergrond van lobby en spel, zoals op de oude site.
// De foto komt uit de instelling beta_page_background_url (Beheer → Instellingen);
// staat die niet, dan de standaard dominofoto. Daarover een donkere laag, zonder waas.
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

export const WEGI_BG = '/lovable-uploads/07b47c70-696f-408c-9981-c04375940eea.png';
export const BG_KEY = 'beta_page_background_url';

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
  const [url, setUrl] = useState<string | null>(cached);
  useEffect(() => { let on = true; loadWegiBg().then(u => { if (on) setUrl(u); }); return () => { on = false; }; }, []);
  return (
    <>
      <div className="pointer-events-none fixed inset-0 -z-10 bg-neutral-950" aria-hidden="true" />
      {url ? <div className="pointer-events-none fixed inset-0 -z-10 bg-cover bg-center" style={{ backgroundImage: `url('${url}')` }} aria-hidden="true" /> : null}
      <div className="pointer-events-none fixed inset-0 -z-10" style={{ background: 'linear-gradient(180deg, rgba(0,0,0,0.35) 0%, rgba(0,0,0,0.6) 100%)' }} aria-hidden="true" />
    </>
  );
}
