// Game rules. The host owns the one true game state ("session"); everything else just displays it.
import { uid } from './util.js';
import { DEFAULT_SETTINGS } from './sample-game.js';

export const key = (r, c, i) => `${r}-${c}-${i}`;

export const TEAM_COLORS = [
  ['Red', '#e74c3c'], ['Blue', '#3b82f6'], ['Green', '#22c55e'], ['Yellow', '#eab308'],
  ['Purple', '#a855f7'], ['Orange', '#f97316'], ['Teal', '#14b8a6'], ['Pink', '#ec4899'],
];

export function newSession(game, code, mode, opts = {}) {
  const settings = migrateSettings({ ...DEFAULT_SETTINGS, ...(game.settings || {}) });
  const S = {
    v: 2, code, mode, gameId: game.id, title: game.title, settings,
    showTitle: opts.showTitle || game.title,   // name shown on the board / phones
    teamsMode: !!opts.teams,
    members: {},               // teams mode: deviceId -> {name, team, sound, connected}
    round: 0, used: {}, players: {}, order: [], control: null,
    phase: 'lobby',            // lobby | board | dd | clue | answer | final_cat | final_clue | final_reveal | end
    cur: null,                 // {r,c,i,value,cat}
    armed: false, armId: null, armAt: 0,
    buzzes: [],                // [{pid, rt, recv}] sorted = queue
    tried: [],                 // pids that answered wrong on this clue
    active: null,              // pid whose turn it is to answer
    ddPid: null, ddWager: null,
    timer: null,               // {kind, end, secs}
    history: [],               // score changes, for undo
    dd: placeDailyDoubles(game, settings),
    final: {},                 // pid -> {wager, text, drawing, result}
    finalOrder: [], finalIdx: -1, finalShow: null, // final reveal: 'answer' | 'wager'
    mediaTick: 0,
  };
  if (S.teamsMode) for (let i = 0; i < (opts.teamCount || 2); i++) addTeam(S);
  return S;
}

// ---------------- teams
// In teams mode the scoring units in S.players are the TEAMS; phones are "members" of a team.
export function addTeam(S, name) {
  const used = new Set(Object.values(S.players).map(p => p.color));
  const [cname, color] = TEAM_COLORS.find(([, c]) => !used.has(c)) || TEAM_COLORS[S.order.length % TEAM_COLORS.length];
  const pid = 'team-' + uid().slice(0, 6);
  S.players[pid] = { name: name || `Team ${cname}`, score: 0, connected: true, color, team: true };
  S.order.push(pid);
  if (!S.control) S.control = pid;
  return pid;
}
export function removeTeam(S, pid) {
  for (const m of Object.values(S.members)) if (m.team === pid) m.team = null;
  delete S.players[pid];
  S.order = S.order.filter(p => p !== pid);
  if (S.control === pid) S.control = S.order[0] || null;
  for (const m of Object.values(S.members)) if (!m.team) m.team = smallestTeam(S);
}
export function teamMembers(S, pid) {
  return Object.entries(S.members || {}).filter(([, m]) => m.team === pid).map(([did, m]) => ({ did, ...m }));
}
function smallestTeam(S) {
  let best = null, n = Infinity;
  for (const pid of S.order) { const k = teamMembers(S, pid).length; if (k < n) { n = k; best = pid; } }
  return best;
}
export function upsertMember(S, did, d) {
  if ((S.kicked || []).includes(did)) return;
  S.members ||= {};
  const m = S.members[did];
  if (!d) { if (m) m.connected = false; return; }
  if (!m) S.members[did] = { name: (d.name || 'Player').slice(0, 20), team: null, sound: d.sound || null, connected: d.connected !== false };
  else { m.name = (d.name || m.name).slice(0, 20); m.connected = d.connected !== false; if (d.sound) m.sound = d.sound; }
  const mm = S.members[did];
  // Players may pick/switch team themselves only in the lobby. After the game starts, only the host moves people.
  if (d.team && S.players[d.team] && S.phase === 'lobby') mm.team = d.team;
  if (!mm.team || !S.players[mm.team]) mm.team = smallestTeam(S);
}
export function removeMember(S, did) {
  delete S.members[did];
  (S.kicked ||= []).push(did);
}
/** Which scoring unit (player or team) a phone/device plays for. */
export const entityOf = (S, did) => S.teamsMode ? S.members?.[did]?.team || null : did;
/** Display name of the device that buzzed / answered. */
export const deviceName = (S, did) => S.teamsMode ? S.members?.[did]?.name : S.players[did]?.name;
export const soundOf = (S, did) => S.teamsMode ? S.members?.[did]?.sound : S.players[did]?.sound;

