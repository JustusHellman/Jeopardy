// Networking between host and players.
//  - "online": Firebase Realtime Database (works across networks / over Discord)
//  - "local":  BroadcastChannel between tabs in the same browser (for testing, no setup)
//
// Room layout (both modes):
//   rooms/CODE/public          host -> everyone   (scores, phase, buzz queue…)
//   rooms/CODE/players/PID     player -> host     ({name, connected})
//   rooms/CODE/buzz/PID        player -> host     ({armId, rt})  rt = reaction time in ms
//   rooms/CODE/final/PID       player -> host     ({wager, text, drawing})

export const firebaseConfigured = () => !!(window.JEOPARDY_FIREBASE_CONFIG && window.JEOPARDY_FIREBASE_CONFIG.databaseURL);

let fbp = null;
function firebase() {
  return fbp ||= (async () => {
    const F = await import('./vendor/firebase.js');
    const app = F.initializeApp(window.JEOPARDY_FIREBASE_CONFIG);
    await F.signInAnonymously(F.getAuth(app));
    return { F, db: F.getDatabase(app) };
  })().catch(e => { fbp = null; throw e; });
}

// Firebase rejects `undefined`; JSON round-trip cleans that up.
const clean = o => JSON.parse(JSON.stringify(o ?? null));

// ---------------------------------------------------------------- HOST
/** handlers: { player(pid, data|null), buzz(pid, data), final(pid, data), status(text) } */
export async function hostConnect(mode, code, H) {
  return mode === 'online' ? fbHost(code, H) : localHost(code, H);
}

function localHost(code, H) {
  const ch = new BroadcastChannel('jeop-room-' + code);
  let last = null;
  ch.onmessage = ({ data: m }) => {
    if (m.t === 'hello') last && ch.postMessage({ t: 'public', s: last });
    else if (m.t === 'player') H.player(m.pid, m.d);
    else if (m.t === 'buzz') H.buzz(m.pid, m.d);
    else if (m.t === 'final') H.final(m.pid, m.d);
  };
  ch.postMessage({ t: 'hosthello' });
  H.status?.('Test mode (this browser only)');
  return {
    publish(s) { last = clean(s); ch.postMessage({ t: 'public', s: last }); },
    clearBuzz() {}, clearFinal() {},
    async destroy() { ch.postMessage({ t: 'public', s: { phase: 'closed' } }); ch.close(); },
    close() { ch.close(); },
  };
}

async function fbHost(code, H) {
  H.status?.('Connecting to Firebase…');
  const { F, db } = await firebase();
  const r = p => F.ref(db, `rooms/${code}${p ? '/' + p : ''}`);
  await F.update(r('meta'), { created: F.serverTimestamp(), alive: F.serverTimestamp() });
  let known = new Set();
  const unsubs = [
    F.onValue(r('players'), snap => {
      const v = snap.val() || {};
      for (const [pid, d] of Object.entries(v)) H.player(pid, d);
      for (const pid of known) if (!v[pid]) H.player(pid, null);
      known = new Set(Object.keys(v));
    }),
    F.onValue(r('buzz'), snap => { for (const [pid, d] of Object.entries(snap.val() || {})) H.buzz(pid, d); }),
    F.onValue(r('final'), snap => { for (const [pid, d] of Object.entries(snap.val() || {})) H.final(pid, d); }),
    F.onValue(F.ref(db, '.info/connected'), s => H.status?.(s.val() ? 'Online' : 'Reconnecting…')),
  ];
  let pending = null, busy = false;
  const flush = async () => {
    if (busy || !pending) return;
    busy = true; const s = pending; pending = null;
    try { await F.set(r('public'), s); } catch (e) { console.error(e); H.status?.('Firebase error: ' + e.message); }
    busy = false; flush();
  };
  return {
    publish(s) { pending = clean(s); flush(); },
    clearBuzz() { F.remove(r('buzz')); },
    clearFinal() { F.remove(r('final')); },
    async destroy() { unsubs.forEach(u => u()); await F.remove(r('')); },
    close() { unsubs.forEach(u => u()); },
  };
}

// ---------------------------------------------------------------- PLAYER
/** handlers: { public(state), status(text) } */
export async function playerConnect(mode, code, pid, H) {
  return mode === 'online' ? fbPlayer(code, pid, H) : localPlayer(code, pid, H);
}

function localPlayer(code, pid, H) {
  const ch = new BroadcastChannel('jeop-room-' + code);
  let me = null, fin = null;
  const post = m => ch.postMessage(m);
  ch.onmessage = ({ data: m }) => {
    if (m.t === 'public') H.public(m.s);
    else if (m.t === 'hosthello') { me && post({ t: 'player', pid, d: me }); fin && post({ t: 'final', pid, d: fin }); }
  };
  post({ t: 'hello' });
  addEventListener('pagehide', () => me && post({ t: 'player', pid, d: { ...me, connected: false } }));
  H.status?.('Test mode');
  return {
    join(d) { me = { ...d, connected: true }; post({ t: 'player', pid, d: me }); },
    buzz(d) { post({ t: 'buzz', pid, d }); },
    final(d) { fin = clean(d); post({ t: 'final', pid, d: fin }); },
    leave() { post({ t: 'player', pid, d: null }); ch.close(); },
  };
}

async function fbPlayer(code, pid, H) {
  H.status?.('Connecting…');
  const { F, db } = await firebase();
  const r = p => F.ref(db, `rooms/${code}/${p}`);
  const meta = await F.get(r('meta'));
  if (!meta.exists()) throw new Error(`No game with room code ${code}.`);
  F.onValue(r('public'), s => H.public(s.val()));
  F.onValue(F.ref(db, '.info/connected'), s => H.status?.(s.val() ? 'Online' : 'Reconnecting…'));
  let me = null;
  return {
    async join(d) {
      me = { ...d, connected: true };
      await F.update(r('players/' + pid), me);
      F.onDisconnect(r('players/' + pid)).update({ connected: false });
      // re-mark as connected after a reconnect
      F.onValue(F.ref(db, '.info/connected'), s => s.val() && me && F.update(r('players/' + pid), { connected: true }));
    },
    buzz(d) { F.set(r('buzz/' + pid), clean(d)); },
    final(d) { F.set(r('final/' + pid), clean(d)); },
    leave() { F.remove(r('players/' + pid)); },
  };
}
