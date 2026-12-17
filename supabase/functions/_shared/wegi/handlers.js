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
// beperkingen per speler (ook tijdelijk bannen). Een moderator mag hoogstens 7 dagen.
const KINDS = ['ban', 'chat', 'emotes', 'slam', 'mega', 'glide', 'create', 'coins', 'watch', 'avatar'];
const FX = ['slam', 'mega', 'glide'];
// welke effecten staan voor iedereen uit (de instelling <fx>_enabled)
const fxOffSet = set => new Set(FX.filter(f => set[f + '_enabled'] === false));
const MOD_MAX_H = 7 * 24;
// wat je aan tafel kunt zeggen: dezelfde lijst als op de 3D-tafel. Langer dan 3 tekens = een praatje (chat), anders een emoji.
const EMOTES = ['😂', '🤣', '🔥', '😎', '😤', '😡', '👏', '🙏', '💪', '🎉', '😱', '🤯', '😭', '😴', '🤫', '🙈', 'Bon hunga!', 'Kapot!', 'Pas pas!', 'Hala!'];
const iso = ms => new Date(ms).toISOString();
// Het uiterlijk van een tafel: alleen waarden uit deze lijsten (dezelfde als op de 3D-tafel). 'eigen' plaatje en
// eigen 360°-foto's staan alleen op het apparaat van de beheerder en horen hier dus niet bij.
const LOOKS = {
  model: ['klassiek', 'cafe', 'pro', 'lounge', 'steiger', 'marmer'],
  table: ['walnoot', 'eiken', 'mahonie', 'ebben', 'groen', 'blauw', 'rood', 'zwartvilt', 'steiger', 'marmerwit', 'marmerzwart', 'marmergroen'],
  tile: ['ivoor', 'wit', 'zwart', 'marmer'],
  back: ['w-groen', 'w-rood', 'w-blauw', 'w-zwart', 'curacao', 'palm', 'marmer', 'hout'],
  mood: ['avond', 'dag', 'nacht'],
};
const cleanLook = l => { const o = {}; if (l && typeof l === 'object') for (const k of Object.keys(LOOKS)) if (LOOKS[k].includes(l[k])) o[k] = l[k]; return o; };
const untilTxt = r => r.until ? ' tot ' + new Date(r.until).toLocaleString('nl-NL', { timeZone: 'Europe/Amsterdam', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const blocked = (rs, kind, msg) => { const r = (rs || []).find(x => x.kind === kind); if (r) fail(msg + untilTxt(r) + '.' + (r.reason ? ' Reden: ' + r.reason : '')); };
// een effect staat uit: die zetten worden gewoon neergelegd (ook bij bots)
const stripFx = (st, off) => { (st.moves || []).forEach(m => { if (m && m.fx && off.has(m.fx)) delete m.fx; }); return st; };
const cleanName = n => String(n || '').trim().replace(/\s+/g, ' ');
const needCoins = t => Wega.worstHand(t.stake || 10, t.pass_fee || 1, 4);

export function makeHandlers(db, now = () => Date.now()) {
  async function me(uid, { mustExist = true } = {}) {
    const p = await db.player(uid);
    if (mustExist && !p) fail('Maak eerst een account.');
    if (p && p.status === 'geband') fail('Je account is geblokkeerd.');
    if (p) { p._rs = await db.restrictions(uid, iso(now())); blocked(p._rs, 'ban', 'Je account is geblokkeerd'); }
    return p;
  }
  // onderhoud: alleen beheerders kunnen dan nieuwe dingen doen (lopende spellen spelen gewoon door)
  async function notMaint(uid, set) { if (set.maintenance && !(await db.isAdmin(uid))) fail('Even onderhoud, we zijn zo terug.'); }
  async function staff(uid) { const r = await db.roles(uid); if (!r.admin && !r.mod) fail('Alleen voor beheerders en moderators.'); return r; }
  const lastEmote = new Map();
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
      await notMaint(uid, set);
      if (!set.online_allowed) fail('Online spelen staat even uit.');
      blocked(p._rs, 'create', 'Je mag even geen tafels maken');
      const mode = a.mode === 'wega' ? 'wega' : 'klassiek';
      if (mode === 'wega' && !set.wega_enabled) fail('Wega di sen staat even uit.');
      if (mode === 'wega') blocked(p._rs, 'coins', 'Je mag even niet om coins spelen');
      const t = { name: cleanName(a.name).slice(0, 30) || `Tafel van ${p.name}`, host: uid, mode, bot_level: LEVELS.includes(a.level) ? a.level : 'normaal', look: cleanLook(a.look), seats: [{ kind: 'human', uid }, null, null, null], allow_watch: a.allowWatch !== false };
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
      await notMaint(uid, await db.settings());
      if (t.status !== 'open') fail('Deze tafel speelt al of is dicht.');
      if (t.mode === 'wega') blocked(p._rs, 'coins', 'Je mag even niet om coins spelen');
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
      await notMaint(uid, set);
      if (t.status !== 'open') fail('Het spel is al begonnen.');
      const humans = t.seats.filter(x => x && x.kind === 'human');
      if (!humans.length) fail('Er zit niemand aan tafel.');
      const keepEmpty = t.mode === 'wega' && humans.length >= 2;
      if (!keepEmpty && !set.bots_allowed && humans.length < 4) fail('Bots staan uit: er moeten 4 spelers zijn.');
      const players = await db.players(humans.map(x => x.uid));
      for (const x of humans) {
        const pl = players[x.uid]; if (!pl || pl.status === 'geband') fail('Een speler aan tafel heeft geen geldig account.');
        const rs = await db.restrictions(x.uid, iso(now()));
        if (rs.some(r => r.kind === 'ban')) fail(`${pl.name} is geblokkeerd en kan niet meespelen.`);
        if (t.mode === 'wega' && rs.some(r => r.kind === 'coins')) fail(`${pl.name} mag even niet om coins spelen.`); if (t.mode === 'wega' && pl.coins < needCoins(t)) fail(`${pl.name} heeft te weinig coins voor deze tafel.`); }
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
      const p = await me(uid), set = await db.settings();
      const fxOff = fxOffSet(set);
      if (a && a.fx && (fxOff.has(a.fx) || p._rs.some(r => r.kind === a.fx))) a = { ...a, fx: undefined };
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
        if (fxOff.size) stripFx(fin, fxOff);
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
      const fxOff = fxOffSet(await db.settings());
      return withGame(id, (st) => {
        const r = S.tick(st, now()); if (!r) return null;
        if (fxOff.size) stripFx(r.st, fxOff);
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
      if (p.status === 'geband') fail('Je account is geblokkeerd.');
      const rs = await db.restrictions(uid, iso(now()));
      blocked(rs, 'ban', 'Je account is geblokkeerd'); blocked(rs, 'avatar', 'Je mag je avatar even niet aanpassen');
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
        const r = await db.roles(uid), admin = r.admin;
        if (!r.admin && !r.mod) {
          const set = await db.settings();
          await notMaint(uid, set);
          if (set.watch_enabled === false) fail('Meekijken staat even uit.');
          if (t.allow_watch === false) fail('Aan deze tafel mag niemand meekijken.');
          const rs = await db.restrictions(uid, iso(now()));
          blocked(rs, 'ban', 'Je account is geblokkeerd'); blocked(rs, 'watch', 'Je mag even niet meekijken');
        }
        await db.watchSeen(id, uid, !!hidden && admin, new Date(now()).toISOString());
      }
      return { ok: true, watchers: await db.watcherCount(id, new Date(now() - WATCH_MS).toISOString()) };
    },

    // ---------- emotes en praatjes aan tafel ----------
    // Alleen wie aan tafel zit, alleen iets uit de vaste lijst, niet te snel achter elkaar. De server schrijft het weg; iedereen
    // die de tafel mag zien, krijgt het live binnen.
    async emote(uid, { table: id, text }) {
      const p = await me(uid), set = await db.settings();
      const t = await table(id), seat = seatIx(t, uid);
      if (seat < 0 || t.status === 'closed') fail('Je zit niet aan deze tafel.');
      const e = String(text || '');
      if (!EMOTES.includes(e)) fail('Dat kun je hier niet zeggen.');
      if (e.length > 3) { if (set.chat_enabled === false) fail('De chat staat even uit.'); blocked(p._rs, 'chat', 'Je mag even niet chatten'); }
      else { if (set.emotes_enabled === false) fail('Emotes staan even uit.'); blocked(p._rs, 'emotes', 'Je mag even geen emotes sturen'); }
      const last = lastEmote.get(uid) || 0; if (now() - last < 1000) fail('Even rustig aan.');
      lastEmote.set(uid, now());
      await db.chat(id, seat, e, iso(now()), iso(now() - 3600e3));
      return { ok: true };
    },

    // ---------- moderatie (beheerders en moderators) ----------
    // Een beperking zetten: kind uit KINDS, hours leeg = altijd (alleen beheerders), reden die de speler te zien krijgt.
    // Niemand kan een beheerder beperken; een moderator ook geen andere moderator, en hoogstens 7 dagen.
    async modRestrict(uid, { player, kind, kinds, hours, reason }) {
      const r = await staff(uid);
      if (player === uid) fail('Je kunt jezelf niet beperken.');
      if (!(await db.player(player))) fail('Die speler bestaat niet.');
      const tr = await db.roles(player);
      if (tr.admin) fail('Een beheerder kun je niet beperken.');
      if (tr.mod && !r.admin) fail('Een andere moderator kun je niet beperken.');
      const list = [...new Set(Array.isArray(kinds) ? kinds : kind ? [kind] : [])];
      if (!list.length) fail('Kies minstens één beperking.');
      if (list.some(k => !KINDS.includes(k))) fail('Onbekende beperking.');
      const h = hours == null || hours === '' || hours === 'altijd' ? null : Number(hours);
      if (h !== null && !(h > 0 && h <= 24 * 366)) fail('Ongeldige duur.');
      if (!r.admin && (h === null || h > MOD_MAX_H)) fail('Een moderator kan hoogstens 7 dagen beperken.');
      const why = String(reason || '').trim().replace(/\s+/g, ' ').slice(0, 200) || null;
      const until = h === null ? null : iso(now() + h * 3600e3);
      const ids = [];
      for (const k of list) {
        ids.push(await db.addRestriction({ user_id: player, kind: k, until, reason: why, created_by: uid }));
        await db.adminLog(uid, 'beperking', player, { kind: k, until, reason: why });
      }
      return { ok: true, id: ids[0], ids };
    },
    // Een beperking opheffen. Wat een beheerder zette, kan alleen een beheerder opheffen.
    async modLift(uid, { id }) {
      const r = await staff(uid);
      const x = await db.restriction(Number(id)); if (!x) fail('Die beperking bestaat niet.');
      if (x.lifted_at) return { ok: true };
      if (!r.admin && x.created_by && (await db.roles(x.created_by)).admin) fail('Deze beperking is door een beheerder gezet; alleen een beheerder kan hem opheffen.');
      await db.liftRestriction(x.id, uid, iso(now()));
      await db.adminLog(uid, 'beperking opgeheven', x.user_id, { kind: x.kind });
      return { ok: true };
    },
    // Een speler van tafel halen. Klassiek: een bot neemt zijn plek over. Wega: geen boete; tijdens een hand blijft zijn
    // inleg in de pot en gaat de pot naar de anderen; zijn plek wordt leeg. Een beheerder haal je als moderator niet weg.
    async modKick(uid, { table: id, player }) {
      const r = await staff(uid);
      if (player === uid) fail('Gebruik Verlaten om zelf weg te gaan.');
      if (!r.admin && (await db.roles(player)).admin) fail('Een beheerder kun je niet van tafel halen.');
      const t = await table(id);
      if (seatIx(t, player) < 0) fail('Die speler zit niet aan deze tafel.');
      if (t.status === 'open') {
        await db.updateTable(id, { seats: t.seats.map(x => (x && x.kind === 'human' && x.uid === player ? null : x)) }, t.seats);
      } else if (t.status === 'playing') {
        await withGame(id, (st) => {
          const seat = S.seatOf(st, player); if (seat < 0) return null;
          const nm = st.seats[seat].name, text = `${nm} is door het beheer van tafel gehaald.`;
          if (st.mode === 'wega') { const n = Wega.kick(st, seat, text); if (!n) return null; return { st: n, eff: S.effects(st, n), patch: tablePatch(n) }; }
          const n = JSON.parse(JSON.stringify(st));
          n.seats[seat] = { kind: 'bot', level: 'normaal', name: `${BOTN[seat % BOTN.length]} (voor ${nm})` };
          n.log = [text].concat(n.log || []).slice(0, 6);
          return { st: n, eff: { book: [], stats: [] }, patch: tablePatch(n) };
        });
      } else fail('Deze tafel is al dicht.');
      await db.adminLog(uid, 'van tafel gehaald', player, { table: id });
      return { ok: true };
    },

    // ---------- beheer ----------
    // Rol geven: 'user' (speler), 'moderator' of 'admin'. Alleen beheerders; je eigen rol verander je niet.
    async adminRole(uid, { player, admin, role }) {
      if (!(await db.isAdmin(uid))) fail('Alleen voor beheerders.');
      if (player === uid) fail('Je kunt je eigen rol niet veranderen.');
      if (!(await db.player(player))) fail('Die speler bestaat niet.');
      const ro = role || (admin ? 'admin' : 'user');
      if (!['user', 'moderator', 'admin'].includes(ro)) fail('Onbekende rol.');
      await db.setRole(player, ro);
      await db.adminLog(uid, ro === 'admin' ? 'beheerder gemaakt' : ro === 'moderator' ? 'moderator gemaakt' : 'gewone speler gemaakt', player);
      return { ok: true };
    },
    async adminClose(uid, { table: id }) {
      await staff(uid);   // ook moderators mogen een tafel sluiten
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
        chat_enabled: a.chat_enabled ?? cur.chat_enabled ?? true, emotes_enabled: a.emotes_enabled ?? cur.emotes_enabled ?? true,
        slam_enabled: a.slam_enabled ?? cur.slam_enabled ?? true, mega_enabled: a.mega_enabled ?? cur.mega_enabled ?? true, glide_enabled: a.glide_enabled ?? cur.glide_enabled ?? true, watch_enabled: a.watch_enabled ?? cur.watch_enabled ?? true,
        maintenance: a.maintenance ?? cur.maintenance ?? false,
      };
      for (const k of ['registration_open', 'online_allowed', 'bots_allowed', 'wega_enabled', 'avatars_for_all', 'chat_enabled', 'emotes_enabled', 'slam_enabled', 'mega_enabled', 'glide_enabled', 'watch_enabled', 'maintenance']) s[k] = !!s[k];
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