export function migrateSettings(st) {
  if ('finalOnlyPositive' in st) { st.finalLowAllowed = !st.finalOnlyPositive; delete st.finalOnlyPositive; }
  return st;
}

/** Highest Final Jeopardy wager allowed for a player. */
export function finalMaxWager(S, pid) {
  const score = S.players[pid]?.score || 0;
  return S.settings.finalLowAllowed ? Math.max(score, S.settings.finalMinWager || 0) : Math.max(0, score);
}

export function placeDailyDoubles(game, settings) {
  const dd = {}; // placed even if switched off, so the rule can be turned on mid-game
  game.rounds.forEach((round, r) => {
    const marked = [];
    round.categories.forEach((cat, c) => cat.clues.forEach((q, i) => q.dd && marked.push(key(r, c, i))));
    if (marked.length) { marked.forEach(k => dd[k] = true); return; }
    const n = settings.ddPerRound?.[r] ?? (r === 0 ? 1 : 2);
    const cells = [];
    round.categories.forEach((cat, c) => cat.clues.forEach((q, i) => { if (i > 0 || cat.clues.length === 1) cells.push([c, i]); }));
    const usedCats = new Set();
    for (let k = 0; k < n && cells.length; k++) {
      let pool = cells.filter(([c]) => !usedCats.has(c));
      if (!pool.length) pool = cells;
      const [c, i] = pool[Math.floor(Math.random() * pool.length)];
      cells.splice(cells.findIndex(x => x[0] === c && x[1] === i), 1);
      usedCats.add(c);
      dd[key(r, c, i)] = true;
    }
  });
  return dd;
}

export const clueAt = (game, cur) => cur && game.rounds[cur.r]?.categories[cur.c]?.clues[cur.i];

export function roundDone(game, S) {
  const round = game.rounds[S.round];
  if (!round) return true;
  return round.categories.every((cat, c) => cat.clues.every((_, i) => S.used[key(S.round, c, i)] || !hasContent(cat.clues[i])));
}
export function cluesLeft(game, S) {
  const round = game.rounds[S.round];
  if (!round || S.phase.startsWith('final') || S.phase === 'end') return 0;
  let n = 0;
  round.categories.forEach((cat, c) => cat.clues.forEach((q, i) => { if (!S.used[key(S.round, c, i)] && hasContent(q)) n++; }));
  return n;
}
export function hasContent(q) {
  return q && (q.prompt || []).some(b => (b.type === 'text' ? (b.text || '').trim() : true));
}

export function sortedPlayers(S) {
  return S.order.filter(p => S.players[p]).map(p => ({ pid: p, ...S.players[p] }));
}

function setScore(S, pid, after, reason) {
  const p = S.players[pid];
  if (!p) return;
  if (!S.settings.negativeScores && after < 0) after = 0;
  S.history.push({ pid, before: p.score, after, reason, t: Date.now() });
  if (S.history.length > 200) S.history.shift();
  p.score = after;
}
export const addScore = (S, pid, delta, reason) => setScore(S, pid, (S.players[pid]?.score || 0) + delta, reason);
export const overrideScore = (S, pid, value) => setScore(S, pid, Math.round(+value || 0), 'manual');

