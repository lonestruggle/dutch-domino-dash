let NOW = 1_800_000_000_000; Date.now = () => NOW;
const S = await import('../../supabase/functions/_shared/wegi/server.js');
const H = n => ({ kind: 'human', uid: 'u' + n, name: 'Mens' + n }), B = n => ({ kind: 'bot', name: 'Bot' + n, level: 'normaal' });
const cfgs = {
  'wega 4 mensen': [{ mode: 'wega', stake: 25, pass_fee: 12, claim_sec: 3, ready_all: true }, [H(0), H(1), H(2), H(3)]],
  'wega 2 mensen': [{ mode: 'wega', stake: 10, pass_fee: 5, claim_sec: 3, ready_all: true }, [H(0), null, H(2), null]],
  'wega met bots': [{ mode: 'wega', stake: 25, pass_fee: 12, claim_sec: 3, ready_all: true }, [H(0), B(1), B(2), B(3)]],
  'klassiek':      [{ mode: 'klassiek', target: 10 }, [H(0), B(1), H(2), B(3)]],
};
for (const [name, [table, seats]] of Object.entries(cfgs)) {
  let st = S.newGame(table, seats, NOW), coins = {}, hands = 0, leaks = 0, errors = 0, stalls = 0, lastHand = st.handNo, lastChange = NOW, stats = {};
  const apply = (prev, n) => { const e = S.effects(prev, n); e.book.forEach(b => coins[b.uid] = (coins[b.uid] || 0) + b.amount); e.stats.forEach(x => { stats[x.uid] = stats[x.uid] || { games: 0, wins: 0 }; stats[x.uid].games += x.games; stats[x.uid].wins += x.wins; }); };
  for (let t = 0; t < 60000 && hands < 60; t++) {
    NOW += 400;
    const p = S.publicState(st); if (p.hands || p.closed || p.dealt || p.missed || p.srv) leaks++;
    // mensen doen wat een speler zou doen
    for (let s = 0; s < 4; s++) {
      if (!st.seats[s] || st.seats[s].kind !== 'human' || Math.random() < .5) continue;
      const tries = [];
      if (st.phase === 'claim' && st.waitReady) tries.push({ type: 'ready' });
      if (st.phase === 'claim' && !st.waitReady && !st.callAt) tries.push({ type: 'picked' });
      if (st.phase === 'claim' && st.callAt && Math.random() < .9) tries.push({ type: 'claim' });
      if (st.phase === 'play' && st.turn === s) { const o = S.E(st).options(st, s); if (o.length) { const m = o[Math.floor(Math.random() * o.length)], t2 = st.hands[s][m.i]; tries.push({ type: 'play', tile: [t2.a, t2.b], side: m.side }); } else tries.push({ type: 'pass' }); }
      if (st.phase === 'handEnd' && Math.random() < .8) tries.push({ type: 'next' });
      for (const a of tries) { try { const n = S.act(st, s, a, NOW); if (n) { apply(st, n); st = n; } } catch (e) { if (!e.user) { errors++; console.log(e); } } }
    }
    const r = S.tick(st, NOW); if (r) { r.steps.forEach(([a, b]) => apply(a, b)); st = r.st; }
    if (st.handNo !== lastHand) { hands++; lastHand = st.handNo; lastChange = NOW; }
    if (NOW - lastChange > 300000) { stalls++; console.log('STIL', name, st.phase, st.waitReady, st.callAt, st.turn); break; }
    if (st.over || st.phase === 'gameEnd') { hands++; break; }
  }
  const sum = Object.values(coins).reduce((a, b) => a + b, 0);
  console.log(name.padEnd(15), 'handen', hands, 'lekken', leaks, 'fouten', errors, 'vast', stalls, 'coins', JSON.stringify(coins), 'som', sum, 'pot nu', st.pot || 0, 'officieel', st.official, 'over', !!st.over, st.phase);
}
