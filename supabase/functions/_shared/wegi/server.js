// Wegi Domino spelserver: alles wat de server beslist, los van de database.
// Puur: krijgt een spelstand en geeft een nieuwe terug. Zo is het te testen zonder Supabase.
import { Game, Wega } from './engine.js';

export const E = st => (st && st.mode === 'wega' ? Wega : Game);
const clone = o => JSON.parse(JSON.stringify(o));

// Tempo van de server (ms)
export const T = {
  BOT_MIN: 1500, BOT_JIT: 900,        // een bot denkt 1,5 tot 2,4 s na
  AUTO_PASS: 1100,                    // een speler die niets kan, past vanzelf
  HUMAN_TURN: 45000,                  // te lang niets gedaan: de server speelt voor je (rustig, als een bot)
  CLAIM_BOT_MIN: 700, CLAIM_BOT_JIT: 900,
  READY_FIRST: 90000,                 // Wega: niet langer wachten op Klaar voor de eerste hand
  PICK_MAX: 45000,                    // Wega: niet langer wachten tot iedereen gepakt heeft
  NEXT_KLASSIEK: 35000,               // Klassiek: volgende hand als niemand op Volgende hand tikt
};

export class GameError extends Error { constructor(msg) { super(msg); this.user = true; } }
const fail = msg => { throw new GameError(msg); };

// ---------- nieuw spel ----------
export function newGame(table, seats, now = Date.now()) {
  const st = table.mode === 'wega'
    ? Wega.newGame(seats, table.stake, table.claim_sec, table.pass_fee, { readyAll: !!table.ready_all })
    : Game.newGame(seats, table.target);
  st.mode = table.mode; st.gid = 'g' + now.toString(36);
  return stamp(st, now);
}

// ---------- wanneer begon de huidige beurt of fase (voor bots en timers) ----------
function stamp(st, now) {
  const key = [st.handNo, st.phase, st.turn, (st.moves || []).length, st.callIdx, st.callAt, st.waitReady].join(':');
  st.srv = st.srv || {};
  if (st.srv.key !== key) { st.srv.key = key; st.srv.at = now; st.srv.jit = Math.random(); }
  return st;
}

// ---------- wat iedereen mag zien ----------
// Geen handen tijdens de hand, geen stapel, niet wie een afgeroepen steen miste. Na de hand mag alles open.
export function publicState(st) {
  const p = clone(st);
  const open = st.phase === 'handEnd' || st.phase === 'gameEnd' || st.over;
  p.handCounts = (st.hands || []).map(h => h.length);
  p.dealtCounts = (st.dealt || []).map(h => h.length);
  if (open) p.revealed = (st.hands || []).map(h => h.map(t => [t.a, t.b]));
  // Wega: welke steen er nu wordt afgeroepen (iedereen hoort dat; de lijst van het afroepen blijft op de server)
  if (st.mode === 'wega' && st.phase === 'claim' && st.callAt && !st.waitReady) p.called = Wega.called(st);
  delete p.hands; delete p.dealt; delete p.closed; delete p.missed; delete p.srv;
  return p;
}

// ---------- de hand van elke stoel (komt in wd_hands; elke speler leest alleen de zijne) ----------
export function handRows(st) {
  return (st.seats || []).map((x, s) => x ? {
    seat: s, user_id: x.kind === 'human' ? x.uid : null, hand_no: st.handNo,
    tiles: { now: (st.hands[s] || []).map(t => [t.a, t.b]), dealt: (st.dealt && st.dealt[s]) || [] },
  } : null).filter(Boolean);
}

// ---------- een actie van een speler ----------
export function act(st0, seat, a, now = Date.now()) {
  if (seat < 0 || !st0.seats[seat]) fail('Je zit niet aan deze tafel.');
  const G = E(st0), wega = st0.mode === 'wega';
  let n = null;
  switch (a && a.type) {
    case 'play': {
      const tile = Array.isArray(a.tile) ? a.tile.map(Number) : [];
      const h = st0.hands[seat] || [];
      const i = h.findIndex(t => (t.a === tile[0] && t.b === tile[1]) || (t.a === tile[1] && t.b === tile[0]));
      if (i < 0) fail('Die steen heb je niet.');
      const side = a.side === 'L' ? 'L' : 'R', fx = ['slam', 'mega', 'glide'].includes(a.fx) ? a.fx : undefined;
      n = G.play(st0, seat, i, side, fx);
      if (!n) fail(st0.turn !== seat ? 'Je bent niet aan de beurt.' : 'Die steen past daar niet.');
      break;
    }
    case 'foul': {   // Wega: bewust een steen leggen die niet past
      if (!wega) fail('Dat kan alleen bij Wega di sen.');
      const tile = Array.isArray(a.tile) ? a.tile.map(Number) : [];
      if (!(st0.hands[seat] || []).some(t => (t.a === tile[0] && t.b === tile[1]) || (t.a === tile[1] && t.b === tile[0]))) fail('Die steen heb je niet.');
      n = Wega.foul(st0, seat, tile[0], tile[1], a.side === 'L' ? 'L' : 'R');
      break;
    }
    case 'pass': n = G.pass(st0, seat); if (!n) fail('Passen mag alleen als je niets kunt leggen.'); break;
    case 'claim': if (!wega) fail('Dat kan alleen bij Wega di sen.'); n = Wega.claim(st0, seat); if (!n) fail('Je hebt die steen niet, of je bent te laat.'); break;
    case 'picked': if (!wega) return null; n = Wega.markPicked(st0, seat); break;
    case 'choose': {   // alleen voor beheerders (dat controleert handlers.act); de steen die je wilt, en welke je ervoor teruggeeft
      if (!wega) fail('Dat kan alleen bij Wega di sen.');
      const take = Array.isArray(a.take) ? a.take.map(Number) : [], give = Array.isArray(a.give) ? a.give.map(Number) : [];
      const r = Wega.choose(st0, seat, take, give); if (!r.st) fail(r.why); n = r.st; break;
    }
    case 'ready': if (!wega) fail('Dat kan alleen bij Wega di sen.'); n = Wega.markReady(st0, seat); break;
    case 'next':   // Klassiek: volgende hand
      if (wega) { n = st0.readyAll ? Wega.markReady(st0, seat) : Wega.nextHand(st0); break; }
      n = Game.nextHand(st0); break;
    default: fail('Onbekende actie.');
  }
  return n ? stamp(n, now) : null;
}

