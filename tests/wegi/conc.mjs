let NOW = 1_900_000_000_000; Date.now = () => NOW;
const { pgDb } = await import('./db-pg.mjs');
const { makeHandlers } = await import('../../supabase/functions/_shared/wegi/handlers.js');
const dbs = await Promise.all([1, 2, 3, 4, 5].map(() => pgDb())), Hs = dbs.map(d => makeHandlers(d, () => NOW));
const A = '00000000-0000-0000-0000-0000000000a1';
const t = (await Hs[0].createTable(A, { mode: 'klassiek', target: 5 })).table; await Hs[0].start(A, { table: t });
let bad = 0, moves = [];
for (let r = 0; r < 40; r++) {
  NOW += 2600;
  const before = (await dbs[0].game(t)).secret;
  const out = await Promise.allSettled(Hs.map(H => H.tick(A, { table: t })));
  out.forEach(o => { if (o.status === 'rejected') { bad++; console.log(o.reason.message); } });
  const after = (await dbs[0].game(t)).secret;
  moves.push((after.moves || []).length - (before.handNo === after.handNo ? (before.moves || []).length : 0));
}
const g = await dbs[0].game(t);
const tiles = g.secret.hands.flat().length + g.secret.line.length;
console.log('fouten', bad, 'zetten per ronde', moves.join(','), 'stenen in spel (moet 28)', tiles, 'rev', g.rev);
await Promise.all(dbs.map(d => d.c.end()));
