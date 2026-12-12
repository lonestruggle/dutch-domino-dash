// Wegi Domino spelserver: de verzoeken van spelers. Werkt met een 'db' die de opslag doet
// (in de Edge Function: Supabase; in de tests: een gewone Postgres). Elke regel wordt hier op de server gecontroleerd.
import { Wega, Game } from './engine.js';
import * as S from './server.js';

const BOTN = ['Domi', 'Seis', 'Robi', 'Changa', 'Wega'];
const LEVELS = ['makkelijk', 'normaal', 'moeilijk', 'expert'];
const IDLE_MS = 2 * 3600e3;
const fail = msg => { throw new S.GameError(msg); };
const today = now => new Date(now).toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });   // JJJJ-MM-DD in Nederlandse tijd
// avatar-instellingen: alleen namen (letters, cijfers, - en _), ja/nee, getallen en korte lijstjes namen
const cleanAvatar = (cfg) => {
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) fail('Ongeldige avatar.');
  const word = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,24}$/.test(v);
  const out = {};
  for (const [k, v] of Object.entries(cfg).slice(0, 40)) {
    if (!/^[A-Za-z][A-Za-z0-9]{0,19}$/.test(k)) continue;
    if (word(v) || typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1000) out[k] = Math.round(v * 1000) / 1000;
    else if (Array.isArray(v)) out[k] = v.filter(word).slice(0, 12);
  }
  return out;
};
const WATCH_MS = 20000;   // een kijker telt mee tot 20 s na zijn laatste melding
const cleanName = n => String(n || '').trim().replace(/\s+/g, ' ');
const needCoins = t => Wega.worstHand(t.stake || 10, t.pass_fee || 1, 4);

