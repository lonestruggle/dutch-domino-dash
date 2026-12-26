// Wegi Domino spelregels + bots. ALLEEN op de server (Edge Functions): deze code komt nooit in de browser.
// Bron: dezelfde regels als de testsite (game.js en ai.js), letterlijk overgenomen.
// Toeval komt van crypto, niet van Math.random, zodat niemand het schudden kan voorspellen.
const rnd = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
const MathR = Object.create(Math); MathR.random = rnd;
const engine = ((Math) => {
/* ===== Wegi Domino bots: vier niveaus =====
   Makkelijk · Normaal · Moeilijk · Expert
   De bots kijken nooit in andermans stenen. Ze weten alleen wat een echte speler ook weet:
   hun eigen stenen, wat er op tafel ligt, hoeveel stenen iedereen nog heeft, en op welke getallen iemand paste.
   Puntentelling (zoals in het spel): uitgaan = 1 punt, changa = 2 punten,
   vast (vier keer pas) = de speler met de minste ogen wint; delen meerdere spelers de minste ogen, dan wint niemand. */
const BotAI = (() => {
  const TEAM = s => s % 2;
  const ALL = []; for (let a = 0; a <= 6; a++) for (let b = a; b <= 6; b++) ALL.push({ a, b });
  const key = t => Math.min(t.a, t.b) * 7 + Math.max(t.a, t.b);
  const has = (t, v) => t.a === v || t.b === v;
  const other = (t, v) => (t.a === v ? t.b : t.a);
  const pipsOf = h => h.reduce((s, t) => s + t.a + t.b, 0);

  // Alle logische zetten: [{t, side}] met de nieuwe waarde van dat eind
  function options(hand, ends) {
    if (!ends) {
      const d6 = hand.find(t => t.a === 6 && t.b === 6);
      return (d6 ? [d6] : hand).map(t => ({ t, side: 'R' }));
    }
    const out = [];
    for (const t of hand) {
      if (has(t, ends.L)) out.push({ t, side: 'L' });
      if (has(t, ends.R) && !(ends.L === ends.R && has(t, ends.L))) out.push({ t, side: 'R' });   // gelijke eindes: één keer
    }
    return out;
  }
  function after(ends, o) {
    if (!ends) return { L: o.t.a, R: o.t.b };
    const e = { L: ends.L, R: ends.R }; e[o.side] = other(o.t, ends[o.side]); return e;
  }

  /* ---- Moeilijk: een doordachte afweging per zet ---- */
  // parts (optioneel) verzamelt per reden hoeveel die meetelt, zodat de bot kan uitleggen waarom.
  function hardScore(v, o, W = HARD_W, parts) {
    const { seat, hand, ends, played, counts, voids } = v;
    const add = (k, val, txt) => { s += val; if (parts && val) { const p = parts[k] || (parts[k] = { val: 0, txt }); p.val += val; if (txt) p.txt = txt; } };
    const rest = hand.filter(t => t !== o.t), ne = after(ends, o), nv = [ne.L, ne.R];
    const isChanga = ends && rest.length === 0 && ((o.t.a === ends.L && o.t.b === ends.R) || (o.t.a === ends.R && o.t.b === ends.L));
    let s = 0;
    if (!rest.length) { add('uit', 100 + (isChanga ? 50 : 0), isChanga ? 'Changa! Mijn laatste steen past aan beide kanten.' : 'Hiermee ga ik uit!'); return s; }
    const pp = o.t.a + o.t.b;
    add('zwaar', pp * W.heavy, `Zware steen kwijt (${pp} ogen): scheelt als het vastloopt.`);
    if (o.t.a === o.t.b) add('dubbel', W.dbl, `De dubbele ${o.t.a} kwijt: die past maar op één getal.`);
    for (const x of new Set(nv)) { const c = Math.min(2, rest.filter(t => has(t, x)).length); add('volgen', c * W.follow * (nv[0] === nv[1] ? 2 : 1), `Op de ${x} kan ik daarna zelf nog verder.`); }
    add('variatie', new Set(rest.flatMap(t => [t.a, t.b])).size * W.variety, 'Zo houd ik veel verschillende getallen over.');
    const seen = new Set([...played, ...hand].map(key));
    const unseen = x => ALL.filter(t => has(t, x) && !seen.has(key(t))).length;
    const nxt = (seat + 1) % 4, prt = (seat + 2) % 4, prv = (seat + 3) % 4;
    for (const opp of [nxt, prv]) {
      const xs = nv.filter(x => voids[opp].has(x)), lacks = xs.length;
      if (lacks) add('vastzetten' + opp, lacks * W.blockOpp * (opp === nxt ? 1.3 : 1), `${NAME_OF(opp)} paste eerder op de ${xs[0]}: die leg ik open.`);
      if (lacks === 2 && opp === nxt) add('pas' + opp, W.forcePass, `${NAME_OF(opp)} kan hierna niets: die moet passen.`);
    }
    const plx = nv.filter(x => voids[prt].has(x)), pl = plx.length;
    if (pl) add('partner', -pl * W.helpPartner - (pl === 2 ? W.helpPartner : 0) - (counts[prt] <= 2 ? pl * W.helpPartner : 0), `Liever niet de ${plx[0]} open: mijn partner heeft die niet.`);
    for (const x of nv) if (unseen(x) === 0 && rest.some(t => has(t, x))) add('controle', W.control, `Behalve ik heeft niemand nog een ${x}.`);
    for (let x = 0; x <= 6; x++) {
      const dk = x * 7 + x, onEnd = nv.filter(y => y === x).length, wasOn = ends ? [ends.L, ends.R].filter(y => y === x).length : 0;
      if (rest.some(t => key(t) === dk)) { add('eigendubbel', onEnd * W.ownDbl, `De ${x} open houden: daar kan mijn dubbele nog op.`); continue; }
      if (seen.has(dk) || key(o.t) === dk) continue;
      const oppCan = [nxt, prv].filter(q => !voids[q].has(x)).length, prtCan = voids[prt].has(x) ? 0 : 1;
      if (!oppCan) continue;
      const oppShare = oppCan / (oppCan + prtCan);
      const looseLeft = ALL.filter(t => has(t, x) && t.a !== t.b && !seen.has(key(t)) && key(t) !== key(o.t)).length;
      const txt = `De dubbele ${x} zit waarschijnlijk bij de tegenpartij: de ${x} houd ik dicht.`;
      add('dubbelblok', -onEnd * W.dblKill * oppShare * (looseLeft <= 1 ? 1.5 : 1), txt);
      if (wasOn > onEnd) add('dubbelblok', W.dblKill * oppShare * .6, txt);
      if (has(o.t, x) && o.t.a !== o.t.b && looseLeft <= 1 && !onEnd) add('dubbelblok', W.dblKill * oppShare, `Laatste losse ${x} weg: wie de dubbele ${x} heeft, blijft ermee zitten.`);
    }
    if (rest.length === 1) {
      const r = rest[0];
      if (((r.a === ne.L && r.b === ne.R) || (r.a === ne.R && r.b === ne.L))) add('changa', W.changa, `Mijn laatste steen past dan aan beide kanten: kans op changa!`);
      else if (has(r, ne.L) || has(r, ne.R)) add('changa', W.changa * .4, 'Mijn laatste steen past daarna nog.');
      else add('changa', -W.changa * .5, 'Mijn laatste steen past daarna niet.');
    }
    const anyone = nv.some(x => unseen(x) > 0 || rest.some(t => has(t, x)));
    if (!anyone) {
      const pool = ALL.filter(t => !seen.has(key(t))), avg = pool.length ? pipsOf(pool) / pool.length : 6;
      const est = [0, 1, 2, 3].map(i => i === seat ? pipsOf(rest) : counts[i] * avg);
      const best = Math.min(...est.filter((_, i) => i !== seat)), mine = est[seat];
      const bestOpp = Math.min(est[nxt], est[prv]), bestUs = Math.min(mine, est[prt]);
      const v2 = bestUs + 2 < bestOpp ? W.closeWin * (mine + 2 < best ? 1 : .5) : bestOpp + 2 < bestUs ? -W.closeWin : 0;
      add('dicht', v2, v2 > 0 ? `Ik gooi het spel dicht: wij hebben waarschijnlijk de minste ogen (ik nog ${pipsOf(rest)}).` : 'Dichtgooien? Dan heeft de tegenpartij waarschijnlijk minder ogen.');
    }
    return s;
  }
  let NAME_OF = s => ['Jij', 'Rechts', 'Partner', 'Links'][s];
  const HARD_W = { heavy: .22, dbl: 1.4, follow: 1, variety: .6, blockOpp: 1.1, forcePass: 1.4, helpPartner: 1.0, control: .5, changa: 3, closeWin: 6, dblKill: .9, ownDbl: .5 };

  /* ---- Expert: vooruitrekenen met mogelijke verdelingen van de onbekende stenen ---- */
  function sampleHands(v, rnd) {
    const seen = new Set([...v.played, ...v.hand].map(key));
    const unseen = ALL.filter(t => !seen.has(key(t)));
    const seats = [0, 1, 2, 3].filter(s => s !== v.seat);
    for (let attempt = 0; attempt < 60; attempt++) {
      const useVoids = attempt < 50, cap = {}; seats.forEach(s => cap[s] = v.counts[s]);
      const ok = (t, s) => cap[s] > 0 && (!useVoids || !(v.voids[s].has(t.a) || v.voids[s].has(t.b)));
      const pool = unseen.slice().sort(() => rnd() - .5).sort((x, y) => seats.filter(s => ok(x, s)).length - seats.filter(s => ok(y, s)).length);
      const hands = {}; seats.forEach(s => hands[s] = []);
      let fail = false;
      for (const t of pool) {
        const el = seats.filter(s => ok(t, s)); if (!el.length) { if (seats.every(s => cap[s] === 0)) break; fail = true; break; }
        const s = el[Math.floor(rnd() * el.length)]; hands[s].push(t); cap[s]--;
      }
      if (!fail && seats.every(s => cap[s] === 0)) return hands;
    }
    return null;
  }
  // Een hand uitspelen (zonder tafel-meetkunde): iedereen speelt 'Moeilijk'. Geeft punten voor het koppel van 'me'.
  function playout(state, me, rnd) {
    let { hands, ends, played, voids, turn, passes } = state;
    for (let guard = 0; guard < 80; guard++) {
      const h = hands[turn], opts = options(h, ends);
      if (!opts.length) {
        if (ends) { voids[turn].add(ends.L); voids[turn].add(ends.R); }
        if (++passes >= 4) {   // vast
          const pp = hands.map(pipsOf), m = Math.min(...pp), who = [0, 1, 2, 3].filter(i => pp[i] === m);
          if (who.length > 1) return 0;   // gelijk: niemand wint
          return TEAM(who[0]) === TEAM(me) ? 1 : -1;
        }
        turn = (turn + 1) % 4; continue;
      }
      const view = { seat: turn, hand: h, ends, played, counts: hands.map(x => x.length), voids };
      let best = opts[0], bs = -1e9;
      for (const o of opts) { const sc = hardScore(view, o) + rnd() * .6; if (sc > bs) { bs = sc; best = o; } }
      const changa = ends && h.length === 1 && ((best.t.a === ends.L && best.t.b === ends.R) || (best.t.a === ends.R && best.t.b === ends.L));
      ends = after(ends, best); played = played.concat([best.t]); hands[turn] = h.filter(t => t !== best.t); passes = 0;
      if (!hands[turn].length) { const p = changa ? 2 : 1; return TEAM(turn) === TEAM(me) ? p : -p; }
      turn = (turn + 1) % 4;
    }
    return 0;
  }
  let lastExpert = null;
  function expertChoose(v, opts, rnd, budgetMs = 220) {
    lastExpert = null;
    if (opts.length === 1) return opts[0];
    const tot = opts.map(() => 0), n = opts.map(() => 0), wins = opts.map(() => 0);
    const t0 = Date.now(); let sims = 0;
    while (Date.now() - t0 < budgetMs && sims < 1500) {
      const hid = sampleHands(v, rnd); if (!hid) break;
      opts.forEach((o, i) => {
        const hands = [0, 1, 2, 3].map(s => s === v.seat ? v.hand.filter(t => t !== o.t) : hid[s].slice());
        const voids = v.voids.map(x => new Set(x));
        const ends = after(v.ends, o);
        const wasChanga = v.ends && v.hand.length === 1 && ((o.t.a === v.ends.L && o.t.b === v.ends.R) || (o.t.a === v.ends.R && o.t.b === v.ends.L));
        let r;
        if (!hands[v.seat].length) r = wasChanga ? 2 : 1;
        else r = playout({ hands, ends, played: v.played.concat([o.t]), voids, turn: (v.seat + 1) % 4, passes: 0 }, v.seat, rnd);
        tot[i] += r; n[i]++; if (r > 0) wins[i]++;
      });
      sims++;
    }
    if (!sims) return hardChoose(v, opts, rnd);
    let bi = 0, bv = -1e9;
    // eigen dubbele 'dood' spelen (de laatste losse steen van dat getal weg, terwijl ik de dubbele nog heb) kost bijna altijd: kleine straf tegen ruis
    const selfKill = o => { const rest = v.hand.filter(t => t !== o.t), ne = after(v.ends, o);
      return rest.some(t => t.a === t.b && has(o.t, t.a) && o.t.a !== o.t.b && ne.L !== t.a && ne.R !== t.a &&
        [...v.played, o.t].filter(p => has(p, t.a)).length >= 6); };
    opts.forEach((o, i) => { const val = tot[i] / n[i] + hardScore(v, o) * .004 - (selfKill(o) ? .25 : 0); if (val > bv) { bv = val; bi = i; } });
    lastExpert = { opts, wins, n, sims, bi };
    return opts[bi];
  }
  function hardChoose(v, opts, rnd) { let best = opts[0], bs = -1e9; for (const o of opts) { const sc = hardScore(v, o) + rnd() * .15; if (sc > bs) { bs = sc; best = o; } } return best; }
  function normalChoose(v, opts, rnd) {
    // café-speler: zwaarste steen (dubbel telt extra), bij gelijk de steen die meer getallen in de hand laat
    const val = o => o.t.a + o.t.b + (o.t.a === o.t.b ? 3 : 0) + new Set(v.hand.filter(t => t !== o.t).flatMap(t => [t.a, t.b])).size * .1 + rnd() * .05;
    return opts.reduce((b, o) => (val(o) > val(b) ? o : b));
  }
  function easyChoose(v, opts, rnd) {
    // beginner: legt vaak gewoon de lichtste steen en houdt zo zijn zware stenen en dubbelen te lang vast
    if (rnd() < .5) return opts.reduce((b, o) => (o.t.a + o.t.b < b.t.a + b.t.b ? o : b));
    return opts[Math.floor(rnd() * opts.length)];
  }
  const LEVELS = { makkelijk: easyChoose, normaal: normalChoose, moeilijk: hardChoose, expert: expertChoose };
  function choose(level, view, rnd = Math.random) {
    const opts = options(view.hand, view.ends);
    if (!opts.length) return null;
    return (LEVELS[level] || normalChoose)(view, opts, rnd);
  }
  // Waarom deze zet? Vergelijk de redenen met die van de andere mogelijke zetten.
  const T_ = t => `${t.a}|${t.b}`;
  function explain(level, v, o) {
    const opts = options(v.hand, v.ends), lines = [];
    if (!v.ends) return [`Ik open met ${T_(o.t)}.`];
    if (opts.length === 1) lines.push(`Ik kan alleen ${T_(o.t)} leggen.`);
    if (level === 'makkelijk') return lines.length ? lines : ['Eh… deze maar.'];
    if (level === 'normaal' && opts.length > 1) return [`${T_(o.t)} is mijn zwaarste steen die past: die moet eerst weg.`];
    const mine = {}; hardScore(v, o, HARD_W, mine);
    if (mine.uit) return [mine.uit.txt];
    if (opts.length > 1) {
      const others = opts.filter(x => x !== o).map(x => { const p = {}; hardScore(v, x, HARD_W, p); return p; });
      const keys = new Set([...Object.keys(mine), ...others.flatMap(p => Object.keys(p))]);
      const diffs = [...keys].map(k => {
        const m = mine[k] ? mine[k].val : 0, avg = others.reduce((s, p) => s + (p[k] ? p[k].val : 0), 0) / others.length;
        const txt = (mine[k] && mine[k].val > 0 ? mine[k].txt : null) || (m - avg > 0 ? others.map(p => p[k]).find(Boolean)?.txt : null);
        return { k, d: m - avg, txt };
      }).filter(x => x.d > .25 && x.txt).sort((a, b) => b.d - a.d);
      diffs.slice(0, 2).forEach(x => lines.push(x.txt));
    }
    if (level === 'expert' && lastExpert && lastExpert.opts.includes(o) && lastExpert.opts.length > 1) {
      const pct = i => Math.round(100 * lastExpert.wins[i] / Math.max(1, lastExpert.n[i]));
      const bi = lastExpert.opts.indexOf(o), alt = lastExpert.opts.map((x, i) => i).filter(i => i !== bi).sort((a, b) => pct(b) - pct(a))[0];
      lines.push(`Doorgerekend (${lastExpert.sims}×): met deze zet winnen wij ${pct(bi)}%, anders hooguit ${pct(alt)}%.`);
    }
    if (!lines.length) lines.push(`${T_(o.t)} past hier het best.`);
    return lines.slice(0, 3);
  }
  return { explain, setNames: f => NAME_OF = f, setW: (k, v) => HARD_W[k] = v, choose, options, after, LEVELS: Object.keys(LEVELS), hardScore, HARD_W, ALL, key };
})();
if (typeof module !== 'undefined') module.exports = BotAI;

/* Wegi Domino – spelregels (klassiek, met z'n vieren, twee teams)
   - 28 stenen, 7 per speler. Wie 6|6 heeft, begint elke hand met 6|6.
   - Uitgaan = 1 punt voor je team. Changa = 2 punten: je laatste steen past aan beide kanten
     (ook een dubbel, of als beide eindes gelijk zijn).
   - Vast (iedereen past achter elkaar): de speler met de minste ogen wint de hand (1 punt).
     Hebben er meer spelers evenveel minste ogen, dan wint niemand.
   - Het eerste team dat het doel haalt (standaard 10) wint de partij. */
const Game = (() => {
  const TEAM = s => s % 2;
  const has = (t, v) => t.a === v || t.b === v;
  const other = (t, v) => (t.a === v ? t.b : t.a);
  const pips = h => h.reduce((s, t) => s + t.a + t.b, 0);
  const clone = o => JSON.parse(JSON.stringify(o));
  function deck() { const d = []; for (let a = 0; a <= 6; a++) for (let b = a; b <= 6; b++) d.push({ a, b }); return d; }
  function shuffle(d) { for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; } return d; }

  function newGame(seats, target = 10) {
    const st = { v: 1, seats, target, score: [0, 0], handNo: 0, changas: [0, 0, 0, 0], log: [], phase: 'play' };
    return dealHand(st);
  }
  function dealHand(st) {
    const d = shuffle(deck());
    if (st.dealt) st.prev = { handNo: st.handNo, dealt: st.dealt, moves: st.moves || [] };   // vorige hand bewaren: de 3D-tafel speelt hem misschien nog af
    st.hands = [0, 1, 2, 3].map(s => d.slice(s * 7, s * 7 + 7));
    st.dealt = st.hands.map(h => h.map(t => [t.a, t.b])); st.moves = [];
    st.line = []; st.ends = null; st.passes = 0; st.played = []; st.voids = [[], [], [], []];
    st.turn = st.hands.findIndex(h => h.some(t => t.a === 6 && t.b === 6));
    st.handNo += 1; st.phase = 'play'; st.result = null; st.last = null;
    st.log = [`Hand ${st.handNo}: ${seatName(st, st.turn)} heeft 6|6 en begint.`].concat(st.log).slice(0, 6);
    return st;
  }
  function seatName(st, s) { const x = st.seats[s]; return (x && x.name) || ['Zuid', 'West', 'Noord', 'Oost'][s]; }

  // Mogelijke zetten voor een stoel: [{i, side}] (i = plek in de hand)
  function options(st, seat) {
    const h = st.hands[seat];
    if (!st.ends) { const i = h.findIndex(t => t.a === 6 && t.b === 6); return i >= 0 ? [{ i, side: 'R' }] : []; }
    const out = [];
    h.forEach((t, i) => {
      if (has(t, st.ends.L)) out.push({ i, side: 'L' });
      if (has(t, st.ends.R)) out.push({ i, side: 'R' });   // bij gelijke eindes mag je allebei de kanten kiezen (zoals op de 3D-tafel)
    });
    return out;
  }

  function play(st0, seat, i, side, fx) {
    if (st0.phase !== 'play' || st0.turn !== seat) return null;
    if (!options(st0, seat).some(o => o.i === i && o.side === side)) return null;
    const st = clone(st0), t = st.hands[seat][i], before = st.ends;
    st.hands[seat].splice(i, 1);
    if (!before) { st.line = [{ a: t.a, b: t.b }]; st.ends = { L: t.a, R: t.b }; }
    else if (side === 'R') { const nv = other(t, before.R); st.line.push({ a: before.R, b: nv }); st.ends.R = nv; }
    else { const nv = other(t, before.L); st.line.unshift({ a: nv, b: before.L }); st.ends.L = nv; }
    st.played.push({ a: t.a, b: t.b }); st.passes = 0; st.moves.push(Object.assign({ s: seat, t: 'p', a: t.a, b: t.b, side }, fx && fx !== 'normal' ? { fx } : {}));
    st.last = { seat, type: 'play', tile: { a: t.a, b: t.b }, side, at: Date.now() };
    if (!st.hands[seat].length) {
      const changa = !!before && ((t.a === before.L && t.b === before.R) || (t.a === before.R && t.b === before.L));
      const pts = changa ? 2 : 1;
      st.score[TEAM(seat)] += pts; if (changa) st.changas[seat] += 1;
      st.result = { kind: changa ? 'changa' : 'uit', seat, team: TEAM(seat), points: pts,
        text: changa ? `CHANGA! ${seatName(st, seat)} gaat uit met ${t.a}|${t.b}: 2 punten.` : `${seatName(st, seat)} gaat uit: 1 punt.` };
      return endHand(st);
    }
    st.turn = (seat + 1) % 4;
    return st;
  }

  function pass(st0, seat) {
    if (st0.phase !== 'play' || st0.turn !== seat || options(st0, seat).length) return null;
    const st = clone(st0);
    if (st.ends) [st.ends.L, st.ends.R].forEach(v => { if (!st.voids[seat].includes(v)) st.voids[seat].push(v); });
    st.passes += 1; st.last = { seat, type: 'pass', at: Date.now() }; st.moves.push({ s: seat, t: 'x' });
    if (st.passes >= 4) {
      const pp = st.hands.map(pips), m = Math.min(...pp), who = [0, 1, 2, 3].filter(s => pp[s] === m);
      if (who.length > 1) st.result = { kind: 'gelijk', points: 0, team: null, pips: pp, text: `Vast! ${who.map(s => seatName(st, s)).join(' en ')} hebben allebei ${m} ogen: niemand wint.` };
      else { st.score[TEAM(who[0])] += 1; st.result = { kind: 'vast', seat: who[0], team: TEAM(who[0]), points: 1, pips: pp, text: `Vast! ${seatName(st, who[0])} heeft de minste ogen (${m}): 1 punt.` }; }
      return endHand(st);
    }
    st.turn = (seat + 1) % 4;
    return st;
  }

  function endHand(st) {
    st.log = [st.result.text].concat(st.log).slice(0, 6);
    const win = [0, 1].find(tm => st.score[tm] >= st.target);
    if (win !== undefined) { st.phase = 'gameEnd'; st.winner = win; st.log = [`${teamName(st, win)} wint de partij ${st.score[win]}–${st.score[1 - win]}!`].concat(st.log); }
    else st.phase = 'handEnd';
    return st;
  }
  function teamName(st, tm) { return [tm, tm + 2].map(s => seatName(st, s)).join(' & '); }
  function nextHand(st0) { if (st0.phase !== 'handEnd') return null; return dealHand(clone(st0)); }

  // Bot-zet via BotAI (de bot ziet alleen wat een echte speler ook ziet)
  function botMove(st, seat, level) {
    const hand = st.hands[seat].map(t => ({ a: t.a, b: t.b }));
    const view = { seat, hand, ends: st.ends ? { L: st.ends.L, R: st.ends.R } : null, played: st.played.map(t => ({ a: t.a, b: t.b })),
      counts: st.hands.map(h => h.length), voids: st.voids.map(v => new Set(v)) };
    const o = BotAI.choose(level || 'normaal', view);
    if (!o) return pass(st, seat);
    const i = hand.indexOf(o.t), r = Math.random();
    const fx = r < .05 ? 'mega' : r < .22 ? 'slam' : r < .4 ? 'glide' : 'normal';   // bots slaan ook weleens hard (de 3D-tafel bewaakt het maximum)
    return play(st, seat, i, o.side, fx);
  }

  // de eigenaar stopt tijdens de partij: zijn team verliest
  function stop(st0, seat) {
    if (st0.phase === 'gameEnd') return null;
    const st = JSON.parse(JSON.stringify(st0)), win = 1 - TEAM(seat);
    st.phase = 'gameEnd'; st.winner = win; st.stopped = seat;
    st.log = [`${seatName(st, seat)} stopte de partij: ${teamName(st, win)} wint.`].concat(st.log).slice(0, 6);
    return st;
  }
  // de tafel wordt gesloten (beheerder, of de eigenaar die niet meespeelt): niemand wint, telt niet mee
  function close(st0, text) {
    if (st0.phase === 'gameEnd') return null;
    const st = JSON.parse(JSON.stringify(st0));
    st.phase = 'gameEnd'; st.winner = -1; st.stopped = -1; st.shut = true;
    st.log = [text].concat(st.log).slice(0, 6);
    return st;
  }
  return { newGame, options, play, pass, nextHand, botMove, stop, close, TEAM, pips, teamName, seatName };
})();

/* Wega di sen – domino om coins (ieder voor zich)
   - 26 stenen (zonder 0|0 en 6|6), 5 per speler. De overige 6 blijven dicht.
   - Potprijs: aan het begin van elke hand legt iedere speler de potprijs in de pot. Wie wint, pakt de pot.
   - Afroepen: eerst de hoogste dubbel (5|5, 4|4 …), daarna de hoogste som. Wie de afgeroepen steen heeft, claimt hem
     binnen de claimtijd en begint ermee. Het afroepen begint pas als iedereen zijn stenen heeft gepakt.
   - Niet geclaimd: het spel gaat gewoon door (de volgende steen wordt afgeroepen). Leg je later die steen toch,
     dan wordt bekend dat je niet hebt opgelet: je verliest de hand, de pot gaat terug en je betaalt iedereen de potprijs.
   - Passen: je betaalt het pasgeld (hooguit de helft van de potprijs) aan wie het laatst legde; ligt er pas één steen, dan dubbel.
   - Foute zet (steen die niet past): je verliest de hand, de pot gaat terug en je betaalt elke andere speler de potprijs.
   - Uitgaan: je pakt de pot. Changa: je pakt de pot en iedereen betaalt je nog een keer de potprijs (dus dubbel).
   - Vast: de speler met de minste ogen pakt de pot; hebben meerdere spelers evenveel (de minste) ogen, dan wordt de pot onder hen verdeeld.
   - Bots doen gewoon mee met betalen en de pot (dat zie je op tafel), maar het is niet officieel: met een bot win of verlies je niets.
     Elke betaling heeft 'amt' (wat je ziet) en 'real' (wat echt van je saldo gaat; 0 als er een bot bij betrokken is). */
const Wega = (() => {
  const has = (t, v) => t.a === v || t.b === v;
  const other = (t, v) => (t.a === v ? t.b : t.a);
  const pips = h => h.reduce((s, t) => s + t.a + t.b, 0);
  const clone = o => JSON.parse(JSON.stringify(o));
  const same = (t, a, b) => (t.a === a && t.b === b) || (t.a === b && t.b === a);
  const name = (st, s) => (st.seats[s] && st.seats[s].name) || ['Zuid', 'West', 'Noord', 'Oost'][s];
  // lege stoelen (null) doen niet mee; met 2 of 3 mensen kun je ook spelen
  const act = st => [0, 1, 2, 3].filter(s => !!st.seats[s]);
  const nextSeat = (st, s) => { for (let k = 1; k <= 4; k++) { const n = (s + k) % 4; if (st.seats[n]) return n; } return s; };
  // officieel spelen kan alleen als er geen enkele bot meedoet
  const official = st => act(st).every(s => st.seats[s].kind === 'human') && act(st).length >= 2;
  // elke betaling: in de lijst en op de teller (+ krijgen, - betalen)
  function rec(st, e) {
    st.pays.push(e); if (!st.tally) st.tally = [0, 0, 0, 0];
    if (typeof e.from === 'number') st.tally[e.from] -= e.amt;
    if (typeof e.to === 'number') st.tally[e.to] += e.amt;
  }
  function deck() { const d = []; for (let a = 0; a <= 6; a++) for (let b = a; b <= 6; b++) if (!(a === b && (a === 0 || a === 6))) d.push({ a, b }); return d; }
  function shuffle(d) { for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; } return d; }
  // afroep-volgorde: dubbels van hoog naar laag, daarna de hoogste som (bij gelijke som de steen met het hoogste getal)
  const CALLS = (() => { const d = deck(); const dbl = d.filter(t => t.a === t.b).sort((x, y) => y.a - x.a); const rest = d.filter(t => t.a !== t.b).sort((x, y) => (y.a + y.b) - (x.a + x.b) || Math.max(y.a, y.b) - Math.max(x.a, x.b)); return dbl.concat(rest).map(t => [t.a, t.b]); })();

  function newGame(seats, stake, claimSec, passFee, opts) {
    const pot = Math.max(1, Math.round(stake) || 10);
    const st = { v: 1, mode: 'wega', seats, stake: pot, passFee: Math.max(1, Math.min(Math.floor(pot / 2), Math.round(passFee) || Math.floor(pot / 4) || 1)), claimMs: Math.max(2, Math.min(15, claimSec || 5)) * 1000, handNo: 0, changas: [0, 0, 0, 0], won: [0, 0, 0, 0], log: [], target: 0, score: [0, 0], tally: [0, 0, 0, 0] };
    st.official = official(st); st.readyAll = !!(opts && opts.readyAll);
    const g = deal(st); if (g.readyAll) { g.waitReady = true; g.readyS = []; } return g;   // eerste hand: iedereen tikt aan tafel op Klaar
  }
  function deal(st) {
    if (st.official === undefined) st.official = official(st); if (!st.tally) st.tally = [0, 0, 0, 0];
    const d = shuffle(deck());
    if (st.dealt) st.prev = { handNo: st.handNo, dealt: st.dealt, moves: st.moves || [], starter: st.starter, startTile: st.startTile, result: st.result, potWinner: st.potWinner, potSplit: st.potSplit, pays: st.pays, tallyStart: st.tallyStart };
    const on = act(st); let k = 0;
    st.hands = [0, 1, 2, 3].map(s => on.includes(s) ? d.slice(5 * k, 5 * ++k) : []);
    st.closed = d.slice(5 * k).map(t => [t.a, t.b]);
    st.dealt = st.hands.map(h => h.map(t => [t.a, t.b])); st.moves = [];
    st.line = []; st.ends = null; st.passes = 0; st.played = []; st.voids = [[], [], [], []];
    st.handNo += 1; st.phase = 'claim'; st.result = null; st.last = null; st.turn = -1; st.starter = null; st.startTile = null;
    st.callIdx = 0; st.callAt = null; st.dealtAt = Date.now(); st.picked = []; st.missed = []; st.pays = []; st.lastPlayer = null; st.pot = 0; st.potFrom = []; st.potWinner = undefined; st.potSplit = undefined; st.tallyStart = st.tally.slice();
    act(st).forEach(s => { rec(st, { from: s, to: 'pot', amt: st.stake, real: st.official ? st.stake : 0, why: 'inleg pot', bot: !st.official }); st.pot += st.stake; st.potFrom.push(s); });   // ook bots leggen in (niet officieel)
    st.log = [`Hand ${st.handNo}: er wordt afgeroepen…`].concat(st.log).slice(0, 6);
    return st;
  }
  const called = st => CALLS[st.callIdx] || null;
  const holderOf = (st, a, b) => st.hands.findIndex(h => h.some(t => same(t, a, b)));
  const human = (st, s) => !!(st.seats[s] && st.seats[s].kind === 'human');
  // de pot naar de winnaar; null = pot terug naar iedereen
  function takePot(st, seat) {
    if (!st.pot) return;
    if (seat !== null) rec(st, { from: 'pot', to: seat, amt: st.pot, real: st.official ? st.pot : 0, why: 'pot gewonnen', bot: !st.official });
    else st.potFrom.forEach(s => rec(st, { from: 'pot', to: s, amt: st.stake, real: st.official ? st.stake : 0, why: 'inleg terug', bot: !st.official }));
    st.potWinner = seat; st.pot = 0;
  }
  // gelijk bij vast: de pot wordt verdeeld onder wie evenveel (de minste) ogen heeft. Gaat het niet precies op,
  // dan krijgen de eersten (in stoelvolgorde) elk 1 coin extra, zodat er niets overblijft.
  const andList = a => a.length > 1 ? a.slice(0, -1).join(', ') + ' en ' + a[a.length - 1] : a.join('');
  function splitPot(st, seats) {
    const pot = st.pot, n = seats.length, per = Math.floor(pot / n), rest = pot - per * n, shares = seats.map((s, i) => per + (i < rest ? 1 : 0));
    seats.forEach((s, i) => { if (shares[i] > 0) rec(st, { from: 'pot', to: s, amt: shares[i], real: st.official ? shares[i] : 0, why: 'pot gedeeld', bot: !st.official }); });
    st.potWinner = null; st.potSplit = seats.slice(); st.pot = 0;
    return shares;
  }
  function pay(st, from, to, mult, why, base) {
    if (from === to) return;
    const amt = (base || st.stake) * mult;
    rec(st, { from, to, amt, real: st.official ? amt : 0, why, bot: !st.official });
  }
  function payAll(st, seat, dir, mult, why) { act(st).forEach(o => { if (o !== seat) dir === 'in' ? pay(st, o, seat, mult, why) : pay(st, seat, o, mult, why); }); }
  function begin(st, seat, late) {
    const c = called(st); st.starter = seat; st.startTile = c; st.turn = seat; st.phase = 'play';
    if (late) { payAll(st, seat, 'out', 1, 'te laat geclaimd'); st.log = [`${name(st, seat)} claimde ${c[0]}|${c[1]} te laat en betaalt iedereen ${st.stake}.`].concat(st.log).slice(0, 6); }
    else st.log = [`${name(st, seat)} claimt ${c[0]}|${c[1]} en begint.`].concat(st.log).slice(0, 6);
    st.last = { seat, type: late ? 'late' : 'claim', at: Date.now() };
    return st;
  }
  // een speler tikt op "Claim!": klopt het, dan begint hij
  function claim(st0, seat) {
    if (st0.phase !== 'claim' || !st0.callAt) return null;
    const c = called(st0); if (!c || holderOf(st0, c[0], c[1]) !== seat) return null;
    return begin(clone(st0), seat, false);
  }
  // iemand heeft zijn stenen gepakt; als iedereen klaar is (bots meteen) begint het afroepen
  // Beheerder kiest tijdens het pakken een bepaalde steen (take) en geeft er een van zijn eigen verdeelde stenen voor terug (give).
  // Alleen zolang hij nog niet klaar is met pakken. De steen moet nog vrij liggen of bij een bot horen: van een andere speler
  // afpakken kan niet (die ziet zijn stenen al). Geeft null + reden terug als het niet mag.
  function choose(st0, seat, take, give) {
    if (st0.phase !== 'claim' || st0.callAt || st0.waitReady || (st0.picked || []).includes(seat)) return { st: null, why: 'Kiezen kan alleen tijdens het pakken.' };
    const eq = (t, x) => (t.a === x[0] && t.b === x[1]) || (t.a === x[1] && t.b === x[0]);
    const mine = st0.hands[seat] || [], gi = mine.findIndex(t => eq(t, give));
    if (gi < 0) return { st: null, why: 'Die steen om te ruilen heb je niet.' };
    if (mine.some(t => eq(t, take))) return { st: null, why: 'Die steen heb je al.' };
    const holder = st0.hands.findIndex(h => h.some(t => eq(t, take)));
    if (holder >= 0 && human(st0, holder)) return { st: null, why: 'Die steen is van een andere speler.' };
    const st = clone(st0), g = st.hands[seat][gi];
    if (holder >= 0) { const hi = st.hands[holder].findIndex(t => eq(t, take)); st.hands[seat][gi] = st.hands[holder][hi]; st.hands[holder][hi] = g; }
    else {
      const ci = (st.closed || []).findIndex(x => (x[0] === take[0] && x[1] === take[1]) || (x[0] === take[1] && x[1] === take[0]));
      if (ci < 0) return { st: null, why: 'Die steen ligt niet meer op tafel.' };
      const c = st.closed[ci]; st.closed[ci] = [g.a, g.b]; st.hands[seat][gi] = { a: c[0], b: c[1] };
    }
    st.dealt = st.hands.map(h => h.map(t => [t.a, t.b]));
    return { st, holder };
  }
  function markPicked(st0, seat) {
    if (st0.phase !== 'claim' || st0.callAt || st0.waitReady || (st0.picked || []).includes(seat)) return null;
    const st = clone(st0); st.picked = (st.picked || []).concat([seat]); return maybeStart(st);
  }
  function maybeStart(st) {
    const ready = act(st).every(s => !human(st, s) || st.picked.includes(s));
    if (ready && !st.callAt) { st.callAt = Date.now(); st.log = ['Iedereen heeft zijn stenen: er wordt afgeroepen.'].concat(st.log).slice(0, 6); }
    return st;
  }
  // niet blijven wachten op iemand die niet pakt
  function forceStart(st0) { if (st0.phase !== 'claim' || st0.callAt || st0.waitReady) return null; const st = clone(st0); st.callAt = Date.now(); return st; }
  // de claimtijd is om: de volgende steen wordt afgeroepen. Had iemand hem wel, dan onthouden we dat (stil)
  function callTimeout(st0) {
    if (st0.phase !== 'claim' || !st0.callAt || Date.now() - st0.callAt < st0.claimMs - 150) return null;
    const st = clone(st0), c = called(st);
    if (!c) return null;
    const h = holderOf(st, c[0], c[1]);
    if (h >= 0) st.missed = (st.missed || []).concat([{ seat: h, a: c[0], b: c[1] }]);
    st.callIdx += 1; st.callAt = Date.now();
    if (!called(st)) { st.callIdx = 0; }   // (komt niet voor: van de 20 stenen in het spel wordt er altijd een geclaimd)
    return st;
  }
  function options(st, seat) {
    if (st.phase !== 'play' || st.turn !== seat) return [];
    const h = st.hands[seat];
    if (!st.ends) { const i = h.findIndex(t => st.startTile && same(t, st.startTile[0], st.startTile[1])); return i >= 0 ? [{ i, side: 'R' }] : []; }
    const out = [];
    h.forEach((t, i) => { if (has(t, st.ends.L)) out.push({ i, side: 'L' }); if (has(t, st.ends.R)) out.push({ i, side: 'R' }); });
    return out;
  }
  function play(st0, seat, i, side, fx) {
    if (st0.phase !== 'play' || st0.turn !== seat) return null;
    if (!options(st0, seat).some(o => o.i === i && o.side === side)) return null;
    const st = clone(st0), t = st.hands[seat][i], before = st.ends;
    st.hands[seat].splice(i, 1);
    if (!before) { st.line = [{ a: t.a, b: t.b }]; st.ends = { L: t.a, R: t.b }; }
    else if (side === 'R') { const nv = other(t, before.R); st.line.push({ a: before.R, b: nv }); st.ends.R = nv; }
    else { const nv = other(t, before.L); st.line.unshift({ a: nv, b: before.L }); st.ends.L = nv; }
    st.played.push({ a: t.a, b: t.b }); st.passes = 0;
    const miss = (st.missed || []).find(m => m.seat === seat && same(t, m.a, m.b));
    st.moves.push(Object.assign({ s: seat, t: 'p', a: t.a, b: t.b, side }, fx && fx !== 'normal' ? { fx } : {}, miss ? { missed: true } : {}));
    if (miss) {   // niet opgelet: deze steen werd afgeroepen en jij had hem
      st.last = { seat, type: 'missed', at: Date.now() };
      takePot(st, null); payAll(st, seat, 'out', 1, 'niet opgelet');
      st.result = { kind: 'gemist', seat, text: `Niet opgelet! ${t.a}|${t.b} werd afgeroepen en ${name(st, seat)} had hem. ${name(st, seat)} verliest de hand: de pot gaat terug en ${name(st, seat)} betaalt iedereen ${st.stake}.` };
      return end(st);
    }
    st.lastPlayer = seat;
    st.last = { seat, type: 'play', tile: { a: t.a, b: t.b }, side, at: Date.now() };
    if (!st.hands[seat].length) {
      const changa = !!before && ((t.a === before.L && t.b === before.R) || (t.a === before.R && t.b === before.L)), m = changa ? 2 : 1;
      if (changa) st.changas[seat] += 1;
      st.won[seat] += 1; const potWas = st.pot; takePot(st, seat); if (changa) payAll(st, seat, 'in', 1, 'changa');
      st.result = { kind: changa ? 'changa' : 'uit', seat, mult: m, text: changa ? `CHANGA! ${name(st, seat)} gaat uit met ${t.a}|${t.b}: pakt de pot (${potWas}) en iedereen betaalt nog ${st.stake}.` : `${name(st, seat)} gaat uit en pakt de pot (${potWas}).` };
      return end(st);
    }
    st.turn = nextSeat(st, seat);
    return st;
  }
  // een steen leggen die niet past: de hand is voor jou verloren en je betaalt iedereen
  function foul(st0, seat, a, b, side) {
    if (st0.phase !== 'play' || st0.turn !== seat) return null;
    const i = st0.hands[seat].findIndex(t => same(t, a, b)); if (i < 0) return null;
    if (options(st0, seat).some(o => o.i === i)) return null;   // hij past wel: dan is het geen foute zet
    const st = clone(st0);
    st.moves.push({ s: seat, t: 'f', a, b, side: side === 'L' ? 'L' : 'R' });
    st.last = { seat, type: 'foul', at: Date.now() };
    takePot(st, null); payAll(st, seat, 'out', 1, 'foute zet');
    st.result = { kind: 'fout', seat, text: `Foute zet! ${a}|${b} past niet. ${name(st, seat)} verliest de hand: de pot gaat terug en ${name(st, seat)} betaalt iedereen ${st.stake}.` };
    return end(st);
  }
  function pass(st0, seat) {
    if (st0.phase !== 'play' || st0.turn !== seat || options(st0, seat).length) return null;
    const st = clone(st0);
    if (st.ends) [st.ends.L, st.ends.R].forEach(v => { if (!st.voids[seat].includes(v)) st.voids[seat].push(v); });
    st.passes += 1; st.last = { seat, type: 'pass', at: Date.now() }; st.moves.push({ s: seat, t: 'x' });
    if (st.lastPlayer !== null && st.lastPlayer !== seat) pay(st, seat, st.lastPlayer, st.line.length === 1 ? 2 : 1, st.line.length === 1 ? 'pas (dubbel)' : 'pas', st.passFee);
    if (st.passes >= act(st).length) {
      const on = act(st), pp = st.hands.map((h, s) => on.includes(s) ? pips(h) : null), m = Math.min(...on.map(s => pp[s])), who = on.filter(s => pp[s] === m);
      if (who.length > 1) {
        const potWas = st.pot, shares = splitPot(st, who), same = shares.every(x => x === shares[0]);
        st.result = { kind: 'gelijk', seats: who, pips: pp, text: `Vast! ${andList(who.map(s => name(st, s)))} hebben evenveel ogen (${m}): de pot (${potWas}) wordt verdeeld, ${same ? `ieder krijgt ${shares[0]}` : who.map((s, i) => `${name(st, s)} ${shares[i]}`).join(', ')}.` };
      }
      else { st.won[who[0]] += 1; const potWas = st.pot; takePot(st, who[0]); st.result = { kind: 'vast', seat: who[0], pips: pp, text: `Vast! ${name(st, who[0])} heeft de minste ogen (${m}) en pakt de pot (${potWas}).` }; }
      return end(st);
    }
    st.turn = nextSeat(st, seat);
    return st;
  }
  function end(st) { st.phase = 'handEnd'; st.endAt = Date.now(); st.log = [st.result.text].concat(st.log).slice(0, 6); return st; }
  const READY_MS = 30000, BANNER_MS = 4000;   // na de uitslag 30 s om op Klaar te tikken
  function nextHand(st0) { if (st0.phase !== 'handEnd' || st0.over) return null; const st = deal(clone(st0)); st.waitReady = false; st.readyS = []; st.readyNext = []; return st; }
  // Klaar aan tafel: voor de eerste hand (waitReady) en na elke hand (readyNext). Bots zijn altijd klaar.
  const allReady = (st, list) => act(st).every(s => !human(st, s) || list.includes(s));
  function markReady(st0, seat) {
    if (!st0.readyAll || !human(st0, seat)) return null;
    if (st0.phase === 'claim' && st0.waitReady) {
      if ((st0.readyS || []).includes(seat)) return null;
      const st = clone(st0); st.readyS = (st.readyS || []).concat([seat]);
      if (allReady(st, st.readyS)) { st.waitReady = false; st.dealtAt = Date.now(); }
      return st;
    }
    if (st0.phase === 'handEnd' && !st0.over) {
      if ((st0.readyNext || []).includes(seat)) return null;
      const st = clone(st0); st.readyNext = (st.readyNext || []).concat([seat]);
      return allReady(st, st.readyNext) ? nextHand(st) : st;
    }
    return null;
  }
  // niet eindeloos wachten (de host roept dit aan na een tijd)
  function forceReady(st0) {
    if (st0.phase === 'claim' && st0.waitReady) { const st = clone(st0); st.waitReady = false; st.dealtAt = Date.now(); return st; }
    if (st0.phase === 'handEnd') {   // wie niet op Klaar tikte, wordt uit het spel gehaald (zijn plek wordt leeg)
      const st = clone(st0), out = act(st).filter(s => human(st, s) && !(st.readyNext || []).includes(s));
      st.kicked = out.map(s => st.seats[s].uid);
      if (out.length) st.log = [`${out.map(s => name(st, s)).join(' en ')} ${out.length > 1 ? 'tikten' : 'tikte'} niet op Klaar en ${out.length > 1 ? 'zijn' : 'is'} uit het spel gehaald.`].concat(st.log).slice(0, 6);
      out.forEach(s => { st.seats[s] = null; st.hands[s] = []; });
      if (act(st).length < 2 || !act(st).some(s => human(st, s))) { st.over = true; st.overText = 'Te weinig spelers over: het spel is afgelopen.'; return st; }
      const n = nextHand(st); n.kicked = st.kicked; return n;
    }
    return null;
  }
  const inHand = st => st.phase === 'claim' || st.phase === 'play';
  // boete voor weggaan/stoppen: tijdens een hand verlies je die hand (pot terug); altijd betaal je iedereen de potprijs
  function penalty(st, seat, why, text) {
    if (inHand(st)) {
      if (st.phase === 'play') st.moves.push({ s: seat, t: 'q' });
      takePot(st, null); payAll(st, seat, 'out', 1, why);
      st.last = { seat, type: 'quit', at: Date.now() };
      st.result = { kind: 'weg', seat, text }; end(st);
    } else { payAll(st, seat, 'out', 1, why); st.log = [text].concat(st.log).slice(0, 6); }
  }
  // een speler verlaat het spel: boete, en zijn plek wordt leeg. Blijft er geen mens of maar één speler over, dan is het spel voorbij
  function leave(st0, seat) {
    if (!st0.seats[seat] || st0.over) return null;
    const st = clone(st0), nm = name(st, seat);
    penalty(st, seat, 'spel verlaten', `${nm} verlaat het spel en betaalt iedereen ${st.stake}${inHand(st0) ? '; de pot gaat terug' : ''}.`);
    st.seats[seat] = null; st.hands[seat] = [];
    if (act(st).length < 2 || !act(st).some(s => human(st, s))) { st.over = true; st.overText = 'Te weinig spelers over: het spel is afgelopen.'; }
    return st;
  }
  // een beheerder of moderator haalt een speler van tafel: geen boete. Tijdens een hand stopt de hand;
  // zijn inleg blijft in de pot en de pot wordt verdeeld onder de anderen die inlegden. Zijn plek wordt leeg
  // (een bot kan bij Wega niet invallen: dan klopt het echte geld niet meer).
  function kick(st0, seat, text) {
    if (!st0.seats[seat] || st0.over) return null;
    const st = clone(st0);
    if (inHand(st0)) {
      if (st0.phase === 'play') st.moves.push({ s: seat, t: 'q' });
      const others = (st.potFrom || []).filter(s => s !== seat && st.seats[s]);
      if (others.length) splitPot(st, others); else takePot(st, null);
      st.last = { seat, type: 'quit', at: Date.now() };
      st.result = { kind: 'weg', seat, text }; end(st);
    } else st.log = [text].concat(st.log).slice(0, 6);
    st.seats[seat] = null; st.hands[seat] = [];
    if (act(st).length < 2 || !act(st).some(s => human(st, s))) { st.over = true; st.overText = 'Te weinig spelers over: het spel is afgelopen.'; }
    return st;
  }
  // de eigenaar stopt het spel: tussen twee handen gratis, tijdens een hand verliest hij en betaalt hij iedereen
  function stop(st0, seat) {
    if (st0.over) return null;
    const st = clone(st0), nm = name(st, seat);
    if (inHand(st0)) penalty(st, seat, 'spel gestopt', `${nm} stopt het spel tijdens de hand: de pot gaat terug en ${nm} betaalt iedereen ${st.stake}.`);
    st.over = true; st.overText = `${nm} heeft het spel gestopt.`;
    return st;
  }
  // de tafel wordt gesloten (beheerder, of de eigenaar die niet meespeelt): geen boete, de inleg van de lopende hand gaat terug
  function close(st0, text) {
    if (st0.over) return null;
    const st = clone(st0);
    if (inHand(st0)) {
      if (st0.phase === 'play') st.moves.push({ s: -1, t: 'q' });
      takePot(st, null);
      st.result = { kind: 'gesloten', seat: -1, text }; end(st);
    } else st.log = [text].concat(st.log).slice(0, 6);
    st.over = true; st.shut = true; st.overText = text;
    return st;
  }
  // hoeveel kan één hand je hooguit kosten? (inleg + changa tegen + passen, of een boete aan iedereen)
  function worstHand(stake, passFee, players) { return Math.max((Math.max(2, players || 4) - 1) * stake, 2 * stake + 5 * passFee); }
  function botMove(st, seat, level) {
    const hand = st.hands[seat].map(t => ({ a: t.a, b: t.b }));
    if (!st.ends) { const o = options(st, seat)[0]; return o ? play(st, seat, o.i, 'R', 'slam') : null; }
    const view = { seat, hand, ends: { L: st.ends.L, R: st.ends.R }, played: st.played.map(t => ({ a: t.a, b: t.b })), counts: st.hands.map(h => h.length), voids: st.voids.map(v => new Set(v)) };
    const o = BotAI.choose(level || 'normaal', view);
    if (!o) return pass(st, seat);
    const i = hand.indexOf(o.t), r = Math.random();
    return play(st, seat, i, o.side, r < .05 ? 'mega' : r < .22 ? 'slam' : r < .4 ? 'glide' : 'normal');
  }
  return { READY_MS, BANNER_MS, act, official, leave, kick, stop, close, markReady, forceReady, worstHand, newGame, options, play, pass, foul, claim, callTimeout, called, holderOf, nextHand, botMove, markPicked, choose, forceStart, CALLS };
})();

return { BotAI, Game, Wega };
})(MathR);
export const { BotAI, Game, Wega } = engine;
