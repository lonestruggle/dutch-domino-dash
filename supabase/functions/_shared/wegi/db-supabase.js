// Opslag voor de spelserver via Supabase (service-sleutel: alleen op de server).
const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

export function supabaseDb(sb) {
  return {
    async player(uid) { return must(await sb.from('wd_players').select('*').eq('user_id', uid).maybeSingle()); },
    async players(uids) { const rows = must(await sb.from('wd_players').select('*').in('user_id', uids)); return Object.fromEntries(rows.map(r => [r.user_id, r])); },
    async settings() { return must(await sb.from('wd_settings').select('*').eq('id', 1).single()); },
    async inviteCode() { return must(await sb.from('wd_settings_secret').select('invite_code').eq('id', 1).single()).invite_code; },
    async nameTaken(name, uid) { const rows = must(await sb.from('wd_players').select('user_id,name').ilike('name', name.replace(/[%_\\]/g, c => '\\' + c))); return rows.some(r => r.user_id !== uid && r.name.trim().toLowerCase() === name.toLowerCase()); },
    async accountName(uid) { const r = must(await sb.from('profiles').select('username').eq('user_id', uid).maybeSingle()); return r ? r.username : ''; },
    async insertPlayer(uid, name) { must(await sb.from('wd_players').insert({ user_id: uid, name })); },
    async book(uid, amount, reason, table = null, hand = null) { return must(await sb.rpc('wd_book_coins', { _uid: uid, _amount: amount, _reason: reason, _table: table, _hand: hand })); },
    async setBonusDay(uid, day, prev) {
      let q = sb.from('wd_players').update({ bonus_day: day }).eq('user_id', uid);
      q = prev ? q.eq('bonus_day', prev) : q.is('bonus_day', null);
      return must(await q.select('user_id')).length === 1;
    },
    async table(id) { return must(await sb.from('wd_tables').select('*').eq('id', id).maybeSingle()); },
    async insertTable(t) { return must(await sb.from('wd_tables').insert(t).select('id').single()).id; },
    async updateTable(id, patch, expectedSeats) {
      if (patch.seats && expectedSeats) {
        const ok = must(await sb.rpc('wd_set_seats', { _table: id, _expected: expectedSeats, _seats: patch.seats }));
        if (!ok) throw Object.assign(new Error('Iemand anders was je net voor. Probeer het nog eens.'), { user: true });
        const rest = { ...patch }; delete rest.seats; if (!Object.keys(rest).length) return;
        patch = rest;
      }
      must(await sb.from('wd_tables').update({ ...patch, active_at: new Date().toISOString() }).eq('id', id));
    },
    async game(id) {
      const g = must(await sb.from('wd_games').select('rev').eq('table_id', id).maybeSingle()); if (!g) return null;
      const s = must(await sb.from('wd_game_secret').select('secret').eq('table_id', id).maybeSingle()); if (!s) return null;
      return { rev: g.rev, secret: s.secret };
    },
    async commit(o) {
      return must(await sb.rpc('wd_commit_game', { _table: o.table, _rev: o.rev, _gid: o.gid, _hand_no: o.hand_no, _public: o.public, _secret: o.secret, _hands: o.hands, _book: o.book, _stats: o.stats, _table_patch: o.patch }));
    },
    async watchSeen(table, uid, hidden, atIso) { must(await sb.from('wd_watchers').upsert({ table_id: table, user_id: uid, hidden, seen_at: atIso })); },
    async watcherCount(table, sinceIso) { const r = await sb.from('wd_watchers').select('user_id', { count: 'exact', head: true }).eq('table_id', table).eq('hidden', false).gte('seen_at', sinceIso); if (r.error) throw r.error; return r.count || 0; },
    async setAdmin(uid, on) { if (on) { const r = must(await sb.from('user_roles').select('user_id').eq('user_id', uid).eq('role', 'admin')); if (!r.length) must(await sb.from('user_roles').insert({ user_id: uid, role: 'admin' })); } else must(await sb.from('user_roles').delete().eq('user_id', uid).eq('role', 'admin')); },
    async roles(uid) { const r = must(await sb.from('user_roles').select('role').eq('user_id', uid)); const k = r.map(x => x.role); return { admin: k.includes('admin'), mod: k.includes('moderator') }; },
    async setRole(uid, role) {
      must(await sb.from('user_roles').delete().eq('user_id', uid).in('role', ['admin', 'moderator']));
      if (role === 'admin' || role === 'moderator') must(await sb.from('user_roles').insert({ user_id: uid, role }));
    },
    async restrictions(uid, nowIso) { return must(await sb.from('wd_restrictions').select('*').eq('user_id', uid).is('lifted_at', null).or(`until.is.null,until.gt.${nowIso}`)); },
    async restriction(id) { return must(await sb.from('wd_restrictions').select('*').eq('id', id).maybeSingle()); },
    async addRestriction(r) { return must(await sb.from('wd_restrictions').insert(r).select('id').single()).id; },
    async liftRestriction(id, by, atIso) { must(await sb.from('wd_restrictions').update({ lifted_at: atIso, lifted_by: by }).eq('id', id).is('lifted_at', null)); },
    async chat(table, seat, text, atIso, oldIso) { must(await sb.from('wd_chat').insert({ table_id: table, seat, text, at: atIso })); await sb.from('wd_chat').delete().lt('at', oldIso); },
    async isAdmin(uid) { return !!must(await sb.rpc('has_role', { _user_id: uid, _role: 'admin' })); },
    async adminLog(actor, action, target, details) { must(await sb.from('wd_admin_log').insert({ actor, action, target, details: details || null })); },
    async saveSettings(s, code) { must(await sb.from('wd_settings').update({ ...s, updated_at: new Date().toISOString() }).eq('id', 1)); if (code) must(await sb.from('wd_settings_secret').update({ invite_code: code }).eq('id', 1)); },
    async setAvatar(uid, avatar) { must(await sb.from('wd_players').update({ avatar, updated_at: new Date().toISOString() }).eq('user_id', uid)); },
    async setStatus(uid, status) { must(await sb.from('wd_players').update({ status }).eq('user_id', uid)); },
    async closeIdle(beforeIso) { return must(await sb.rpc('wd_close_idle', { _before: beforeIso })); },
  };
}
