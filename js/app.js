// Router + home screen (game library).
import { h, fill, parseHash, toast, download, clone, uid } from './util.js';
import { listGames, saveGame, deleteGame, exportGame, importGameFile } from './db.js';
import { createSampleGame, emptyGame } from './sample-game.js';
import { firebaseConfigured } from './net.js';
import { ask } from './settings-ui.js';
import { hostView } from './host.js';
import { boardView } from './board.js';
import { playerView } from './player.js';
import { editorView } from './editor.js';

const root = document.getElementById('app');

async function route() {
  const { parts, query } = parseHash();
  document.body.className = 'r-' + (parts[0] || 'home');
  document.title = 'Jeopardy!';
  try {
    if (parts[0] === 'play') return playerView(root, (parts[1] || '').toUpperCase(), query);
    if (parts[0] === 'board') return boardView(root);
    if (parts[0] === 'host' && parts[1]) return await hostView(root, parts[1]);
    if (parts[0] === 'edit' && parts[1]) return await editorView(root, parts[1]);
    return await home();
  } catch (e) {
    console.error(e);
    fill(root, h('div', { class: 'page' }, h('h2', 'Something went wrong'), h('pre', String(e.stack || e)), h('a', { href: '#/' }, 'Home')));
  }
}

async function home() {
  if (!localStorage.getItem('jeop-sample-made')) {
    localStorage.setItem('jeop-sample-made', '1');
    if (!(await listGames()).length) await createSampleGame();
  }
  const games = await listGames();
  const fileIn = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' }, onchange: async e => {
    const f = e.target.files[0]; if (!f) return;
    try { const g = await importGameFile(f); toast(`Imported “${g.title}”`); route(); }
    catch (err) { toast('Import failed: ' + err.message, 5000); }
  } });
  const fb = firebaseConfigured();
  fill(root, h('div', { class: 'page home' },
    h('div', { class: 'hero' },
      h('div', { class: 'p-logo' }, 'JEOPARDY!'),
      h('p', { class: 'muted' }, 'Party edition — host on your computer, everyone buzzes from their phone.'),
      h('div', { class: 'row gap center' },
        h('a', { class: 'btn gold big', href: '#/play' }, '📱 Join a game'),
      )),
    !fb && h('div', { class: 'card note' }, h('b', 'Online play is not set up yet. '),
      'Everything works in Test mode. To let people join from their own phones, follow “Set up Firebase” in the README (about 10 minutes, free).'),
    h('div', { class: 'row space' }, h('h2', 'Your games'),
      h('div', { class: 'row gap-s' },
        h('button', { class: 'btn', onclick: () => fileIn.click() }, '⬆ Import game file'),
        h('button', { class: 'btn', onclick: async () => { await createSampleGame(); route(); } }, '+ Demo game'),
        h('button', { class: 'btn gold', onclick: async () => { const g = await saveGame(emptyGame()); location.hash = `#/edit/${g.id}`; } }, '+ New game'))),
    fileIn,
    h('div', { class: 'games' }, games.length ? games.map(g => {
      const clues = g.rounds.reduce((a, r) => a + r.categories.reduce((b, c) => b + c.clues.length, 0), 0);
      return h('div', { class: 'game-card' },
        h('div', { class: 'gc-title' }, g.title || 'Untitled'),
        h('div', { class: 'muted small' }, `${g.rounds.length} round${g.rounds.length > 1 ? 's' : ''} · ${clues} clues${g.final?.category ? ' · Final' : ''} · edited ${new Date(g.updated || g.created).toLocaleDateString()}`),
        h('div', { class: 'row gap-s wrap' },
          h('a', { class: 'btn gold', href: `#/host/${g.id}` }, '▶ Host'),
          h('a', { class: 'btn', href: `#/edit/${g.id}` }, '✎ Edit'),
          h('button', { class: 'btn', title: 'Save as a file to move it to another computer', onclick: async () => download(await exportGame(g.id), `${g.title || 'game'}.jeopardy.json`) }, '⬇ Export'),
          h('button', { class: 'btn ghost', onclick: async () => { const c = clone(g); c.id = uid(); c.title += ' (copy)'; await saveGame(c); route(); } }, 'Duplicate'),
          h('button', { class: 'btn ghost', onclick: async () => { if (await ask(`Delete “${g.title}”? Export it first if you want a backup.`)) { await deleteGame(g.id); route(); } } }, 'Delete')));
    }) : h('p', { class: 'muted' }, 'No games yet.')),
    h('p', { class: 'muted small foot' }, 'Games are stored in this browser on this computer. Use Export / Import to move them to another computer.'),
  ));
}

addEventListener('hashchange', route);
route();
