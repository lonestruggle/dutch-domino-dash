// Wegi Domino spelserver (Edge Function).
// Elke actie van een speler komt hier binnen; de spelregels staan alleen op de server.
// Aanroep: POST { action: 'register' | 'bonus' | 'quote' | 'createTable' | 'sit' | 'stand' | 'setBot' | 'start' | 'act' | 'tick' | 'leave' | 'stop' | 'adminClose' | 'adminSettings' | 'adminPlayer' | 'adminRole' | 'watch' | 'avatar' | 'sweep', ... }
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { makeHandlers } from '../_shared/wegi/handlers.js';
import { supabaseDb } from '../_shared/wegi/db-supabase.js';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const url = Deno.env.get('SUPABASE_URL') ?? '';
const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
const H = makeHandlers(supabaseDb(admin));
const ACTIONS = new Set(['register', 'bonus', 'quote', 'createTable', 'sit', 'stand', 'setBot', 'start', 'act', 'tick', 'leave', 'stop', 'adminClose', 'adminSettings', 'adminPlayer', 'adminRole', 'watch', 'avatar', 'sweep', 'peekDeal', 'emote', 'modRestrict', 'modLift', 'modKick']);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ ok: false, error: 'Alleen POST.' }, 405);
  try {
    // wie is dit? (het token van de ingelogde speler)
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: { user }, error } = await admin.auth.getUser(token);
    if (error || !user) return json({ ok: false, error: 'Log eerst in.' }, 401);
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || '');
    if (!ACTIONS.has(action)) return json({ ok: false, error: 'Onbekende actie.' }, 400);
    const out = await (H as Record<string, (uid: string, a: unknown) => Promise<unknown>>)[action](user.id, body);
    return json(out);
  } catch (e) {
    const err = e as { user?: boolean; message?: string };
    if (err.user) return json({ ok: false, error: err.message }, 400);   // een spelregel: netjes terug naar de speler
    console.error('wegi', e);
    return json({ ok: false, error: 'Er ging iets mis op de server.' }, 500);
  }
});
