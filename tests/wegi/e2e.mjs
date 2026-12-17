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
ok('niet-beheerder kan niet sluiten', (await tryErr(() => H.adminClose(B, { table: t4 }))) === 'Alleen voor beheerders en moderators.');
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
ok('eigen rechten niet veranderen', (await tryErr(() => H.adminRole(C, { player: C, admin: false }))) === 'Je kunt je eigen rol niet veranderen.');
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
// --- beheerder kiest stenen bij Wega (pakken): zien en echt kiezen, alleen voor beheerders
{
  const tc = (await H.createTable(C, { mode: 'wega', stake: 10, passPct: 25, claimSec: 3, readyAll: false })).table;
  await H.sit(B, { table: tc, seat: 2 }); await H.setBot(C, { table: tc, seat: 1, on: true }); await H.setBot(C, { table: tc, seat: 3, on: true });
  await H.start(C, { table: tc });
  ok('speler mag verdeling niet zien', (await tryErr(() => H.peekDeal(B, { table: tc }))) === 'Alleen voor beheerders.');
  const pk = await H.peekDeal(C, { table: tc });
  ok('beheerder ziet de verdeling', pk.dealt.filter(h => h.length === 5).length === 4 && pk.closed.length === 6, JSON.stringify(pk.dealt.map(h => h.length)) + ' ' + pk.closed.length);
  const st0 = (await db.game(tc)).secret, cs = st0.seats.findIndex(x => x && x.uid === C), bs = st0.seats.findIndex(x => x && x.uid === B), bot = [0, 1, 2, 3].find(i => st0.seats[i] && st0.seats[i].kind === 'bot');
  const key = t => [Math.min(t[0], t[1]), Math.max(t[0], t[1])].join('|'), handOf = (st, s) => st.hands[s].map(t => key([t.a, t.b]));
  const take1 = st0.closed[0], give1 = [st0.hands[cs][0].a, st0.hands[cs][0].b];
  ok('speler mag niet kiezen', (await tryErr(() => H.act(B, { table: tc, act: { type: 'choose', take: take1, give: [st0.hands[bs][0].a, st0.hands[bs][0].b] } }))) === 'Alleen voor beheerders.');
  await H.act(C, { table: tc, act: { type: 'choose', take: take1, give: give1 } });
  const st1 = (await db.game(tc)).secret;
  ok('vrije steen gekozen', handOf(st1, cs).includes(key(take1)) && !handOf(st1, cs).includes(key(give1)) && st1.closed.some(x => key(x) === key(give1)) && st1.hands[cs].length === 5);
  ok('verdeling klopt met de hand', JSON.stringify(st1.dealt[cs].map(key).sort()) === JSON.stringify(handOf(st1, cs).sort()));
  const fromB = [st1.hands[bs][0].a, st1.hands[bs][0].b];
  ok('steen van een andere speler niet', (await tryErr(() => H.act(C, { table: tc, act: { type: 'choose', take: fromB, give: [st1.hands[cs][1].a, st1.hands[cs][1].b] } }))) === 'Die steen is van een andere speler.');
  const fromBot = [st1.hands[bot][0].a, st1.hands[bot][0].b], give2 = [st1.hands[cs][1].a, st1.hands[cs][1].b];
  await H.act(C, { table: tc, act: { type: 'choose', take: fromBot, give: give2 } });
  const st2 = (await db.game(tc)).secret;
  ok('steen van een bot gekozen', handOf(st2, cs).includes(key(fromBot)) && handOf(st2, bot).includes(key(give2)));
  const all = [0, 1, 2, 3].flatMap(s => handOf(st2, s)).concat(st2.closed.map(key));
  ok('geen steen dubbel of kwijt', all.length === 26 && new Set(all).size === 26, all.length + ' / ' + new Set(all).size);
  await H.act(C, { table: tc, act: { type: 'picked' } });
  ok('na het pakken niet meer kiezen', (await tryErr(() => H.act(C, { table: tc, act: { type: 'choose', take: st2.closed[1], give: [st2.hands[cs][2].a, st2.hands[cs][2].b] } }))) === 'Kiezen kan alleen tijdens het pakken.');
}

