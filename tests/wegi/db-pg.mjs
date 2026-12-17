// Test-opslag: dezelfde functies als db-supabase.js, maar rechtstreeks op Postgres (als service_role).
import pg from 'pg';
export async function pgDb() {
  const c = new pg.Client({ host: '/tmp/pgd', port: 5499, user: 'postgres', database: process.env.WEGI_DB || 't' });
  await c.connect(); await c.query('SET ROLE service_role');
  const q = async (sql, a = []) => (await c.query(sql, a)).rows;
  return {
    c, q,
    async player(uid) { return (await q('select *, to_char(bonus_day, \'YYYY-MM-DD\') as bonus_day from wd_players where user_id=$1', [uid]))[0] || null; },
    async players(uids) { const r = await q('select * from wd_players where user_id = any($1)', [uids]); return Object.fromEntries(r.map(x => [x.user_id, x])); },
    async settings() { return (await q('select * from wd_settings where id=1'))[0]; },
    async inviteCode() { return (await q('select invite_code from wd_settings_secret where id=1'))[0].invite_code; },
    async nameTaken(n, uid) { return (await q('select 1 from wd_players where lower(btrim(name))=lower(btrim($1)) and user_id<>$2', [n, uid])).length > 0; },
    async accountName(uid) { return ((await q('select username from profiles where user_id=$1', [uid]))[0] || {}).username || ''; },
    async insertPlayer(uid, name) { await q('insert into wd_players(user_id,name) values($1,$2)', [uid, name]); },
    async book(uid, amount, reason, table = null, hand = null) { return (await q('select wd_book_coins($1,$2,$3,$4,$5) as n', [uid, amount, reason, table, hand]))[0].n; },
    async setBonusDay(uid, day, prev) { const r = await q('update wd_players set bonus_day=$2 where user_id=$1 and bonus_day is not distinct from $3 returning 1', [uid, day, prev]); return r.length === 1; },
    async table(id) { return (await q('select * from wd_tables where id=$1', [id]))[0] || null; },
    async insertTable(t) { const k = Object.keys(t); return (await q(`insert into wd_tables(${k.join(',')}) values(${k.map((_, i) => '$' + (i + 1)).join(',')}) returning id`, k.map(x => (x === 'seats' ? JSON.stringify(t[x]) : t[x]))))[0].id; },
    async updateTable(id, patch, expected) {
      if (patch.seats && expected) {
        const ok = (await q('select wd_set_seats($1,$2,$3) as ok', [id, JSON.stringify(expected), JSON.stringify(patch.seats)]))[0].ok;
        if (!ok) throw Object.assign(new Error('Iemand anders was je net voor.'), { user: true });
        patch = { ...patch }; delete patch.seats; if (!Object.keys(patch).length) return;
      }
      const k = Object.keys(patch); await q(`update wd_tables set ${k.map((x, i) => `${x}=$${i + 2}`).join(',')}, active_at=now() where id=$1`, [id, ...k.map(x => (x === 'seats' ? JSON.stringify(patch[x]) : patch[x]))]);
    },
    async game(id) { const r = await q('select g.rev, s.secret from wd_games g join wd_game_secret s using(table_id) where g.table_id=$1', [id]); return r[0] || null; },
    async commit(o) { return (await q('select wd_commit_game($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as r', [o.table, o.rev, o.gid, o.hand_no, JSON.stringify(o.public), JSON.stringify(o.secret), JSON.stringify(o.hands), JSON.stringify(o.book), JSON.stringify(o.stats), JSON.stringify(o.patch)]))[0].r; },
    async watchSeen(table, uid, hidden, atIso) { await q('insert into wd_watchers(table_id,user_id,hidden,seen_at) values($1,$2,$3,$4) on conflict (table_id,user_id) do update set hidden=excluded.hidden, seen_at=excluded.seen_at', [table, uid, hidden, atIso]); },
    async watcherCount(table, sinceIso) { return Number((await q('select count(*) n from wd_watchers where table_id=$1 and not hidden and seen_at >= $2', [table, sinceIso]))[0].n); },
    async setAdmin(uid, on) { if (on) await q("insert into user_roles select $1,'admin' where not exists (select 1 from user_roles where user_id=$1 and role='admin')", [uid]); else await q("delete from user_roles where user_id=$1 and role='admin'", [uid]); },
    async roles(uid) { const k = (await q('select role::text r from user_roles where user_id=$1', [uid])).map(x => x.r); return { admin: k.includes('admin'), mod: k.includes('moderator') }; },
    async setRole(uid, role) { await q("delete from user_roles where user_id=$1 and role in ('admin','moderator')", [uid]); if (role === 'admin' || role === 'moderator') await q('insert into user_roles values ($1,$2)', [uid, role]); },
    async restrictions(uid, nowIso) { return q('select * from wd_restrictions where user_id=$1 and lifted_at is null and (until is null or until > $2)', [uid, nowIso]); },
    async restriction(id) { return (await q('select * from wd_restrictions where id=$1', [id]))[0] || null; },
    async addRestriction(r) { return (await q('insert into wd_restrictions(user_id,kind,until,reason,created_by) values($1,$2,$3,$4,$5) returning id', [r.user_id, r.kind, r.until, r.reason, r.created_by]))[0].id; },
    async liftRestriction(id, by, atIso) { await q('update wd_restrictions set lifted_at=$3, lifted_by=$2 where id=$1 and lifted_at is null', [id, by, atIso]); },
    async chat(table, seat, text, atIso, oldIso) { await q('insert into wd_chat(table_id,seat,text,at) values($1,$2,$3,$4)', [table, seat, text, atIso]); await q('delete from wd_chat where at < $1', [oldIso]); },
    async isAdmin(uid) { return (await q("select has_role($1,'admin') as a", [uid]))[0].a; },
    async adminLog(actor, action, target, details) { await q('insert into wd_admin_log(actor,action,target,details) values($1,$2,$3,$4)', [actor, action, target, details ? JSON.stringify(details) : null]); },
    async saveSettings(s, code) { const k = Object.keys(s); await q(`update wd_settings set ${k.map((x, i) => `${x}=$${i + 1}`).join(',')} where id=1`, k.map(x => s[x])); if (code) await q('update wd_settings_secret set invite_code=$1', [code]); },
    async setAvatar(uid, avatar) { await q('update wd_players set avatar=$2, updated_at=now() where user_id=$1', [uid, avatar == null ? null : JSON.stringify(avatar)]); },
    async setStatus(uid, status) { await q('update wd_players set status=$2 where user_id=$1', [uid, status]); },
    async closeIdle(before) { return (await q('select wd_close_idle($1) as n', [before]))[0].n; },
  };
}
