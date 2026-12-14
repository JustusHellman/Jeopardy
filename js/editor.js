// Game editor: rounds, categories, clues with text/pictures/sound/video/YouTube.
import { h, fill, keyed, money, debounce, toast, download, parseYouTube, parseTime, fmtTime, clone } from './util.js';
import { getGame, saveGame, putMedia, mediaURL, exportGame } from './db.js';
import { renderBlocks, BLOCK_TYPES, plainText } from './blocks.js';
import { emptyRound, emptyClue, DEFAULT_SETTINGS } from './sample-game.js';
import { settingsForm, modal, ask } from './settings-ui.js';
import { migrateSettings } from './engine.js';

export async function editorView(root, gameId) {
  const game = await getGame(gameId);
  if (!game) { fill(root, h('div', { class: 'page' }, 'Game not found. ', h('a', { href: '#/' }, 'Back'))); return; }
  game.settings = migrateSettings({ ...DEFAULT_SETTINGS, ...(game.settings || {}) });
  let tab = 0; // round index, or 'final'
  const savedLbl = h('span', { class: 'muted small' }, 'All changes saved');
  const persist = debounce(async () => { await saveGame(game); savedLbl.textContent = 'All changes saved'; }, 400);
  const changed = () => { savedLbl.textContent = 'Saving…'; persist(); };

  const body = h('div', { class: 'ed-body' });
  const tabs = h('div', { class: 'ed-tabs' });
  fill(root, h('div', { class: 'page editor' },
    h('div', { class: 'ed-head' },
      h('a', { href: '#/', class: 'back' }, '← All games'),
      h('input', { class: 'ed-title', value: game.title, placeholder: 'Game title', oninput: e => { game.title = e.target.value; changed(); } }),
      savedLbl,
      h('div', { class: 'grow' }),
      h('button', { class: 'btn', onclick: () => modal('Default rules for this game', settingsForm(game.settings, changed), { wide: true }) }, '⚙ Rules'),
      h('button', { class: 'btn', onclick: async () => download(await exportGame(game.id), `${game.title || 'game'}.jeopardy.json`) }, '⬇ Export'),
      h('a', { class: 'btn gold', href: `#/host/${game.id}` }, 'Host this game ▶')),
    tabs, body));

  function drawTabs() {
    fill(tabs, 
      ...game.rounds.map((r, i) => h('button', { class: 'tab' + (tab === i ? ' sel' : ''), onclick: () => { tab = i; draw(); } }, r.name || `Round ${i + 1}`)),
      h('button', { class: 'tab' + (tab === 'final' ? ' sel' : ''), onclick: () => { tab = 'final'; draw(); } }, 'Final Jeopardy'),
      h('button', { class: 'tab add', onclick: () => {
        const base = 200 * (game.rounds.length + 1);
        game.rounds.push(emptyRound(`Round ${game.rounds.length + 1}`, base));
        tab = game.rounds.length - 1; changed(); draw();
      } }, '+ Round'));
  }

  function draw() {
    drawTabs();
    fill(body, tab === 'final' ? drawFinal() : drawRound(game.rounds[tab], tab));
  }

  function drawFinal() {
    game.final ||= { category: '', prompt: [{ type: 'text', text: '' }], answer: [{ type: 'text', text: '' }] };
    const F = game.final;
    return h('div', { class: 'ed-final card' },
      h('label', 'Category', h('input', { value: F.category, oninput: e => { F.category = e.target.value; changed(); } })),
      h('h3', 'Clue'), blocksEditor(F.prompt, changed),
      h('h3', 'Correct answer (only the host sees it until the reveal)'), blocksEditor(F.answer, changed));
  }

  function drawRound(round, r) {
    const rows = round.categories[0]?.clues.length || 0;
    const grid = h('div', { class: 'ed-grid', style: { gridTemplateColumns: `repeat(${round.categories.length}, minmax(140px, 1fr))` } });
    round.categories.forEach((cat, c) => {
      grid.append(h('div', { class: 'ed-cat' },
        h('textarea', { rows: 2, value: cat.name, placeholder: `Category ${c + 1}`, oninput: e => { cat.name = e.target.value; changed(); } }),
        h('div', { class: 'ed-cat-tools' },
          h('button', { class: 'icon', title: 'Move left', disabled: c === 0, onclick: () => { move(round.categories, c, -1); changed(); draw(); } }, '◀'),
          h('button', { class: 'icon', title: 'Move right', disabled: c === round.categories.length - 1, onclick: () => { move(round.categories, c, 1); changed(); draw(); } }, '▶'),
          h('button', { class: 'icon', title: 'Delete category', disabled: round.categories.length <= 1, onclick: async () => { if (await ask(`Delete category "${cat.name || c + 1}"?`)) { round.categories.splice(c, 1); changed(); draw(); } } }, '✕'))));
    });
    for (let i = 0; i < rows; i++) round.categories.forEach((cat, c) => {
      const q = cat.clues[i];
      const types = [...new Set([...(q.prompt || []), ...(q.answer || [])].filter(b => b.type !== 'text').map(b => b.type))];
      const filled = (q.prompt || []).some(b => b.type !== 'text' || (b.text || '').trim());
      grid.append(h('button', { class: 'ed-cell' + (filled ? ' filled' : ''), onclick: () => editClue(round, r, c, i) },
        h('div', { class: 'ed-val' }, money(q.value, game.settings.currency), q.dd ? h('span', { class: 'dd-mark' }, 'DD') : null),
        h('div', { class: 'ed-snip' }, filled ? plainText(q.prompt).slice(0, 70) : h('i', { class: 'muted' }, 'empty — click to write')),
        types.length ? h('div', { class: 'ed-icons' }, types.map(t => ({ image: '🖼', audio: '♪', video: '🎬', youtube: '▶' })[t])) : null));
    });
    return h('div', {},
      h('div', { class: 'row gap ed-round-tools' },
        h('label', 'Round name ', h('input', { value: round.name, oninput: e => { round.name = e.target.value; changed(); drawTabs(); } })),
        h('button', { class: 'btn small', onclick: () => { round.categories.push({ name: '', clues: Array.from({ length: rows }, (_, i) => emptyClue(round.categories[0]?.clues[i]?.value ?? (i + 1) * 200)) }); changed(); draw(); } }, '+ Category'),
        h('button', { class: 'btn small', onclick: () => { const step = (round.categories[0]?.clues[0]?.value) || 200; round.categories.forEach(c => c.clues.push(emptyClue(step * (rows + 1)))); changed(); draw(); } }, '+ Row'),
        h('button', { class: 'btn small', disabled: rows <= 1, onclick: async () => { if (await ask('Remove the bottom row?')) { round.categories.forEach(c => c.clues.pop()); changed(); draw(); } } }, '− Row'),
        h('button', { class: 'btn small', onclick: () => setValues(round, rows) }, 'Set values…'),
        h('button', { class: 'btn small', onclick: () => pasteSheet(r) }, '📋 Paste from spreadsheet…'),
        h('div', { class: 'grow' }),
        h('button', { class: 'btn small', onclick: () => { const cp = clone(round); cp.name += ' (copy)'; game.rounds.splice(r + 1, 0, cp); tab = r + 1; changed(); draw(); } }, 'Duplicate round'),
        h('button', { class: 'btn small bad', disabled: game.rounds.length <= 1, onclick: async () => { if (await ask(`Delete round "${round.name}"?`)) { game.rounds.splice(r, 1); tab = 0; changed(); draw(); } } }, 'Delete round')),
      grid,
      h('p', { class: 'muted small' }, 'Tip: mark Daily Doubles inside a clue. If a round has none marked, they are placed at random (see ⚙ Rules). Empty clues are skipped on the board.'));
  }

  function pasteSheet(r) {
    const ta = h('textarea', { rows: 10, placeholder: 'Category\tValue\tClue\tAnswer\nSpace\t200\tThe Red Planet\tWhat is Mars?\nSpace\t400\t…' });
    const info = h('p', { class: 'muted small' });
    const preview = () => {
      const res = parseSheet(ta.value);
      info.textContent = res.cats.length ? `Found ${res.cats.length} categories, ${res.count} clues.` : 'Nothing recognised yet.';
      return res;
    };
    ta.addEventListener('input', preview);
    const apply = asNew => {
      const res = preview();
      if (!res.cats.length) return toast('Paste some rows first');
      const base = (game.rounds[r]?.categories[0]?.clues[0]?.value) || 200;
      const rows = Math.max(...res.cats.map(c => c.clues.length));
      const round = { name: asNew ? `Round ${game.rounds.length + 1}` : game.rounds[r].name, categories: res.cats.map(c => ({
        name: c.name,
        clues: Array.from({ length: rows }, (_, i) => {
          const q = c.clues[i];
          return q ? { value: q.value || base * (i + 1), prompt: [{ type: 'text', text: q.clue }], answer: [{ type: 'text', text: q.answer }] } : emptyClue(base * (i + 1));
        }),
      })) };
      if (asNew) { game.rounds.push(round); tab = game.rounds.length - 1; } else game.rounds[r] = round;
      m.close(); changed(); draw();
    };
    const m = modal('Paste from a spreadsheet', h('div', { class: 'col gap' },
      h('p', 'Write your questions in Excel / Google Sheets with four columns — ', h('b', 'Category, Value, Clue, Answer'),
        ' — one row per clue. Select the cells, copy, and paste them here. (Value can be left empty; a header row is ignored. Pictures and sounds can be added afterwards.)'),
      ta, info,
      h('div', { class: 'row gap' },
        h('button', { class: 'btn gold', onclick: () => apply(false) }, `Replace “${game.rounds[r].name}”`),
        h('button', { class: 'btn', onclick: () => apply(true) }, 'Add as a new round'))), { wide: true });
    ta.focus();
  }

  function setValues(round, rows) {
    const inp = h('input', { type: 'number', value: round.categories[0]?.clues[0]?.value || 200, step: 'any' });
    const m = modal('Set clue values', h('form', { class: 'col gap', onsubmit: e => {
      e.preventDefault();
      const step = Math.max(1, +inp.value || 200);
      round.categories.forEach(c => c.clues.forEach((q, i) => q.value = step * (i + 1)));
      m.close(); changed(); draw();
    } }, h('label', 'First row value (each row adds this much) ', inp), h('button', { class: 'btn gold' }, 'Apply')));
  }

  function editClue(round, r, c, i) {
    const q = round.categories[c].clues[i];
    const prev = h('div', { class: 'ed-preview' });
    const showPrev = () => fill(prev, h('div', { class: 'bs-prompt mini' }, renderBlocks(q.prompt, { mode: 'board', autoplay: false })));
    const ch = () => { changed(); };
    modal(`${round.categories[c].name || 'Category ' + (c + 1)} — ${money(q.value, game.settings.currency)}`, h('div', { class: 'col gap' },
      h('div', { class: 'row gap' },
        h('label', 'Value ', h('input', { type: 'number', value: q.value, step: 'any', oninput: e => { q.value = +e.target.value || 0; ch(); } })),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: q.dd, onchange: e => { q.dd = e.target.checked; ch(); } }), ' Daily Double')),
      h('h3', 'Clue (shown on the board)'), blocksEditor(q.prompt, ch),
      h('h3', 'Answer (host sees it; shown on board when revealed)'), blocksEditor(q.answer, ch),
      h('details', { ontoggle: e => e.target.open && showPrev() }, h('summary', 'Preview on board'), prev),
    ), { wide: true, onClose: () => draw() });
  }

  draw();
}