export function undo(S) {
  const h = S.history.pop();
  if (h && S.players[h.pid]) S.players[h.pid].score = h.before;
  return h;
}

// ---------------- players
export function upsertPlayer(S, pid, d) {
  if ((S.kicked || []).includes(pid)) return;
  if (!d) { if (S.players[pid]) S.players[pid].connected = false; return; }
  const p = S.players[pid];
  if (p) { p.name = (d.name || p.name).slice(0, 20); p.connected = d.connected !== false; if (d.sound) p.sound = d.sound; }
  else {
    S.players[pid] = { name: (d.name || 'Player').slice(0, 20), score: 0, connected: d.connected !== false, sound: d.sound || null };
    S.order.push(pid);
    if (!S.control) S.control = pid;
  }
}
export function removePlayer(S, pid) {
  delete S.players[pid];
  (S.kicked ||= []).push(pid);
  S.order = S.order.filter(p => p !== pid);
  if (S.control === pid) S.control = S.order[0] || null;
}
export function addLocalPlayer(S, name) {
  const pid = 'local-' + uid().slice(0, 6);
  upsertPlayer(S, pid, { name, connected: true });
  S.players[pid].local = true;
  return pid;
}

// ---------------- clue flow
function resetBuzz(S) {
  S.armed = false; S.armId = null; S.buzzes = []; S.tried = []; S.active = null; S.timer = null;
}

export function startPlaying(S) { if (S.phase === 'lobby') S.phase = 'board'; }

export function openClue(game, S, r, c, i) {
  const q = game.rounds[r]?.categories[c]?.clues[i];
  if (!q || S.used[key(r, c, i)]) return;
  resetBuzz(S);
  S.cur = { r, c, i, value: q.value, cat: game.rounds[r].categories[c].name };
  S.ddPid = null; S.ddWager = null;
  S.mediaTick++;
  if (S.dd[key(r, c, i)] && S.settings.dailyDoubles) {
    S.phase = 'dd';
    S.ddPid = S.control && S.players[S.control] ? S.control : S.order[0] || null;
  } else S.phase = 'clue';
}

export function ddMaxWager(game, S, pid) {
  const round = game.rounds[S.round];
  const top = Math.max(...round.categories.flatMap(c => c.clues.map(q => q.value || 0)), 0);
  return Math.max(S.players[pid]?.score || 0, top);
}

export function startDailyDouble(S, pid, wager) {
  S.ddPid = pid; S.ddWager = Math.max(0, Math.round(+wager || 0));
  S.phase = 'clue'; S.active = pid;
  S.mediaTick++;
  startTimer(S, 'answer', S.settings.answerSeconds * 2);
}

function startTimer(S, kind, secs) {
  S.timer = secs > 0 ? { kind, secs, end: Date.now() + secs * 1000 } : null;
}

export function arm(S) {
  if (S.phase !== 'clue' || S.ddPid) return;
  S.armed = true; S.armId = uid().slice(0, 8); S.armAt = Date.now();
  S.buzzes = []; S.active = null; S.firstRecv = 0;
  startTimer(S, 'buzz', S.settings.buzzSeconds);
}
export function disarm(S) { S.armed = false; if (S.timer?.kind === 'buzz') S.timer = null; }

/** Returns true if the queue changed. */
export function receiveBuzz(S, pid, d, by = pid) {
  if (!pid || !S.armed || !d || d.armId !== S.armId || !S.players[pid]) return false;
  if (S.buzzes.some(b => b.pid === pid) || S.tried.includes(pid)) return false;
  const recv = Date.now();
  const W = S.settings.fairnessMs;
  const classic = S.settings.buzzMode !== 'queue';
  if (!S.buzzes.length) S.firstRecv = recv;
  const inWindow = recv - (S.firstRecv || recv) <= W;
  // Classic (TV) rules: only the fastest buzz counts; others are ignored once the fairness window closes.
  if (classic && !inWindow) return false;
  const entry = { pid, by, rt: Math.max(0, Math.round(+d.rt || 0)), recv };
  // Fair ordering: buzzes inside the fairness window are sorted by reaction time, not arrival time.
  if (inWindow) {
    const windowed = S.buzzes.filter(b => b.recv - S.firstRecv <= W);
    const rest = S.buzzes.filter(b => b.recv - S.firstRecv > W);
    S.buzzes = [...windowed, entry].sort((a, b) => a.rt - b.rt).concat(rest);
  } else S.buzzes.push(entry);
  updateActive(S);
  return true;
}

