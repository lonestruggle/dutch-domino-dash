// Wegi v2: de ghost-instellingen en de lijst met ghost-namen ophalen (zie ghosts.ts).
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { wdb } from './api';
import { GHOST_KEY, cleanCfg, type Ghost, type GhostCfg } from './ghosts';

export const GHOST_CFG_Q = ['wegi-ghost-cfg'], GHOST_LIST_Q = ['wegi-ghost-list'];

export function useGhostCfg(): GhostCfg {
  const q = useQuery({
    queryKey: GHOST_CFG_Q, refetchInterval: 60000, staleTime: 30000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const r = await (supabase.from as any)('app_settings').select('setting_value').eq('setting_key', GHOST_KEY).maybeSingle();
      return cleanCfg(r.data?.setting_value);
    },
  });
  return q.data || cleanCfg(null);
}

// de namen zelf: alleen voor wie is ingelogd (lobby, ranglijst, beheer)
export function useGhostList(enabled = true): Ghost[] {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: GHOST_LIST_Q, enabled: enabled && !!user, refetchInterval: 60000, staleTime: 30000,
    queryFn: async () => { const r = await wdb.from('wd_ghosts').select('*').order('created_at', { ascending: true }); return (r.data || []) as Ghost[]; },
  });
  return q.data || [];
}

// de klok, zodat teller en tafels vanzelf meebewegen
export function useNow(ms = 15000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const iv = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(iv); }, [ms]);
  return now;
}