function move(arr, i, d) { const [x] = arr.splice(i, 1); arr.splice(i + d, 0, x); }

/** Editable list of content blocks. Mutates `blocks` in place. */
export function blocksEditor(blocks, onChange) {
  const wrap = h('div', { class: 'blocks-ed' });
  const draw = () => {
    fill(wrap, 
      ...blocks.map((b, idx) => h('div', { class: 'blk-ed' },
        h('div', { class: 'blk-ed-head' },
          h('b', BLOCK_TYPES[b.type]),
          h('div', { class: 'grow' }),
          h('button', { class: 'icon', disabled: idx === 0, onclick: () => { move(blocks, idx, -1); onChange(); draw(); } }, '↑'),
          h('button', { class: 'icon', disabled: idx === blocks.length - 1, onclick: () => { move(blocks, idx, 1); onChange(); draw(); } }, '↓'),
          h('button', { class: 'icon', onclick: () => { blocks.splice(idx, 1); onChange(); draw(); } }, '✕')),
        blockFields(b, () => { onChange(); }, draw))),
      h('div', { class: 'blk-add' }, 'Add: ',
        Object.entries(BLOCK_TYPES).map(([t, label]) => h('button', { class: 'btn small', onclick: () => {
          blocks.push(t === 'text' ? { type: 'text', text: '' } : t === 'youtube' ? { type: 'youtube', url: '' } : { type: t, autoplay: true });
          onChange(); draw();
          if (t !== 'text' && t !== 'youtube') wrap.querySelectorAll('input[type=file]')[wrap.querySelectorAll('input[type=file]').length - 1]?.click();
        } }, '+ ' + label)),
        h('span', { class: 'muted small' }, ' …or drop / paste files here')));
  };
  // drag & drop / paste media files
  const addFiles = async files => {
    for (const f of files) {
      const t = f.type.startsWith('image/') ? 'image' : f.type.startsWith('audio/') ? 'audio' : f.type.startsWith('video/') ? 'video' : null;
      if (!t) { toast(`Unsupported file: ${f.name}`); continue; }
      blocks.push({ type: t, media: await putMedia(f), name: f.name, autoplay: true });
    }
    onChange(); draw();
  };
  wrap.addEventListener('dragover', e => { e.preventDefault(); wrap.classList.add('drop'); });
  wrap.addEventListener('dragleave', () => wrap.classList.remove('drop'));
  wrap.addEventListener('drop', e => { e.preventDefault(); wrap.classList.remove('drop'); addFiles([...e.dataTransfer.files]); });
  wrap.addEventListener('paste', e => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); addFiles(fs); } });
  draw();
  return wrap;
}

