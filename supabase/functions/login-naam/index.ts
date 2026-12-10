// Inloggen met je naam in plaats van je e-mailadres.
// Het e-mailadres wordt alleen hier op de server opgezocht en gaat nooit naar de browser.
// Aanroep: POST { name, password } → { ok: true, access_token, refresh_token } of { ok: false }.
// Een onbekende naam en een fout wachtwoord geven precies hetzelfde antwoord.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const nope = () => json({ ok: false, error: 'login' }, 401);

const url = Deno.env.get('SUPABASE_URL') ?? '';
const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const anon = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

async function findUserId(name: string): Promise<string | null> {
  // 1) de spelersnaam van Wegi (uniek, hoofdletters tellen niet)
  const like = name.replace(/[\\%_]/g, (c) => '\\' + c);
  const p = await admin.from('wd_players').select('user_id').ilike('name', like).limit(2);
  if (p.data && p.data.length === 1) return p.data[0].user_id as string;
  // 2) de gebruikersnaam van het account (exact)
  const q = await admin.from('profiles').select('user_id').eq('username', name).limit(2);
  if (q.data && q.data.length === 1) return q.data[0].user_id as string;
  return null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ ok: false, error: 'Alleen POST.' }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const name = String(body.name ?? '').trim();
    const password = String(body.password ?? '');
    if (name.length < 2 || name.length > 64 || !password || password.length > 200) return nope();

    const uid = await findUserId(name);
    if (!uid) return nope();
    const { data: u } = await admin.auth.admin.getUserById(uid);
    const email = u?.user?.email;
    if (!email) return nope();

    // inloggen gaat via de gewone Supabase-inlog, met dezelfde beveiliging tegen te veel pogingen
    const client = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error || !data.session) return nope();
    return json({ ok: true, access_token: data.session.access_token, refresh_token: data.session.refresh_token });
  } catch (e) {
    console.error('login-naam', e);
    return json({ ok: false, error: 'server' }, 500);
  }
});
