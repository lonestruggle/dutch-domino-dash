let NOW = 1_800_000_000_000; Date.now = () => NOW;
const { pgDb } = await import('./db-pg.mjs');
const { makeHandlers } = await import('../../supabase/functions/_shared/wegi/handlers.js');
const S = await import('../../supabase/functions/_shared/wegi/server.js');
const db = await pgDb(), H = makeHandlers(db, () => NOW);
const R = []; const ok = (n, c, x = '') => { R.push(c); console.log(c ? 'OK  ' : 'FOUT', n, x); };
const tryErr = async f => { try { await f(); return null; } catch (e) { return e.user ? e.message : 'SERVERFOUT ' + e.message; } };
const A = '00000000-0000-0000-0000-0000000000a1', B = '00000000-0000-0000-0000-0000000000b1', C = '00000000-0000-0000-0000-0000000000c1', D = '00000000-0000-0000-0000-0000000000d1';
await db.q('reset role'); await db.q('insert into auth.users values ($1),($2),($3),($4) on conflict do nothing', [A, B, C, D]); await db.q("insert into user_roles values ($1,'admin')", [C]); await db.q('set role service_role');
// --- account
await db.q('reset role'); await db.q("insert into profiles values ($1,'Anna'),($2,'Bob'),($3,'Chef'),($4,' anna ') on conflict do nothing", [A, B, C, D]); await db.q('set role service_role');
await H.register(A, { name: 'iets anders' }); await H.register(B, {}); await H.register(C, {});
ok('spelersnaam = accountnaam', (await db.player(A)).name === 'Anna' && (await db.player(B)).name === 'Bob', (await db.player(A)).name);
ok('accountnaam al bezet geweigerd', (await tryErr(() => H.register(D, {}))) === 'Je accountnaam is al in gebruik als spelersnaam. Vraag een beheerder om hulp.');
await db.q('reset role'); await db.q("update profiles set username='Dirk' where user_id=$1", [D]); await db.q('set role service_role');
ok('tweede account geweigerd', !!(await tryErr(() => H.register(A, {}))));
ok('startsaldo 500', (await db.player(A)).coins === 500);
await H.bonus(A); ok('dagbonus', (await db.player(A)).coins === 600);
ok('tweede dagbonus geweigerd', !!(await tryErr(() => H.bonus(A))));
NOW += 24 * 3600e3; await H.bonus(A); ok('dagbonus volgende dag', (await db.player(A)).coins === 700);
await H.adminSettings(C, { registration_open: false, invite_code: 'GEHEIM' });
ok('code nodig', (await tryErr(() => H.register(D, { code: 'fout' }))) === 'Die uitnodigingscode klopt niet.');
await H.register(D, { code: 'geheim' }); ok('met goede code', !!(await db.player(D)));
ok('niet-beheerder mag geen instellingen', (await tryErr(() => H.adminSettings(A, { start_coins: 9999 }))) === 'Alleen voor beheerders.');
// --- Wega met 2 mensen
const t1 = (await H.createTable(A, { mode: 'wega', stake: 25, passPct: 50, claimSec: 3 })).table;
await H.sit(B, { table: t1, seat: 2 });
ok('plek bezet geweigerd', !!(await tryErr(() => H.sit(D, { table: t1, seat: 2 }))));
ok('alleen eigenaar start', !!(await tryErr(() => H.start(B, { table: t1 }))));
await H.start(A, { table: t1 });
const g0 = await db.game(t1); ok('spel gestart, 2 spelers, officieel', g0 && g0.secret.official === true && g0.secret.seats.filter(Boolean).length === 2);
// wat ziet Anna? (als ingelogde speler, via de RLS)
const view = async uid => { await db.q('reset role'); await db.q('set role authenticated'); await db.q(`select set_config('request.jwt.sub', $1, false)`, [uid]); const h = await db.q('select seat, tiles from wd_hands where table_id=$1', [t1]); const g = await db.q('select state from wd_games where table_id=$1', [t1]); let sec = 'leesbaar'; try { await db.q('select * from wd_game_secret'); } catch { sec = 'geweigerd'; } await db.q('reset role'); await db.q('set role service_role'); return { h, g: g[0].state, sec }; };
const va = await view(A);
ok('Anna ziet alleen haar eigen hand', va.h.length === 1 && va.h[0].seat === 0, JSON.stringify(va.h.map(x => x.seat)));
ok('openbare stand zonder handen/stapel', !('hands' in va.g) && !('closed' in va.g) && !('dealt' in va.g) && va.g.handCounts[2] === 5);
ok('geheimen onleesbaar', va.sec === 'geweigerd');
ok('coins na inleg', (await db.player(A)).coins === 675 && (await db.player(B)).coins === 475);
// --- spelen: twee mensen die alleen hun eigen hand kennen
const coins0 = (await db.player(A)).coins + (await db.player(B)).coins;
let hands = 0, errs = [], lastHand = 1;
for (let i = 0; i < 4000 && hands < 6; i++) {
  NOW += 300;
  for (const [uid, seat] of [[A, 0], [B, 2]]) {
    const v = await view(uid); const g = v.g, my = v.h.find(x => x.seat === seat); if (!my) continue;
    const mine = my.tiles.now; let a = null;
    if (g.phase === 'claim' && g.waitReady) a = { type: 'ready' };
    else if (g.phase === 'claim' && !g.callAt && !(g.picked || []).includes(seat)) a = { type: 'picked' };
    else if (g.phase === 'claim' && g.callAt) { const c = g.CALLS ? null : null; a = { type: 'claim' }; }
    else if (g.phase === 'play' && g.turn === seat) {
      const e = g.ends; const fit = !e ? (g.startTile ? mine.filter(t => (t[0] === g.startTile[0] && t[1] === g.startTile[1]) || (t[0] === g.startTile[1] && t[1] === g.startTile[0])) : mine) : mine.filter(t => t.includes(e.L) || t.includes(e.R));
      if (fit.length) { const t = fit[0]; a = { type: 'play', tile: t, side: e && !t.includes(e.L) ? 'R' : (e && !t.includes(e.R) ? 'L' : 'R') }; } else a = { type: 'pass' };
    } else if (g.phase === 'handEnd') a = { type: 'next' };
    if (a) { const er = await tryErr(() => H.act(uid, { table: t1, act: a })); if (er && er.startsWith('SERVERFOUT')) errs.push(er); }
  }
  await H.tick(A, { table: t1 });
  const gg = await db.game(t1); if (gg.secret.handNo !== lastHand) { hands++; lastHand = gg.secret.handNo; }
}
ok('6 handen gespeeld zonder serverfouten', hands >= 6 && !errs.length, `handen ${hands} ${errs.slice(0, 2)}`);
const gS = await db.game(t1), pot = gS.secret.pot || 0;
const coins1 = (await db.player(A)).coins + (await db.player(B)).coins;
ok('coins kloppen (wat weg is, ligt in de pot)', coins0 - 50 + 50 === coins0 && coins1 + pot - 50 === coins0 - 50 || coins1 + pot === coins0 + 50, `voor ${coins0} na ${coins1} pot ${pot}`);
const led = await db.q('select user_id, sum(amount)::int s from wd_coin_ledger group by user_id');
const pl = Object.fromEntries((await db.q('select user_id, coins from wd_players')).map(r => [r.user_id, r.coins]));
ok('grootboek = saldo voor iedereen', led.every(r => pl[r.user_id] === r.s), JSON.stringify(led.map(r => [r.s, pl[r.user_id]])));
const st = await db.q('select name, games, wins from wd_players where user_id in ($1,$2)', [A, B]);
ok('statistieken bijgehouden', st.every(r => r.games >= 5), JSON.stringify(st));
// --- tegelijk: vijf keer tick op hetzelfde moment, bij een tafel met bots
const t2 = (await H.createTable(D, { mode: 'klassiek', target: 5 })).table; await H.start(D, { table: t2 });
const before = (await db.game(t2)).secret;
NOW += 60000;   // alles wat moest gebeuren, mag nu
const res = await Promise.allSettled([1, 2, 3, 4, 5].map(() => H.tick(D, { table: t2 })));
const after = (await db.game(t2)).secret;
ok('vijf tegelijk: geen fouten', res.every(r => r.status === 'fulfilled'), JSON.stringify(res.filter(r => r.status === 'rejected').map(r => r.reason.message)));
ok('vijf tegelijk: stand blijft geldig', after.handNo >= before.handNo && (await db.game(t2)).rev >= 2);
// --- verlaten en stoppen
await H.leave(B, { table: t1 });
const after1 = await db.table(t1);
ok('Bob verlaat: te weinig spelers, tafel dicht', after1.status === 'closed' && after1.reason === 'te weinig', after1.status + '/' + after1.reason);
const sumAfter = (await db.player(A)).coins + (await db.player(B)).coins;
ok('na afloop geen coins in de lucht', sumAfter === coins0 + 50, `${sumAfter} vs ${coins0 + 50}`);
ok('Anna kan niet stoppen bij een andere tafel', !!(await tryErr(() => H.stop(A, { table: t2 }))));
await H.stop(D, { table: t2 }); ok('eigenaar stopt', (await db.table(t2)).status === 'closed');
// --- accountnaam wijzigt: spelersnaam gaat mee
await db.q('reset role'); await db.q("update profiles set username='Anneke' where user_id=$1", [A]); await db.q('set role service_role');
ok('naam gaat mee met account', (await db.player(A)).name === 'Anneke', (await db.player(A)).name);
// --- beheerder sluit een lopend Wega-spel: inleg terug, telt niet mee
const before4 = (await db.player(A)).coins + (await db.player(B)).coins, games4 = (await db.player(A)).games;
const t4 = (await H.createTable(A, { mode: 'wega', stake: 25, passPct: 50, claimSec: 3 })).table;
await H.sit(B, { table: t4, seat: 2 }); await H.start(A, { table: t4 });
ok('inleg betaald', (await db.player(A)).coins + (await db.player(B)).coins === before4 - 50);
ok('niet-beheerder kan niet sluiten', (await tryErr(() => H.adminClose(B, { table: t4 }))) === 'Alleen voor beheerders.');
await H.adminClose(C, { table: t4 });
const t4r = await db.table(t4), sec4 = (await db.game(t4)).secret;
ok('beheerder sluit: tafel dicht', t4r.status === 'closed' && t4r.reason === 'beheer', t4r.status + '/' + t4r.reason);
ok('beheerder sluit: inleg terug', (await db.player(A)).coins + (await db.player(B)).coins === before4, `${(await db.player(A)).coins + (await db.player(B)).coins} vs ${before4}`);
ok('beheerder sluit: spel voorbij, pot leeg', sec4.over === true && !sec4.pot);
ok('beheerder sluit: telt niet mee', (await db.player(A)).games === games4);
const led4 = await db.q('select user_id, sum(amount)::int s from wd_coin_ledger group by user_id');
const pl4 = Object.fromEntries((await db.q('select user_id, coins from wd_players')).map(r => [r.user_id, r.coins]));
ok('grootboek klopt met coins', led4.every(r => pl4[r.user_id] === r.s));
// --- beheerder sluit een open tafel
const t5 = (await H.createTable(B, { mode: 'klassiek' })).table; await H.adminClose(C, { table: t5 });
ok('beheerder sluit open tafel', (await db.table(t5)).status === 'closed');
// --- kijkers
const asUser = async (uid, sql, a) => { await db.q('reset role'); await db.q('set role authenticated'); await db.q(`select set_config('request.jwt.sub', $1, false)`, [uid]); try { return await db.q(sql, a); } finally { await db.q('reset role'); await db.q('set role service_role'); } };
const t6 = (await H.createTable(B, { mode: 'klassiek', allowWatch: false })).table;
for (const s of [1, 2, 3]) await H.setBot(B, { table: t6, seat: s, on: true });
await H.start(B, { table: t6 });
ok('geen kijkers: speler mag niet kijken', (await tryErr(() => H.watch(D, { table: t6 }))) === 'Aan deze tafel mag niemand meekijken.');
ok('geen kijkers: beheerder mag onzichtbaar', (await H.watch(C, { table: t6, hidden: true })).watchers === 0);
ok('geen kijkers: speler leest de stand niet', (await asUser(D, 'select 1 from wd_games where table_id=$1', [t6])).length === 0);
ok('geen kijkers: wie meespeelt leest de stand wel', (await asUser(B, 'select 1 from wd_games where table_id=$1', [t6])).length === 1);
ok('geen kijkers: beheerder leest de stand wel', (await asUser(C, 'select 1 from wd_games where table_id=$1', [t6])).length === 1);
ok('kijkerslijst onleesbaar', !!(await asUser(A, 'select 1 from wd_watchers').catch(() => null)) === false);
const t7 = (await H.createTable(B, { mode: 'klassiek' })).table;
ok('kijker telt mee', (await H.watch(D, { table: t7 })).watchers === 1);
ok('zichtbare beheerder telt mee', (await H.watch(C, { table: t7 })).watchers === 2);
ok('onzichtbare beheerder telt niet', (await H.watch(C, { table: t7, hidden: true })).watchers === 1);
ok('speler aan tafel ziet het aantal', (await H.watch(B, { table: t7 })).watchers === 1);
ok('speler kan niet onzichtbaar kijken', (await H.watch(A, { table: t7, hidden: true })).watchers === 2);
NOW += 25000; ok('kijker die weg is telt niet meer', (await H.watch(B, { table: t7 })).watchers === 0);
// --- beheerdersrechten
ok('speler kan geen beheerder maken', (await tryErr(() => H.adminRole(A, { player: B, admin: true }))) === 'Alleen voor beheerders.');
await H.adminRole(C, { player: A, admin: true }); ok('beheerder maakt beheerder', await db.isAdmin(A));
await H.adminRole(C, { player: A, admin: false }); ok('beheerder neemt rechten af', !(await db.isAdmin(A)));
ok('eigen rechten niet veranderen', (await tryErr(() => H.adminRole(C, { player: C, admin: false }))) === 'Je kunt je eigen beheerdersrechten niet veranderen.');
// --- avatars
ok('avatar: speler mag nog niet', (await tryErr(() => H.avatar(A, { cfg: { model: 'man' } }))) === 'Avatars staan nog niet aan voor iedereen.');
const av = (await H.avatar(C, { cfg: { model: 'man', skin: 'donker', beard: true, size: 1.5, acc: ['ketting', '<script>', 'horloge'], url: 'https://x.y/z', evil: { a: 1 }, '__proto__x': 'a' } })).avatar;
ok('avatar: beheerder slaat op, alleen nette waarden', JSON.stringify(av) === JSON.stringify({ model: 'man', skin: 'donker', beard: true, size: 1.5, acc: ['ketting', 'horloge'] }), JSON.stringify(av));
const sortK = o => JSON.stringify(Object.keys(o).sort().map(k => [k, o[k]]));
ok('avatar: staat bij de speler', sortK((await db.player(C)).avatar) === sortK(av));
ok('avatar: onzin geweigerd', (await tryErr(() => H.avatar(C, { cfg: 'tekst' }))) === 'Ongeldige avatar.');
await H.adminSettings(C, { avatars_for_all: true });
ok('avatar: voor iedereen aan', (await db.settings()).avatars_for_all === true);
await H.avatar(A, { cfg: { model: 'vrouw', skin: 'licht' } });
ok('avatar: speler slaat op als het aan staat', (await db.player(A)).avatar.model === 'vrouw');
ok('avatar: spelers lezen elkaars avatar', (await asUser(B, 'select avatar from wd_players where user_id=$1', [A]))[0].avatar.skin === 'licht');
ok('avatar: zelf schrijven kan niet', !!(await asUser(A, "update wd_players set avatar='{\"model\":\"x\"}' where user_id=$1", [A]).then(() => null, e => e)) || (await db.player(A)).avatar.model === 'vrouw');
await H.avatar(A, { cfg: null }); ok('avatar: wissen', (await db.player(A)).avatar === null);
await H.adminSettings(C, { avatars_for_all: false });
ok('avatar: weer alleen beheerders', (await tryErr(() => H.avatar(A, { cfg: { model: 'man' } }))) === 'Avatars staan nog niet aan voor iedereen.');
// --- slapende tafel
const t3 = (await H.createTable(A, { mode: 'klassiek' })).table; await db.q("update wd_tables set active_at = to_timestamp($1/1000.0) - interval '3 hours' where id=$2", [NOW, t3]);
const sw = await H.sweep(); ok('slapende tafel dicht', (await db.table(t3)).status === 'closed' && (await db.table(t3)).reason === 'inactief');
// --- blokkeren
await H.adminPlayer(C, { player: D, status: 'geband' }); ok('geblokkeerd kan niet spelen', (await tryErr(() => H.createTable(D, { mode: 'klassiek' }))) === 'Je account is geblokkeerd.');
console.log('SAMENVATTING', R.filter(Boolean).length, '/', R.length);
await db.c.end();
