// Wegi v2: wie ben ik (spelersaccount, coins, beheerder?) en de instellingen van de site.
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { wdb, type WdPlayer } from './api';

export interface WdSettings {
  registration_open: boolean; online_allowed: boolean; bots_allowed: boolean; wega_enabled: boolean;
  start_coins: number; daily_bonus: number; wega_stakes: number[]; wega_claim_secs: number[];
  avatars_for_all?: boolean;
  chat_enabled?: boolean; emotes_enabled?: boolean; slam_enabled?: boolean; mega_enabled?: boolean; glide_enabled?: boolean; watch_enabled?: boolean; maintenance?: boolean;
}

// een beperking die op jou staat (alleen jij en het beheer kunnen hem lezen)
export interface WdRestriction { id: number; user_id: string; kind: string; until: string | null; reason: string | null; created_at: string; created_by?: string | null; lifted_at?: string | null }
export const activeOnly = (rs: WdRestriction[]) => rs.filter(r => !r.lifted_at && (!r.until || Date.parse(r.until) > Date.now()));

export function useWegiMe() {
  const { user, loading: authLoading } = useAuth();
  const [me, setMe] = useState<WdPlayer | null | undefined>(undefined);
  const [settings, setSettings] = useState<WdSettings | null>(null);
  const [admin, setAdmin] = useState(false);
  const [mod, setMod] = useState(false);
  const [limits, setLimits] = useState<WdRestriction[]>([]);

  const reload = useCallback(async () => {
    if (!user) return;
    const [p, s, r] = await Promise.all([
      wdb.from('wd_players').select('*').eq('user_id', user.id).maybeSingle(),
      wdb.from('wd_settings').select('*').eq('id', 1).maybeSingle(),
      wdb.from('wd_restrictions').select('*').eq('user_id', user.id).is('lifted_at', null),
    ]);
    setMe(p.data || null); setSettings(s.data || null); setLimits(activeOnly(r.data || []));
  }, [user]);

  useEffect(() => {
    if (!user) { setMe(undefined); return; }
    reload();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (supabase.rpc as any)('has_role', { _user_id: user.id, _role: 'admin' }).then((r: { data: boolean }) => setAdmin(!!r.data), () => setAdmin(false));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (supabase.rpc as any)('has_role', { _user_id: user.id, _role: 'moderator' }).then((r: { data: boolean }) => setMod(!!r.data), () => setMod(false));
    const ch = wdb.channel('wegi-me-' + user.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wd_players', filter: `user_id=eq.${user.id}` }, () => reload())
      .subscribe();
    const iv = setInterval(reload, 15000);
    return () => { clearInterval(iv); wdb.removeChannel(ch); };
  }, [user, reload]);

  return { user, authLoading, me, settings, admin, mod, limits, reload };
}