/** Classic mode: called by the host when the fairness window after the first buzz has passed. */
export function closeBuzzWindow(S) {
  if (S.settings.buzzMode === 'queue' || !S.armed || !S.buzzes.length) return false;
  S.armed = false;
  S.buzzes = S.buzzes.filter(b => b.pid === S.active);
  if (S.timer?.kind === 'buzz') S.timer = null;
  return true;
}

function updateActive(S) {
  const before = S.active;
  const next = S.buzzes.find(b => !S.tried.includes(b.pid));
  S.active = next ? next.pid : null;
  if (S.active && S.active !== before) startTimer(S, 'answer', S.settings.answerSeconds);
  if (!S.active && S.timer?.kind === 'answer') S.timer = null;
}

export function judge(S, correct) {
  const pid = S.ddPid || S.active;
  if (S.phase !== 'clue' || !pid) return;
  const amount = S.ddPid ? S.ddWager : S.cur.value;
  addScore(S, pid, correct ? amount : -amount, `${correct ? 'correct' : 'wrong'} ${S.cur.cat} ${S.cur.value}`);
  if (correct) { S.control = pid; reveal(S); return; }
  if (S.ddPid) { reveal(S); return; }
  S.tried.push(pid);
  const left = S.order.filter(p => S.players[p] && !S.tried.includes(p));
  if (!S.settings.rebound || !left.length) { reveal(S); return; }
  if (S.settings.buzzMode === 'queue') {
    updateActive(S);
    if (!S.active && S.armed && S.settings.buzzSeconds) startTimer(S, 'buzz', S.settings.buzzSeconds);
  } else {
    // Classic: buzzers re-open straight away for everyone who hasn't tried yet.
    S.active = null;
    arm(S);
  }
}

export function reveal(S) {
  if (!S.cur) return;
  S.phase = 'answer'; S.armed = false; S.timer = null; S.active = null;
}

export function backToBoard(S) {
  if (S.cur) S.used[key(S.cur.r, S.cur.c, S.cur.i)] = true;
  resetBuzz(S);
  S.cur = null; S.ddPid = null; S.ddWager = null;
  S.phase = 'board';
}

/** Close the clue WITHOUT marking it played (e.g. opened by mistake). Score changes stay. */
export function putBack(S) {
  resetBuzz(S);
  S.cur = null; S.ddPid = null; S.ddWager = null;
  S.phase = 'board';
}
export function unplay(S, r, c, i) { delete S.used[key(r, c, i)]; }

export function setRound(game, S, r) {
  backToBoard(S);
  S.round = Math.max(0, Math.min(r, game.rounds.length - 1));
  if (S.settings.lowestPicksNextRound && r > 0) {
    const ps = sortedPlayers(S);
    if (ps.length) S.control = ps.reduce((a, b) => (b.score < a.score ? b : a)).pid;
  }
}

