// Small DOM + misc helpers shared by every view.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** Hyperscript: h('div', {class:'x', onclick: fn}, 'text', child, [more]) */
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) {
    kids.unshift(attrs); attrs = null;
  }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  appendKids(el, kids);
  return el;
}
function appendKids(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}

/** Re-render `el` with fn() only when `key` changed (protects inputs & playing media). */
export function keyed(el, key, fn) {
  if (el._key === key) return false;
  el._key = key;
  el.replaceChildren();
  appendKids(el, [fn()]);
  return true;
}

/** Replace all children, skipping null/false. */
export function fill(el, ...kids) { el.replaceChildren(); appendKids(el, kids); return el; }

export function uid() {
  if (crypto.randomUUID) return crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

export function roomCode() {
  const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let s = '';
  for (let i = 0; i < 4; i++) s += L[Math.floor(Math.random() * L.length)];
  return s;
}

export function money(n, cur = '$') {
  n = Math.round(n || 0);
  const s = Math.abs(n).toLocaleString('en-US');
  const neg = n < 0 ? '-' : '';
  return cur.length > 1 ? `${neg}${s} ${cur}` : `${neg}${cur}${s}`;
}

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

/** "1:30", "1m30s", "90" -> 90 */
export function parseTime(v) {
  if (v == null || v === '') return null;
  v = String(v).trim();
  if (/^\d+(\.\d+)?$/.test(v)) return Math.floor(+v);
  if (v.includes(':')) return v.split(':').reduce((a, p) => a * 60 + (+p || 0), 0);
  const m = v.match(/(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/);
  if (!m || !m[0]) return null;
  return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
}

export function fmtTime(s) {
  if (s == null) return '';
  const m = Math.floor(s / 60), r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

/** Accepts youtube.com/watch?v=, youtu.be/, shorts/, embed/ links, with t= or start= */
export function parseYouTube(url) {
  if (!url) return null;
  try {
    const u = new URL(url.trim());
    let id = null;
    if (u.hostname.includes('youtu.be')) id = u.pathname.slice(1).split('/')[0];
    else if (u.searchParams.get('v')) id = u.searchParams.get('v');
    else {
      const m = u.pathname.match(/\/(embed|shorts|live|v)\/([^/?]+)/);
      if (m) id = m[2];
    }
    if (!id) return null;
    const start = parseTime(u.searchParams.get('t') || u.searchParams.get('start'));
    const end = parseTime(u.searchParams.get('end'));
    return { id, start, end };
  } catch { return null; }
}

export function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, q = ''] = raw.split('?');
  return { parts: path.split('/').filter(Boolean), query: new URLSearchParams(q) };
}

export function baseUrl() {
  return location.origin + location.pathname;
}

export function download(blob, name) {
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export function toast(msg, ms = 2200) {
  let box = $('#toasts');
  if (!box) { box = h('div', { id: 'toasts' }); document.body.append(box); }
  const t = h('div', { class: 'toast' }, msg);
  box.append(t);
  setTimeout(() => t.classList.add('out'), ms);
  setTimeout(() => t.remove(), ms + 400);
}

export const isTyping = (e) => {
  const t = e.target;
  return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
};

export function clone(o) { return JSON.parse(JSON.stringify(o)); }