export function makeHandlers(db, now = () => Date.now()) {
  async function me(uid, { mustExist = true } = {}) {
    const p = await db.player(uid);
    if (mustExist && !p) fail('Maak eerst een account.');
    if (p && p.status === 'geband') fail('Je account is geblokkeerd.');
    return p;
  }
  async function table(id) { const t = await db.table(id); if (!t) fail('Die tafel bestaat niet.'); return t; }
  const seatIx = (t, uid) => (t.seats || []).findIndex(x => x && x.kind === 'human' && x.uid === uid);

  // Slaat een nieuwe spelstand op (met coins en statistieken). Bij een botsing: opnieuw met de nieuwste stand.
  async function save(tableId, rev, st, eff, patch) {
    const r = await db.commit({
      table: tableId, rev, gid: st.gid, hand_no: st.handNo, public: S.publicState(st), secret: st,
      hands: S.handRows(st), book: eff.book, stats: eff.stats, patch: patch || {},
    });
    return r;   // nieuwe rev, of null bij een botsing
  }
  async function withGame(tableId, fn, tries = 4) {
    for (let i = 0; i < tries; i++) {
      const g = await db.game(tableId); if (!g) fail('Er loopt hier geen spel.');
      const out = await fn(g.secret, g.rev);
      if (!out) return { ok: true, rev: g.rev, changed: false };
      const rev = await save(tableId, g.rev, out.st, out.eff, out.patch);
      if (rev) return { ok: true, rev, changed: true };
    }
    fail('Het is even druk aan tafel. Probeer het nog eens.');
  }

  const H = {
    // ---------- account ----------
    // je spelersnaam is altijd je accountnaam (de gebruikersnaam van je account)
    async register(uid, { code }) {
      if (await db.player(uid)) fail('Je hebt al een account.');
      const set = await db.settings(), nm = cleanName(await db.accountName(uid));
      if (nm.length < 2 || nm.length > 32) fail('Je accountnaam moet 2 tot 32 tekens hebben. Vraag een beheerder om hulp.');
      if (!set.registration_open) { const sec = await db.inviteCode(); if (String(code || '').trim().toUpperCase() !== String(sec || '').toUpperCase()) fail('Die uitnodigingscode klopt niet.'); }
      if (await db.nameTaken(nm, uid)) fail('Je accountnaam is al in gebruik als spelersnaam. Vraag een beheerder om hulp.');
      await db.insertPlayer(uid, nm);
      if (set.start_coins > 0) await db.book(uid, set.start_coins, 'startsaldo');
      return { ok: true };
    },
    async bonus(uid) {
      const p = await me(uid), set = await db.settings(), d = today(now());
      if (p.bonus_day === d) fail('Je hebt je dagbonus vandaag al gehad.');
      if (!(await db.setBonusDay(uid, d, p.bonus_day))) fail('Je hebt je dagbonus vandaag al gehad.');
      await db.book(uid, set.daily_bonus, 'dagbonus');
      return { ok: true, amount: set.daily_bonus };
    },

    // ---------- lobby ----------
    // Wat een Wega-tafel kost: pasgeld en hoeveel coins je minstens nodig hebt (één slechte hand)
    async quote(uid, a) {
      const set = await db.settings();
      const stake = set.wega_stakes.includes(Number(a.stake)) ? Number(a.stake) : set.wega_stakes[0];
      const pct = [10, 25, 50].includes(Number(a.passPct)) ? Number(a.passPct) : 25;
      const pass_fee = Math.max(1, Math.min(Math.floor(stake / 2), Math.round(stake * pct / 100)));
      return { ok: true, stake, passFee: pass_fee, need: needCoins({ stake, pass_fee }) };
    },
    async createTable(uid, a) {
      const p = await me(uid), set = await db.settings();
      if (!set.online_allowed) fail('Online spelen staat even uit.');
      const mode = a.mode === 'wega' ? 'wega' : 'klassiek';
      if (mode === 'wega' && !set.wega_enabled) fail('Wega di sen staat even uit.');
      const t = { name: cleanName(a.name).slice(0, 30) || `Tafel van ${p.name}`, host: uid, mode, bot_level: LEVELS.includes(a.level) ? a.level : 'normaal', seats: [{ kind: 'human', uid }, null, null, null], allow_watch: a.allowWatch !== false };
      if (mode === 'klassiek') t.target = [5, 10, 15, 20].includes(Number(a.target)) ? Number(a.target) : 10;
      else {
        t.stake = set.wega_stakes.includes(Number(a.stake)) ? Number(a.stake) : set.wega_stakes[0];
        const pct = [10, 25, 50].includes(Number(a.passPct)) ? Number(a.passPct) : 25;
        t.pass_fee = Math.max(1, Math.min(Math.floor(t.stake / 2), Math.round(t.stake * pct / 100)));
        t.claim_sec = set.wega_claim_secs.includes(Number(a.claimSec)) ? Number(a.claimSec) : set.wega_claim_secs[0];
        t.ready_all = a.readyAll !== false;
        if (p.coins < needCoins(t)) fail(`Je hebt minstens ${needCoins(t)} coins nodig aan deze tafel.`);
      }
      const id = await db.insertTable(t);
      return { ok: true, table: id };
    },
    async sit(uid, { table: id, seat }) {
      const p = await me(uid), t = await table(id), s = Number(seat);
      if (t.status !== 'open') fail('Deze tafel speelt al of is dicht.');
      if (!(s >= 0 && s < 4)) fail('Die plek bestaat niet.');
      if (t.seats[s] && !(t.seats[s].kind === 'human' && t.seats[s].uid === uid)) fail('Die plek is bezet.');
      if (t.mode === 'wega' && p.coins < needCoins(t)) fail(`Je hebt minstens ${needCoins(t)} coins nodig aan deze tafel.`);
      const seats = t.seats.map(x => (x && x.kind === 'human' && x.uid === uid ? null : x)); seats[s] = { kind: 'human', uid };
      await db.updateTable(id, { seats }, t.seats);
      return { ok: true };
    },
    async stand(uid, { table: id }) {
      const t = await table(id); if (t.status !== 'open') fail('Het spel is al begonnen; gebruik Verlaten.');
      const seats = t.seats.map(x => (x && x.kind === 'human' && x.uid === uid ? null : x));
      await db.updateTable(id, { seats }, t.seats);
      return { ok: true };
    },
    async setBot(uid, { table: id, seat, on }) {
      const t = await table(id), set = await db.settings();
      if (t.host !== uid) fail('Alleen de eigenaar van de tafel kan bots plaatsen.');
      if (t.status !== 'open') fail('Het spel is al begonnen.');
      if (on && !set.bots_allowed) fail('Bots staan even uit.');
      const s = Number(seat); if (!(s >= 0 && s < 4)) fail('Die plek bestaat niet.');
      if (t.seats[s] && t.seats[s].kind === 'human') fail('Daar zit een speler.');
      const used = t.seats.filter(x => x && x.kind === 'bot').map(x => x.name);
      const seats = t.seats.slice(); seats[s] = on ? { kind: 'bot', name: BOTN.find(n => !used.includes(n)) || 'Bot' } : null;
      await db.updateTable(id, { seats }, t.seats);
      return { ok: true };
    },
    async start(uid, { table: id }) {
      const t = await table(id), set = await db.settings();
      if (t.host !== uid) fail('Alleen de eigenaar kan het spel starten.');
      if (t.status !== 'open') fail('Het spel is al begonnen.');
      const humans = t.seats.filter(x => x && x.kind === 'human');
      if (!humans.length) fail('Er zit niemand aan tafel.');
      const keepEmpty = t.mode === 'wega' && humans.length >= 2;
      if (!keepEmpty && !set.bots_allowed && humans.length < 4) fail('Bots staan uit: er moeten 4 spelers zijn.');
      const players = await db.players(humans.map(x => x.uid));
      for (const x of humans) { const pl = players[x.uid]; if (!pl || pl.status === 'geband') fail('Een speler aan tafel heeft geen geldig account.'); if (t.mode === 'wega' && pl.coins < needCoins(t)) fail(`${pl.name} heeft te weinig coins voor deze tafel.`); }
      let bi = 0; const used = t.seats.filter(x => x && x.kind === 'bot').map(x => x.name), freeBot = () => { let n; do n = BOTN[bi++ % BOTN.length]; while (used.includes(n) && bi < 20); used.push(n); return n; };
      const seats = t.seats.map(x => x && x.kind === 'human' ? { kind: 'human', uid: x.uid, name: players[x.uid].name }
        : x && x.kind === 'bot' ? { kind: 'bot', name: x.name, level: t.bot_level }
        : keepEmpty ? null : { kind: 'bot', name: freeBot(), level: t.bot_level });
      const st = S.newGame(t, seats, now());
      const eff = S.effects(null, st);
      const rev = await save(id, 0, st, eff, { status: 'playing', seats: seats.map(x => !x ? null : x.kind === 'human' ? { kind: 'human', uid: x.uid } : { kind: 'bot', name: x.name }) });
      if (!rev) fail('Starten lukte niet. Probeer het nog eens.');
      return { ok: true };
    },

    // ---------- aan tafel ----------
    async act(uid, { table: id, act: a }) {
      await me(uid);
      const isAdm = a && a.type === 'choose' ? await db.isAdmin(uid) : false;
      return withGame(id, (st) => {
        const seat = S.seatOf(st, uid); if (seat < 0) fail('Je speelt niet mee aan deze tafel.');
        if (st.over) fail('Dit spel is afgelopen.');
        if (a && a.type === 'choose' && !isAdm) fail('Alleen voor beheerders.');
        const n = S.act(st, seat, a, now()); if (!n) return null;
        const eff = S.effects(st, n), patch = {};
        // daarna meteen wat al had moeten gebeuren (bijv. een bot die direct mag)
        const r = S.tick(n, now()); let fin = n;
        if (r) { fin = r.st; const e2 = S.allEffects(r.steps); eff.book.push(...e2.book); eff.stats.push(...e2.stats); }
        Object.assign(patch, tablePatch(fin));
        return { st: fin, eff, patch };
      });
    },
    // Beheerder: de verdeling van de lopende Wega-hand (alle handen en de stenen die over zijn), om tijdens het pakken
    // de stenen open te zien en te kiezen. Alleen tijdens het pakken; spelers zonder beheerdersrechten krijgen dit nooit.
    async peekDeal(uid, { table: id }) {
      if (!(await db.isAdmin(uid))) fail('Alleen voor beheerders.');
      const g = await db.game(id); if (!g || !g.secret) fail('Geen spel aan deze tafel.');
      const st = g.secret;
      if (st.mode !== 'wega' || st.phase !== 'claim' || st.callAt) fail('Alleen tijdens het pakken bij Wega di sen.');
      await db.adminLog(uid, 'stenen bekeken (pakken)', id, { hand: st.handNo });
      return { hand: st.handNo, dealt: st.dealt, closed: st.closed || [] };
    },
    // Iedereen aan tafel roept dit om de seconde aan: de server doet wat op tijd moet gebeuren (bots, timers).
    async tick(uid, { table: id }) {
      return withGame(id, (st) => {
        const r = S.tick(st, now()); if (!r) return null;
        return { st: r.st, eff: S.allEffects(r.steps), patch: tablePatch(r.st) };
      });
    },
    async leave(uid, { table: id }) {
      await me(uid);
      const t = await table(id);
      if (t.status === 'open') return H.stand(uid, { table: id });
      return withGame(id, (st) => {
        const seat = S.seatOf(st, uid); if (seat < 0) fail('Je speelt niet mee aan deze tafel.');
        if (st.mode === 'wega') {
          const n = Wega.leave(st, seat); if (!n) return null;
          return { st: n, eff: S.effects(st, n), patch: tablePatch(n) };
        }
        // Klassiek: je verliest de partij (telt als gespeeld), een bot neemt je plek over
        const n = JSON.parse(JSON.stringify(st)); n.seats[seat] = { kind: 'bot', level: 'normaal', name: `${BOTN[seat % BOTN.length]} (voor ${st.seats[seat].name})` };
        return { st: n, eff: { book: [], stats: [{ uid, games: 1, wins: 0, changas: 0, points: 0 }] }, patch: { seats: n.seats.map(x => !x ? null : x.kind === 'human' ? { kind: 'human', uid: x.uid } : { kind: 'bot', name: x.name }) } };
      });
    },
    async stop(uid, { table: id }) {
      const t = await table(id); if (t.host !== uid) fail('Alleen de eigenaar kan het spel stoppen.');
      if (t.status === 'open') { await db.updateTable(id, { status: 'closed', reason: 'gestopt' }); return { ok: true }; }
      return withGame(id, (st) => {
        const seat = S.seatOf(st, uid);
        let n;
        if (st.mode === 'wega') n = seat >= 0 ? Wega.stop(st, seat) : Wega.close(st, 'De eigenaar heeft het spel gestopt.');
        else n = seat >= 0 ? Game.stop(st, seat) : Game.close(st, 'De eigenaar heeft het spel gestopt.');
        if (!n) return null;
        return { st: n, eff: S.effects(st, n), patch: { status: 'closed', reason: 'gestopt' } };
      });
    },

    // ---------- avatar ----------
    // Je eigen avatar bewaren, zodat iedereen aan tafel hem ziet. Mag als beheerder, of als avatars voor iedereen aan staan.
    // Alleen bekende vormen: korte namen, ja/nee, getallen en lijstjes namen. Geen vrije tekst of links.
    async avatar(uid, { cfg }) {
      const p = await db.player(uid); if (!p) fail('Kies eerst je naam in de lobby.');
      const set = await db.settings();
      if (!set.avatars_for_all && !(await db.isAdmin(uid))) fail('Avatars staan nog niet aan voor iedereen.');
      const clean = cfg == null ? null : cleanAvatar(cfg);
      await db.setAvatar(uid, clean);
      return { ok: true, avatar: clean };
    },

    // ---------- meekijken ----------
    // Iedereen aan of bij een tafel meldt zich om de paar seconden. Terug: hoeveel (zichtbare) kijkers er zijn.
    // Een kijker mag alleen als de tafel kijkers toestaat, of als hij beheerder is. Alleen een beheerder mag onzichtbaar kijken.
    async watch(uid, { table: id, hidden }) {
      const t = await table(id);
      const seated = (t.seats || []).some(x => x && x.kind === 'human' && x.uid === uid);
      if (!seated && t.status !== 'closed') {
        const admin = await db.isAdmin(uid);
        if (!admin && t.allow_watch === false) fail('Aan deze tafel mag niemand meekijken.');
        await db.watchSeen(id, uid, !!hidden && admin, new Date(now()).toISOString());
      }
      return { ok: true, watchers: await db.watcherCount(id, new Date(now() - WATCH_MS).toISOString()) };
    },

    // ---------- beheer ----------
    async adminRole(uid, { player, admin }) {
      if (!(await db.isAdmin(uid))) fail('Alleen voor beheerders.');
      if (player === uid) fail('Je kunt je eigen beheerdersrechten niet veranderen.');
      if (!(await db.player(player))) fail('Die speler bestaat niet.');
      await db.setAdmin(player, !!admin);
      await db.adminLog(uid, admin ? 'beheerder gemaakt' : 'beheerder afgenomen', player);
      return { ok: true };
    },
    async adminClose(uid, { table: id }) {
      if (!(await db.isAdmin(uid))) fail('Alleen voor beheerders.');
      const t = await table(id);
      if (t.status === 'playing') {
        // een lopend spel: netjes afsluiten, de inleg van de lopende hand gaat terug
        const r = await withGame(id, (st) => {
          const n = st.mode === 'wega' ? Wega.close(st, 'Een beheerder heeft de tafel gesloten.') : Game.close(st, 'Een beheerder heeft de tafel gesloten.');
          if (!n) return null;
          return { st: n, eff: S.effects(st, n), patch: { status: 'closed', reason: 'beheer' } };
        }).catch(() => null);
        if (!r || !r.changed) await db.updateTable(id, { status: 'closed', reason: 'beheer' });
      } else if (t.status !== 'closed') await db.updateTable(id, { status: 'closed', reason: 'beheer' });
      await db.adminLog(uid, 'tafel sluiten', id);
      return { ok: true };
    },
    async adminSettings(uid, a) {
      if (!(await db.isAdmin(uid))) fail('Alleen voor beheerders.');
      const nums = (v, d) => { const x = (Array.isArray(v) ? v : String(v || '').split(/[,; ]+/)).map(Number).filter(n => n > 0 && n <= 100000); return x.length ? [...new Set(x)].sort((p, q) => p - q) : d; };
      const cur = await db.settings();
      const s = {
        registration_open: a.registration_open ?? cur.registration_open, online_allowed: a.online_allowed ?? cur.online_allowed,
        bots_allowed: a.bots_allowed ?? cur.bots_allowed, wega_enabled: a.wega_enabled ?? cur.wega_enabled,
        start_coins: Math.max(0, Math.min(100000, Number(a.start_coins ?? cur.start_coins) || 0)),
        daily_bonus: Math.max(0, Math.min(100000, Number(a.daily_bonus ?? cur.daily_bonus) || 0)),
        wega_stakes: nums(a.wega_stakes, cur.wega_stakes), wega_claim_secs: nums(a.wega_claim_secs, cur.wega_claim_secs).filter(n => n <= 30),
        avatars_for_all: a.avatars_for_all ?? cur.avatars_for_all ?? false,
      };
      await db.saveSettings(s, a.invite_code != null ? String(a.invite_code).trim().slice(0, 40) : null);
      await db.adminLog(uid, 'instellingen', null, s);
      return { ok: true };
    },
    async adminPlayer(uid, { player, status, coins }) {
      if (!(await db.isAdmin(uid))) fail('Alleen voor beheerders.');
      if (status) { if (!['actief', 'geband'].includes(status)) fail('Onbekende status.'); await db.setStatus(player, status); }
      if (coins) await db.book(player, Math.trunc(Number(coins)), 'beheer');
      await db.adminLog(uid, 'speler', player, { status, coins });
      return { ok: true };
    },

    // Tafels zonder activiteit gaan na 2 uur dicht (wordt bij elk lobby-bezoek even gedaan)
    async sweep() { const n = await db.closeIdle(new Date(now() - IDLE_MS).toISOString()); return { ok: true, closed: n }; },
  };
  return H;
}

// Wat er aan de tafel-rij moet veranderen na een spelstap (gesloten, of spelers die eruit gehaald zijn)
function tablePatch(st) {
  const p = {};
  if (st.over) { p.status = 'closed'; p.reason = /gestopt/.test(st.overText || '') ? 'gestopt' : 'te weinig'; }
  if (st.phase === 'gameEnd') p.status = 'done';
  p.seats = st.seats.map(x => !x ? null : x.kind === 'human' ? { kind: 'human', uid: x.uid } : { kind: 'bot', name: x.name });
  return p;
}
