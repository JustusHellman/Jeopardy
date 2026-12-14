// Local storage of games and media (pictures/sound/video) in the browser's IndexedDB.
// Nothing here goes online: media is only ever played on the host computer.
import { uid } from './util.js';

const DB_NAME = 'jeopardy-party';
let dbp = null;

function open() {
  return dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('games', { keyPath: 'id' });
      d.createObjectStore('media');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function run(store, mode, fn) {
  const d = await open();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => res(req && req.result);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}

export async function listGames() {
  const all = await run('games', 'readonly', s => s.getAll());
  return (all || []).sort((a, b) => (b.updated || 0) - (a.updated || 0));
}
export const getGame = id => run('games', 'readonly', s => s.get(id));
export async function saveGame(game) {
  game.updated = Date.now();
  await run('games', 'readwrite', s => s.put(game));
  try { new BroadcastChannel('jeop-games').postMessage({ id: game.id, updated: game.updated }); } catch {}
  return game;
}
export async function deleteGame(id) {
  await run('games', 'readwrite', s => s.delete(id));
  await gcMedia();
}

export async function putMedia(blob, id = uid()) {
  await run('media', 'readwrite', s => s.put(blob, id));
  return id;
}
export const getMedia = id => run('media', 'readonly', s => s.get(id));

const urlCache = new Map();
export async function mediaURL(id) {
  if (!id) return null;
  if (urlCache.has(id)) return urlCache.get(id);
  const b = await getMedia(id);
  if (!b) return null;
  const u = URL.createObjectURL(b);
  urlCache.set(id, u);
  return u;
}

/** All media ids referenced by a game. */
export function mediaIds(game) {
  const ids = new Set();
  const scan = blocks => (blocks || []).forEach(b => b.media && ids.add(b.media));
  for (const r of game.rounds || []) for (const c of r.categories || []) for (const q of c.clues || []) { scan(q.prompt); scan(q.answer); }
  if (game.final) { scan(game.final.prompt); scan(game.final.answer); }
  return ids;
}

/** Delete media no game uses any more. */
export async function gcMedia() {
  const games = await listGames();
  const used = new Set();
  games.forEach(g => mediaIds(g).forEach(i => used.add(i)));
  const keys = await run('media', 'readonly', s => s.getAllKeys());
  const dead = (keys || []).filter(k => !used.has(k));
  if (dead.length) await run('media', 'readwrite', s => { dead.forEach(k => s.delete(k)); return null; });
}

// ---------- export / import (moves a game, with all its media, to another PC) ----------
function blobToDataURL(b) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result); r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });
}
function dataURLToBlob(url) {
  const [head, data] = url.split(',');
  const type = (head.match(/data:([^;]+)/) || [])[1] || 'application/octet-stream';
  const bin = atob(data);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type });
}

export async function exportGame(id) {
  const game = await getGame(id);
  const media = {};
  for (const mid of mediaIds(game)) {
    const b = await getMedia(mid);
    if (b) media[mid] = await blobToDataURL(b);
  }
  const payload = { format: 'jeopardy-party-game', version: 1, exported: new Date().toISOString(), game, media };
  return new Blob([JSON.stringify(payload)], { type: 'application/json' });
}

export async function importGameFile(file) {
  const data = JSON.parse(await file.text());
  if (data.format !== 'jeopardy-party-game' || !data.game) throw new Error('This is not a Jeopardy game file.');
  for (const [mid, url] of Object.entries(data.media || {})) await putMedia(dataURLToBlob(url), mid);
  const game = data.game;
  const existing = await getGame(game.id);
  if (existing) { game.id = uid(); game.title += ' (imported)'; }
  return saveGame(game);
}