// ---------------- Final Jeopardy
export function startFinal(S) {
  backToBoard(S);
  S.phase = 'final_cat';
  S.final = {};
  for (const p of sortedPlayers(S)) {
    if (S.settings.finalLowAllowed || p.score > 0) S.final[p.pid] = { wager: null, text: '', drawing: null, result: null, by: null, t: 0 };
  }
}
export function receiveFinal(S, pid, d, by = pid) {
  const f = S.final[pid];
  if (!f || !d) return false;
  let changed = false;
  // Several phones (team members) can write; only accept answers newer than what we have.
  const newer = !(d.t && f.t && d.t <= f.t);
  if (S.phase === 'final_cat' && d.wager != null && f.wager == null) {
    f.wager = Math.max(0, Math.min(Math.round(+d.wager || 0), finalMaxWager(S, pid)));
    f.wagerBy = by;
    changed = true;
  }
  // Answers are locked once the Final timer has run out (with a little grace for slow connections).
  if (S.phase === 'final_clue' && newer && (d.text || d.drawing) && !(S.timer?.kind === 'final' && Date.now() > S.timer.end + 1500)) {
    const text = String(d.text || '').slice(0, 300), drawing = d.drawing || null;
    if (text !== f.text || drawing !== f.drawing) { f.text = text; f.drawing = drawing; f.by = by; f.t = d.t || Date.now(); changed = true; }
  }
  return changed;
}
export function showFinalClue(S) {
  for (const f of Object.values(S.final)) if (f.wager == null) f.wager = 0;
  S.phase = 'final_clue'; S.mediaTick++;
  startTimer(S, 'final', S.settings.finalSeconds);
}
export function startFinalReveal(S) {
  S.phase = 'final_reveal'; S.timer = null;
  S.finalOrder = Object.keys(S.final).sort((a, b) => (S.players[a]?.score || 0) - (S.players[b]?.score || 0));
  S.finalIdx = 0; S.finalShow = 'answer';
  if (!S.finalOrder.length) S.phase = 'end';
}
export function judgeFinal(S, correct) {
  const pid = S.finalOrder[S.finalIdx];
  const f = S.final[pid];
  if (!f || f.result) return;
  f.result = correct ? 'correct' : 'wrong';
  addScore(S, pid, correct ? f.wager : -f.wager, 'final');
  S.finalShow = 'wager';
}
export function nextFinal(S) {
  if (S.finalIdx < S.finalOrder.length - 1) { S.finalIdx++; S.finalShow = 'answer'; }
  else S.phase = 'end';
}

// ---------------- what players see (no answers, no drawings of others until revealed)
export function publicState(S, game) {
  const pub = {
    phase: S.phase, title: S.showTitle || S.title, code: S.code,
    teamsMode: !!S.teamsMode,
    members: S.teamsMode ? Object.fromEntries(Object.entries(S.members || {}).map(([did, m]) => [did, { name: m.name, team: m.team }])) : null,
    queueBy: S.buzzes.map(b => b.by || b.pid),
    cur: S.cur ? { value: S.cur.value, cat: S.cur.cat } : null,
    armed: S.armed, armId: S.armId,
    queue: S.buzzes.map(b => b.pid), tried: S.tried, active: S.active,
    players: Object.fromEntries(sortedPlayers(S).filter(p => !p.local).map(p => [p.pid, { name: p.name, score: p.score, connected: p.connected }])),
    allScores: sortedPlayers(S).map(p => ({ pid: p.pid, name: p.name, score: p.score, color: p.color || null })),
    control: S.control, ddPid: S.ddPid,
    settings: { lockoutMs: S.settings.lockoutMs, currency: S.settings.currency, buzzMode: S.settings.buzzMode || 'classic', buzzSoundOn: S.settings.buzzSoundOn || 'both' },
    roundName: game?.rounds[S.round]?.name || '',
  };
  if (S.phase.startsWith('final') || S.phase === 'end') {
    pub.finalCat = game?.final?.category || '';
    pub.final = Object.fromEntries(Object.entries(S.final).map(([pid, f]) => [pid, {
      wagered: f.wager != null, wager: f.wager, answered: !!(f.text || f.drawing), result: f.result, max: finalMaxWager(S, pid),
      by: f.by || null, wagerBy: f.wagerBy || null,
    }]));
    pub.finalEnd = S.timer?.kind === 'final' ? S.timer.end : null;
  }
  return pub;
}