// ---------- de tijd: wat de server zelf doet (bots, timers) ----------
function step(st, now) {
  const G = E(st), at = (st.srv && st.srv.at) || now, j = (st.srv && st.srv.jit) || .5;
  if (st.over) return null;
  if (st.mode === 'wega' && st.phase === 'claim') {
    if (st.waitReady) return now >= (st.dealtAt || at) + T.READY_FIRST ? Wega.forceReady(st) : null;
    if (!st.callAt) return now >= (st.dealtAt || at) + T.PICK_MAX ? Wega.forceStart(st) : null;
    const c = Wega.called(st), hold = c ? Wega.holderOf(st, c[0], c[1]) : -1;
    if (hold >= 0 && st.seats[hold] && st.seats[hold].kind === 'bot' && now >= st.callAt + Math.min(st.claimMs - 150, T.CLAIM_BOT_MIN + j * T.CLAIM_BOT_JIT)) return Wega.claim(st, hold);
    if (now >= st.callAt + st.claimMs + 120) return Wega.callTimeout(st);
    return null;
  }
  if (st.phase === 'play') {
    const cur = st.seats[st.turn]; if (!cur) return null;
    const none = !G.options(st, st.turn).length;
    if (cur.kind === 'bot') return now >= at + T.BOT_MIN + j * T.BOT_JIT ? G.botMove(st, st.turn, cur.level) : null;
    if (none) return now >= at + T.AUTO_PASS ? G.pass(st, st.turn) : null;
    if (now >= at + T.HUMAN_TURN) return G.botMove(st, st.turn, 'normaal');
    return null;
  }
  if (st.phase === 'handEnd') {
    if (st.mode === 'wega' && st.readyAll) return now >= (st.endAt || at) + Wega.BANNER_MS + Wega.READY_MS ? Wega.forceReady(st) : null;
    return now >= at + T.NEXT_KLASSIEK ? G.nextHand(st) : null;
  }
  return null;
}
// Doet alles wat nu aan de beurt is (meerdere stappen als dat al had moeten gebeuren). null = niets te doen.
export function tick(st0, now = Date.now(), maxSteps = 40) {
  let st = st0, steps = [];
  for (let k = 0; k < maxSteps; k++) {
    const n = step(st, now); if (!n) break;
    steps.push([st, stamp(n, now)]); st = steps.at(-1)[1];
  }
  return steps.length ? { st, steps } : null;
}

// ---------- coins en statistieken die bij een overgang horen ----------
// Alleen echt geld als er geen bot meedoet (st.official); de teller op tafel loopt altijd.
export function effects(prev, st) {
  const book = [], stats = [], uidOf = s => (typeof s === 'number' && st.seats[s] && st.seats[s].kind === 'human') ? st.seats[s].uid : null;
  if (st.mode === 'wega') {
    const from = prev && prev.handNo === st.handNo ? (prev.pays || []).length : 0;
    (st.pays || []).slice(from).forEach(p => {
      if (!p.real) return;
      const a = uidOf(p.from), b = uidOf(p.to);
      if (a) book.push({ uid: a, amount: -p.real, reason: p.why || 'betaling', hand: st.handNo });
      if (b) book.push({ uid: b, amount: p.real, reason: p.why || 'betaling', hand: st.handNo });
    });
  }
  if (st.shut) return { book, stats };   // gesloten tafel: alleen de inleg terug, telt niet mee
  const ended = st.result && (!prev || prev.phase !== st.phase || prev.handNo !== st.handNo) && (st.phase === 'handEnd' || st.phase === 'gameEnd');
  if (ended) {
    const r = st.result, seats = st.seats.map((x, s) => uidOf(s) ? s : -1).filter(s => s >= 0);
    if (st.mode === 'wega') seats.forEach(s => stats.push({ uid: uidOf(s), games: 1, wins: r.seat === s && r.kind !== 'fout' && r.kind !== 'gemist' && r.kind !== 'weg' ? 1 : 0, changas: r.kind === 'changa' && r.seat === s ? 1 : 0, points: 0 }));
    else {
      if (r.kind === 'changa' && uidOf(r.seat)) stats.push({ uid: uidOf(r.seat), games: 0, wins: 0, changas: 1, points: 0 });
      if (typeof r.seat === 'number' && uidOf(r.seat)) stats.push({ uid: uidOf(r.seat), games: 0, wins: 0, changas: 0, points: r.points || 0 });
      if (st.phase === 'gameEnd') seats.forEach(s => stats.push({ uid: uidOf(s), games: 1, wins: Game.TEAM(s) === st.winner ? 1 : 0, changas: 0, points: 0 }));
    }
  }
  return { book, stats };
}
// Optellen over meerdere stappen
export function allEffects(steps) {
  const book = [], stats = [];
  steps.forEach(([p, n]) => { const e = effects(p, n); book.push(...e.book); stats.push(...e.stats); });
  return { book, stats };
}

// Wie zit waar (zoekt de stoel van een speler)
export const seatOf = (st, uid) => (st.seats || []).findIndex(x => x && x.kind === 'human' && x.uid === uid);