function blockFields(b, onChange, redraw) {
  if (b.type === 'text') {
    return h('textarea', { rows: 2, value: b.text, placeholder: 'Text…', oninput: e => { b.text = e.target.value; onChange(); } });
  }
  if (b.type === 'youtube') {
    const prev = h('div', { class: 'muted small' });
    const upd = () => {
      const y = parseYouTube(b.url);
      prev.textContent = !b.url ? 'Paste a YouTube link. Links with ?t=90 set the start automatically.' : y
        ? `Video ${y.id} · plays ${fmtTime(b.start ?? y.start ?? 0)} → ${b.end != null ? fmtTime(b.end) : 'end'}`
        : '⚠ That doesn’t look like a YouTube link';
    };
    upd();
    return h('div', { class: 'col gap-s' },
      h('input', { placeholder: 'https://www.youtube.com/watch?v=…', value: b.url, oninput: e => { b.url = e.target.value; onChange(); upd(); } }),
      h('div', { class: 'row gap' },
        h('label', 'Start ', h('input', { class: 'w-s', placeholder: '1:23', value: b.start != null ? fmtTime(b.start) : '', onchange: e => { b.start = parseTime(e.target.value); onChange(); upd(); } })),
        h('label', 'End ', h('input', { class: 'w-s', placeholder: '1:40', value: b.end != null ? fmtTime(b.end) : '', onchange: e => { b.end = parseTime(e.target.value); onChange(); upd(); } })),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: b.autoplay !== false, onchange: e => { b.autoplay = e.target.checked; onChange(); } }), ' Autoplay')),
      prev);
  }
  // image / audio / video
  const accept = { image: 'image/*', audio: 'audio/*', video: 'video/*' }[b.type];
  const preview = h('div', { class: 'blk-prev' });
  const showPreview = async () => {
    const u = b.url || await mediaURL(b.media);
    if (!u) return fill(preview, h('span', { class: 'muted small' }, 'No file chosen'));
    fill(preview, b.type === 'image' ? h('img', { src: u }) : h(b.type, { src: u, controls: true }));
  };
  showPreview();
  const file = h('input', { type: 'file', accept, onchange: async e => {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > 30e6) toast('Big file! It will make the exported game large.', 4000);
    b.media = await putMedia(f); b.name = f.name; delete b.url;
    onChange(); showPreview();
  } });
  return h('div', { class: 'col gap-s' },
    h('div', { class: 'row gap' }, file,
      b.type === 'image' && h('input', { placeholder: '…or image URL', value: b.url || '', onchange: e => { b.url = e.target.value.trim() || undefined; if (b.url) delete b.media; onChange(); showPreview(); } }),
      b.type !== 'image' && h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: b.autoplay !== false, onchange: e => { b.autoplay = e.target.checked; onChange(); } }), ' Autoplay on board')),
    preview);
}

/** Parse pasted spreadsheet text (tab-separated, or CSV / semicolon). */
export function parseSheet(text) {
  const lines = text.replace(/\r/g, '').split('\n').filter(l => l.trim());
  const sep = lines.some(l => l.includes('\t')) ? '\t' : lines.some(l => l.includes(';')) ? ';' : ',';
  const split = line => {
    if (sep === '\t') return line.split('\t').map(x => x.trim().replace(/^"(.*)"$/s, '$1').replace(/""/g, '"'));
    const out = []; let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === sep) { out.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  };
  const cats = []; const byName = new Map(); let count = 0;
  for (const line of lines) {
    const [cat, val, clue, answer] = split(line);
    if (!cat || !clue) continue;
    if (/^categor/i.test(cat) && /clue|question|fråga/i.test(clue)) continue; // header row
    let c = byName.get(cat.toLowerCase());
    if (!c) { c = { name: cat, clues: [] }; byName.set(cat.toLowerCase(), c); cats.push(c); }
    c.clues.push({ value: parseInt(String(val).replace(/[^\d]/g, '')) || 0, clue, answer: answer || '' });
    count++;
  }
  return { cats, count };
}
