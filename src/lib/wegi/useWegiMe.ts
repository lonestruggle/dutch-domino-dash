// Wegi v2: wie ben ik (spelersaccount, coins, beheerder?) en de instellingen van de site.
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { wdb, type WdPlayer } from './api';

export interface WdSettings {
  registration_open: boolean; online_allowed: boolean; bots_allowed: boolean; wega_enabled: boolean;
  start_coins: number; daily_bonus: number; wega_stakes: number[]; wega_claim_secs: number[];
  avatars_for_all?: boolean;
}

export function useWegiMe() {
  const { user, loading: authLoading } = useAuth();
  const [me, setMe] = useState<WdPlayer | null | undefined>(undefined);
  const [settings, setSettings] = useState<WdSettings | null>(null);
  const [admin, setAdmin] = useState(false);

  const reload = useCallback(async () => {
    if (!user) return;
    const [p, s] = await Promise.all([
      wdb.from('wd_players').select('*').eq('user_id', user.id).maybeSingle(),
      wdb.from('wd_settings').select('*').eq('id', 1).maybeSingle(),
    ]);
    setMe(p.data || null); setSettings(s.data || null);
  }, [user]);

  useEffect(() => {
    if (!user) { setMe(undefined); return; }
    reload();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (supabase.rpc as any)('has_role', { _user_id: user.id, _role: 'admin' }).then((r: { data: boolean }) => setAdmin(!!r.data), () => setAdmin(false));
    const ch = wdb.channel('wegi-me-' + user.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wd_players', filter: `user_id=eq.${user.id}` }, () => reload())
      .subscribe();
    const iv = setInterval(reload, 15000);
    return () => { clearInterval(iv); wdb.removeChannel(ch); };
  }, [user, reload]);

  return { user, authLoading, me, settings, admin, reload };
}