// --- beperkingen, schakelaars, moderators (RUN_11)
{
  const { Game } = (await import('../../supabase/functions/_shared/wegi/engine.js'));
  const has = (e, part) => typeof e === 'string' && e.includes(part);
  await H.adminRole(C, { player: D, role: 'moderator' });
  ok('moderator gemaakt', (await db.roles(D)).mod && !(await db.roles(D)).admin);
  ok('moderator mag geen rollen geven', (await tryErr(() => H.adminRole(D, { player: A, role: 'moderator' }))) === 'Alleen voor beheerders.');
  ok('moderator mag geen coins geven', (await tryErr(() => H.adminPlayer(D, { player: A, coins: 100 }))) === 'Alleen voor beheerders.');
  ok('moderator mag geen instellingen', (await tryErr(() => H.adminSettings(D, { maintenance: true }))) === 'Alleen voor beheerders.');
  ok('speler mag niet beperken', (await tryErr(() => H.modRestrict(A, { player: B, kind: 'chat', hours: 1 }))) === 'Alleen voor beheerders en moderators.');
  ok('moderator: niet voor altijd', has(await tryErr(() => H.modRestrict(D, { player: A, kind: 'chat' })), 'hoogstens 7 dagen'));
  ok('moderator: niet langer dan 7 dagen', has(await tryErr(() => H.modRestrict(D, { player: A, kind: 'chat', hours: 200 })), 'hoogstens 7 dagen'));
  ok('moderator: geen beheerder beperken', (await tryErr(() => H.modRestrict(D, { player: C, kind: 'chat', hours: 1 }))) === 'Een beheerder kun je niet beperken.');
  ok('onbekende beperking', (await tryErr(() => H.modRestrict(D, { player: A, kind: 'vliegen', hours: 1 }))) === 'Onbekende beperking.');
  // emotes en chat
  const te = (await H.createTable(A, { mode: 'klassiek' })).table; await H.sit(B, { table: te, seat: 1 });
  await H.modRestrict(D, { player: A, kind: 'chat', hours: 2, reason: 'schelden' });
  const e1 = await tryErr(() => H.emote(A, { table: te, text: 'Hala!' }));
  ok('chat beperkt: met reden en tijd', has(e1, 'Je mag even niet chatten tot') && has(e1, 'Reden: schelden'), e1);
  ok('emoji mag nog wel', (await tryErr(() => H.emote(A, { table: te, text: '😂' }))) === null);
  ok('niet te snel', (await tryErr(() => H.emote(A, { table: te, text: '🔥' }))) === 'Even rustig aan.');
  ok('alleen uit de lijst', (await tryErr(() => H.emote(B, { table: te, text: 'koop hier goedkoop' }))) === 'Dat kun je hier niet zeggen.');
  ok('alleen wie aan tafel zit', (await tryErr(() => H.emote(C, { table: te, text: '😂' }))) === 'Je zit niet aan deze tafel.');
  ok('praatje van Bob gaat door', (await tryErr(() => H.emote(B, { table: te, text: 'Kapot!' }))) === null);
  const ch = await db.q('select seat, text from wd_chat where table_id=$1 order by id', [te]);
  ok('server schreef de emotes weg met de goede plek', ch.length === 2 && ch[0].seat === 0 && ch[1].seat === 1 && ch[1].text === 'Kapot!', JSON.stringify(ch));
  NOW += 3 * 3600e3;
  ok('beperking verloopt vanzelf', (await tryErr(() => H.emote(A, { table: te, text: 'Hala!' }))) === null);
  await H.adminSettings(C, { emotes_enabled: false }); NOW += 2000;
  ok('emotes uit voor iedereen', (await tryErr(() => H.emote(B, { table: te, text: '👏' }))) === 'Emotes staan even uit.');
  ok('praatjes staan los daarvan', (await tryErr(() => H.emote(B, { table: te, text: 'Hala!' }))) === null);
  await H.adminSettings(C, { emotes_enabled: true, chat_enabled: false }); NOW += 2000;
  ok('chat uit voor iedereen', (await tryErr(() => H.emote(B, { table: te, text: 'Hala!' }))) === 'De chat staat even uit.');
  await H.adminSettings(C, { chat_enabled: true });
  // tafels maken; wat een beheerder zet, heft een moderator niet op
  const rid = (await H.modRestrict(C, { player: A, kind: 'create', reason: 'te veel lege tafels' })).id;
  ok('beheerder mag voor altijd', !!rid && (await db.restriction(rid)).until === null);
  ok('tafels maken beperkt', has(await tryErr(() => H.createTable(A, { mode: 'klassiek' })), 'Je mag even geen tafels maken.'));
  ok('moderator heft beheerder-beperking niet op', has(await tryErr(() => H.modLift(D, { id: rid })), 'alleen een beheerder'));
  await H.modLift(C, { id: rid });
  ok('na opheffen weer tafels maken', (await tryErr(() => H.createTable(A, { mode: 'klassiek' }))) === null);
  // tijdelijk bannen
  const wt = (await H.createTable(A, { mode: 'wega', stake: 10 })).table;
  await H.modRestrict(D, { player: B, kind: 'ban', hours: 1, reason: 'test' });
  ok('ban: niet gaan zitten', has(await tryErr(() => H.sit(B, { table: wt, seat: 1 })), 'Je account is geblokkeerd tot'));
  ok('ban: niet meekijken', has(await tryErr(() => H.watch(B, { table: wt })), 'geblokkeerd'));
  NOW += 2 * 3600e3;
  ok('ban verlopen: weer zitten', (await tryErr(() => H.sit(B, { table: wt, seat: 1 }))) === null);
  // om coins spelen
  const cid = (await H.modRestrict(D, { player: B, kind: 'coins', hours: 24 })).id;
  ok('coins beperkt: geen Wega-tafel maken', has(await tryErr(() => H.createTable(B, { mode: 'wega', stake: 10 })), 'niet om coins spelen'));
  ok('coins beperkt: Wega niet starten met hem', (await tryErr(() => H.start(A, { table: wt }))) === 'Bob mag even niet om coins spelen.');
  ok('klassiek mag wel', (await tryErr(() => H.createTable(B, { mode: 'klassiek' }))) === null);
  await H.modLift(D, { id: cid });
  // avatar
  await H.adminSettings(C, { avatars_for_all: true });
  await H.modRestrict(D, { player: A, kind: 'avatar', hours: 1 });
  ok('avatar beperkt', has(await tryErr(() => H.avatar(A, { cfg: { body: 'man' } })), 'avatar even niet aanpassen'));
  ok('avatar voor anderen gewoon', (await tryErr(() => H.avatar(B, { cfg: { body: 'man' } }))) === null);
  NOW += 2 * 3600e3;
  // meekijken
  const tw = (await H.createTable(C, { mode: 'klassiek' })).table;
  await H.adminSettings(C, { watch_enabled: false });
  ok('meekijken uit voor iedereen', (await tryErr(() => H.watch(A, { table: tw }))) === 'Meekijken staat even uit.');
  ok('moderator kijkt toch mee', (await tryErr(() => H.watch(D, { table: tw }))) === null);
  await H.adminSettings(C, { watch_enabled: true });
  await H.modRestrict(D, { player: A, kind: 'watch', hours: 1 });
  ok('meekijken beperkt', has(await tryErr(() => H.watch(A, { table: tw })), 'Je mag even niet meekijken'));
  ok('ander kijkt wel mee', (await tryErr(() => H.watch(B, { table: tw }))) === null);
  await db.q('reset role');
  await db.q("select set_config('request.jwt.sub', $1::text, false)", [A]);
  ok('database: beperkte speler mag niet meekijken', !(await db.q('select wd_may_watch($1,$2) m', [tw, A]))[0].m);
  ok('database: ander mag wel', (await db.q('select wd_may_watch($1,$2) m', [tw, '00000000-0000-0000-0000-0000000000e1']))[0].m);
  ok('database: moderator altijd', (await db.q('select wd_may_watch($1,$2) m', [tw, D]))[0].m);
  await db.q('set role service_role');
  NOW += 2 * 3600e3;
  // onderhoud
  await db.q("update wd_players set status='actief' where user_id in ($1,$2,$3)", [A, B, D]);
  await H.adminSettings(C, { maintenance: true });
  ok('onderhoud: speler geen tafel', (await tryErr(() => H.createTable(A, { mode: 'klassiek' }))) === 'Even onderhoud, we zijn zo terug.');
  ok('onderhoud: niet gaan zitten', (await tryErr(() => H.sit(A, { table: tw, seat: 2 }))) === 'Even onderhoud, we zijn zo terug.');
  ok('onderhoud: beheerder wel', (await tryErr(() => H.createTable(C, { mode: 'klassiek' }))) === null);
  { const e = await tryErr(() => H.createTable(D, { mode: 'klassiek' })); ok('onderhoud: moderator niet', e === 'Even onderhoud, we zijn zo terug.', e); }
  await H.adminSettings(C, { maintenance: false });
  // Slam/Mega/Glijden
  const tf = (await H.createTable(A, { mode: 'klassiek' })).table; await H.start(A, { table: tf });
  await H.adminSettings(C, { slam_enabled: false, mega_enabled: false, glide_enabled: false });
  let mine = 0;
  for (let i = 0; i < 40 && mine < 2; i++) {
    NOW += 30000; await H.tick(A, { table: tf });
    const g = (await db.game(tf)).secret, me = g.seats.findIndex(x => x && x.uid === A);
    if (g.phase === 'play' && g.turn === me) { const o = Game.options(g, me)[0]; if (o) { const t = g.hands[me][o.i]; await H.act(A, { table: tf, act: { type: 'play', tile: [t.a, t.b], side: o.side, fx: 'mega' } }); mine++; } }
  }
  const mv = (await db.game(tf)).secret.moves || [];
  ok('effecten uit: niemand slaat (ook bots niet)', mine > 0 && mv.length > 2 && !mv.some(m => m.fx), mine + ' / ' + mv.length);
  await H.adminSettings(C, { slam_enabled: true, mega_enabled: true, glide_enabled: true });
  await H.modRestrict(D, { player: A, kinds: ['slam', 'mega'], hours: 1 });
  ok('meerdere beperkingen tegelijk', (await db.restrictions(A, new Date(NOW).toISOString())).filter(r => r.kind === 'slam' || r.kind === 'mega').length === 2);
  ok('geen keuze geweigerd', (await tryErr(() => H.modRestrict(D, { player: A, kinds: [], hours: 1 }))) === 'Kies minstens één beperking.');
  const before = ((await db.game(tf)).secret.moves || []).length; let did = false;
  for (let i = 0; i < 40 && !did; i++) {
    NOW += 30000; await H.tick(A, { table: tf });
    const g = (await db.game(tf)).secret, me = g.seats.findIndex(x => x && x.uid === A);
    if (g.phase === 'play' && g.turn === me) { const o = Game.options(g, me)[0]; if (o) { const t = g.hands[me][o.i]; await H.act(A, { table: tf, act: { type: 'play', tile: [t.a, t.b], side: o.side, fx: 'slam' } }); did = true; } }
  }
  const mv2 = ((await db.game(tf)).secret.moves || []).slice(before), meS = (await db.game(tf)).secret.seats.findIndex(x => x && x.uid === A);
  ok('effecten beperkt: eigen slam wordt gewoon leggen', did && !mv2.some(m => m.s === meS && m.fx), JSON.stringify(mv2.filter(m => m.s === meS)));
  // van tafel halen: klassiek = bot neemt over
  const tk = (await H.createTable(B, { mode: 'klassiek' })).table; await H.sit(A, { table: tk, seat: 2 }); await H.start(B, { table: tk });
  await H.modKick(D, { table: tk, player: A });
  const gk = (await db.game(tk)).secret;
  ok('klassiek: bot neemt de plek over', gk.seats[2].kind === 'bot' && /\(voor /.test(gk.seats[2].name) && /van tafel gehaald/.test(gk.log[0]), JSON.stringify(gk.seats[2]));
  ok('moderator haalt geen beheerder weg', (await tryErr(() => H.modKick(D, { table: tw, player: C }))) === 'Een beheerder kun je niet van tafel halen.');
  // Wega: inleg blijft in de pot, pot naar de anderen, geen boete; coins blijven kloppen
  await db.q("update wd_players set status='actief' where user_id in ($1,$2,$3)", [A, B, D]);
  await db.q('update wd_players set coins = coins + 2000 where user_id in ($1,$2,$3)', [A, B, D]);
  await db.q("insert into wd_coin_ledger(user_id, amount, reason) select user_id, 2000, 'test' from wd_players where user_id in ($1,$2,$3)", [A, B, D]).catch(() => {});
  const tg = (await H.createTable(A, { mode: 'wega', stake: 10 })).table; await H.sit(B, { table: tg, seat: 1 }); await H.sit(D, { table: tg, seat: 2 }); await H.start(A, { table: tg });
  const c0 = { A: (await db.player(A)).coins, B: (await db.player(B)).coins, D: (await db.player(D)).coins }, g0 = (await db.game(tg)).secret;
  await H.modKick(C, { table: tg, player: B });
  const g1 = (await db.game(tg)).secret, c1 = { A: (await db.player(A)).coins, B: (await db.player(B)).coins, D: (await db.player(D)).coins };
  ok('wega: plek leeg, hand gestopt', g1.seats[1] === null && g1.phase === 'handEnd' && g1.result.kind === 'weg', g1.phase);
  ok('wega: weggehaalde speler krijgt zijn inleg niet terug, geen boete', c1.B === c0.B, JSON.stringify([c0, c1, g0.pot]));
  ok('wega: de anderen delen de pot', c1.A + c1.D - c0.A - c0.D === g0.pot && g1.pot === 0, JSON.stringify([c0, c1, g0.pot]));
  ok('wega: spel loopt door met 2', !g1.over);
  // moderator sluit een tafel
  ok('moderator sluit een tafel', (await tryErr(() => H.adminClose(D, { table: tw }))) === null && (await db.table(tw)).status === 'closed');
  // spelers lezen alleen hun eigen beperkingen
  await db.q('reset role'); await db.q('set role authenticated');
  await db.q("select set_config('request.jwt.sub', $1::text, false)", [A]);
  const own = await db.q('select distinct user_id from wd_restrictions');
  ok('speler ziet alleen eigen beperkingen', own.length === 1 && own[0].user_id === A, JSON.stringify(own));
  ok('speler kan zelf geen beperking opheffen', !!(await db.q('update wd_restrictions set lifted_at=now()').catch(e => e.message)).length);
  ok('speler kan zelf geen emote schrijven', typeof (await db.q("insert into wd_chat(table_id,seat,text) values($1,0,'x')", [te]).catch(e => e.message)) === 'string');
  await db.q("select set_config('request.jwt.sub', $1::text, false)", [D]);
  ok('moderator ziet alle beperkingen', (await db.q('select distinct user_id from wd_restrictions')).length >= 2);
  ok('moderator ziet geen stenen', (await db.q('select * from wd_hands').catch(() => [])).every(r => r.user_id === D));
  await db.q('reset role'); await db.q('set role service_role');
}

// --- tafeluiterlijk (RUN_12): de maker kiest, alleen toegestane waarden
{
  const lt = (await H.createTable(C, { mode: 'klassiek', look: { model: 'lounge', table: 'groen', tile: 'zwart', back: 'eigen', mood: 'p:mijnfoto', hack: 'x' } })).table;
  const row = await db.table(lt);
  ok('uiterlijk bewaard, rare waarden weg', row.look.model === 'lounge' && row.look.table === 'groen' && row.look.tile === 'zwart' && Object.keys(row.look).length === 3, JSON.stringify(row.look));
  const lt2 = (await H.createTable(C, { mode: 'klassiek' })).table;
  ok('zonder keuze: leeg uiterlijk', JSON.stringify((await db.table(lt2)).look) === '{}');
}
console.log('SAMENVATTING', R.filter(Boolean).length, '/', R.length);
await db.c.end();
