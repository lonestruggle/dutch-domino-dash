// Wega di sen: bij vast met gelijke (minste) ogen wordt de pot verdeeld onder die spelers. Draaien: node tests/wegi/wega-gelijk.mjs
import { Wega } from '../../supabase/functions/_shared/wegi/engine.js';
const seats = [0, 1, 2, 3].map(i => ({ kind: 'human', uid: 'u' + i, name: 'P' + i }));
let st = Wega.newGame(seats, 10, 5, 3, {});
st = JSON.parse(JSON.stringify(st));
// zet een vastgelopen spel klaar: lijn met eindes 6 en 6, niemand heeft een 6
const T = (a, b) => ({ a, b });
st.phase = 'play'; st.line = [T(6, 6)]; st.ends = { L: 6, R: 6 }; st.turn = 0; st.passes = 0; st.lastPlayer = 3; st.moves = st.moves || [];
st.hands = [[T(0, 1), T(1, 1)], [T(0, 3)], [T(2, 3), T(4, 4)], [T(5, 5)]];   // ogen: 3, 3, 13, 10 -> P0 en P1 gelijk
st.voids = [[], [], [], []]; st.pays = [];
if (!st.pot) { st.pot = 40; st.potFrom = [0, 1, 2, 3]; }
const potBefore = st.pot;
for (let i = 0; i < 4 && st.phase === 'play'; i++) { const r = Wega.pass(st, st.turn); if (!r) { console.log('pass kon niet', st.turn, JSON.stringify(Wega.options(st, st.turn))); break; } st = r; }
console.log('phase', st.phase, 'kind', st.result && st.result.kind);
console.log(st.result && st.result.text);
const got = (st.pays || []).filter(p => p.from === 'pot');
console.log('uit de pot:', JSON.stringify(got.map(p => [p.to, p.amt, p.why])), 'pot was', potBefore, 'pot nu', st.pot, 'split', JSON.stringify(st.potSplit));
const sum = got.reduce((a, p) => a + p.amt, 0);
console.log(sum === potBefore ? 'OK: hele pot verdeeld' : 'FOUT: som ' + sum);
// drie gelijk: 40 / 3
let s2 = JSON.parse(JSON.stringify(Wega.newGame(seats, 10, 5, 3, {}))); Object.assign(s2, { phase: 'play', line: [T(6, 6)], ends: { L: 6, R: 6 }, turn: 0, passes: 0, lastPlayer: 3, moves: [], voids: [[], [], [], []], pays: [] });
s2.hands = [[T(0, 2)], [T(1, 1)], [T(0, 2)], [T(5, 5)]]; if (!s2.pot) { s2.pot = 40; s2.potFrom = [0, 1, 2, 3]; }
for (let i = 0; i < 4 && s2.phase === 'play'; i++) s2 = Wega.pass(s2, s2.turn) || s2;
const g2 = s2.pays.filter(p => p.from === 'pot'); console.log(s2.result.text, JSON.stringify(g2.map(p => [p.to, p.amt])), g2.reduce((a, p) => a + p.amt, 0) === 40 ? 'OK' : 'FOUT');
