// Host control panel: runs the game, owns the state, talks to the board window and the players.
import { h, fill, $, keyed, money, roomCode, baseUrl, toast, isTyping, clone } from './util.js';
import { getGame } from './db.js';
import { hostConnect, firebaseConfigured } from './net.js';
import * as E from './engine.js';
import { renderBlocks, plainText } from './blocks.js';
import { settingsForm, modal, ask, choose } from './settings-ui.js';
import { qrSvg } from './qr.js';

const SAVE_KEY = 'jeop-host-session';

export async function hostView(root, gameId) {
  const game = await getGame(gameId);
  if (!game) { fill(root, h('div', { class: 'page' }, h('p', 'Game not found. '), h('a', { href: '#/' }, 'Back'))); return; }
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch {}
  if (saved && saved.gameId !== gameId) saved = null;

  const online = firebaseConfigured();
  let mode = online ? 'online' : 'local';
  const settings = { ...clone(game.settings || {}) };
  const tmp = E.newSession(game, '', mode);
  Object.assign(settings, tmp.settings);

  let showTitle = game.title, teams = false, teamCount = 2;
  const titleInp = h('input', { class: 'show-title', value: showTitle, maxlength: 60, oninput: e => showTitle = e.target.value });
  const modeBtn = (m, label, desc, disabled) => h('button', {
    class: 'mode-card' + (mode === m ? ' sel' : ''), disabled,
    onclick: () => { mode = m; draw(); },
  }, h('b', label), h('span', desc));

  const draw = () => fill(root, h('div', { class: 'page setup' },
    h('a', { href: '#/', class: 'back' }, '← All games'),
    h('h1', game.title),
    saved && h('div', { class: 'card resume' },
      h('div', h('b', 'Unfinished game found'), h('div', { class: 'muted' },
        `Room ${saved.code} · ${saved.teamsMode ? Object.keys(saved.players).length + ' teams' : Object.keys(saved.players).length + ' players'} · ${saved.mode === 'online' ? 'online' : 'test mode'}`)),
      h('button', { class: 'btn gold', onclick: () => start(saved) }, 'Resume')),
    h('h3', 'Name of the show'),
    h('div', { class: 'col gap-s' }, titleInp, h('span', { class: 'muted small' }, 'Shown big on the TV and on everyone\u2019s phone — e.g. “Hellman Family Jeopardy 2026”.')),
    h('h3', 'Play as'),
    h('div', { class: 'mode-row' },
      h('button', { class: 'mode-card' + (!teams ? ' sel' : ''), onclick: () => { teams = false; draw(); } }, h('b', '🙋 Everyone for themselves'), h('span', 'Each phone is a player with their own score.')),
      h('button', { class: 'mode-card' + (teams ? ' sel' : ''), onclick: () => { teams = true; draw(); } }, h('b', '👥 Teams'), h('span', 'Phones join a team; anyone in the team can buzz. One score per team.'),
        teams && h('label', { class: 'row gap-s', onclick: e => e.stopPropagation() }, 'Number of teams ', h('select', { onchange: e => teamCount = +e.target.value }, [2, 3, 4, 5, 6, 7, 8].map(n => h('option', { value: n, selected: n === teamCount }, n)))))),
    h('h3', 'How will people join?'),
    h('div', { class: 'mode-row' },
      modeBtn('online', '🌐 Online', online ? 'Players join on their phones from anywhere, using a room code.' : 'Needs Firebase set up first (see README).', !online),
      modeBtn('local', '🧪 Test mode', 'No setup. Players are other tabs in this browser, or people you add by hand who answer out loud.')),
    h('div', { class: 'row gap' },
      h('button', { class: 'btn', onclick: () => modal('Rules for this game', settingsForm(settings, () => {}), { wide: true }) }, '⚙ Rules'),
      h('button', { class: 'btn gold big', onclick: () => {
        const S = E.newSession({ ...game, settings }, roomCode(), mode, { showTitle: (titleInp.value || game.title).trim(), teams, teamCount });
        start(S);
      } }, 'Start new game ▶')),
  ));
  draw();

  function start(S) { hosting(root, game, S); }
}

async function hosting(root, game, S) {
  let status = '…';
  let conn = null;
  const boardCh = new BroadcastChannel('jeop-board');
  const joinUrl = `${baseUrl()}#/play/${S.code}${S.mode === 'local' ? '?local=1' : ''}`;
  const $m = n => money(n, S.settings.currency);

  const save = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) { console.warn(e); } };
  const sendBoard = () => boardCh.postMessage({ t: 'state', S, joinUrl });
  // The board window says hello / pings every second, so we know whether anyone can see it.
  let boardSeen = 0, boardSound = false, boardWasOk = null;
  const boardOk = () => Date.now() - boardSeen < 4000;
  boardCh.onmessage = ({ data }) => {
    if (data.t === 'hello') { boardSeen = Date.now(); sendBoard(); }
    else if (data.t === 'ping') { boardSeen = Date.now(); boardSound = !!data.sound; }
    else if (data.t === 'bye') boardSeen = 0;
    checkBoard();
  };
  let lastBoardKey = '';
  function checkBoard() {
    const k = boardOk() + '/' + boardSound;
    if (k !== lastBoardKey) { lastBoardKey = k; renderHead(); }
  }
  const boardTimer = setInterval(checkBoard, 1000);
  const gamesCh = new BroadcastChannel('jeop-games');
  gamesCh.onmessage = async ({ data }) => {
    if (data.id !== game.id) return;
    Object.assign(game, await getGame(game.id));
    boardCh.postMessage({ t: 'reload' }); sendBoard(); render();
  };

  function changed() {
    save();
    conn?.publish({ ...E.publicState(S, game), now: Date.now() });
    sendBoard();
    render();
  }

  // ---------- layout
  const el = {
    head: h('header', { class: 'h-head' }),
    board: h('section', { class: 'h-board' }),
    clue: h('section', { class: 'h-clue' }),
    side: h('aside', { class: 'h-side panel' }),
  };
  fill(root, h('div', { class: 'host' }, el.head, h('main', { class: 'h-main' }, h('div', { class: 'h-stage panel' }, el.board, el.clue), el.side),
    h('footer', { class: 'h-foot' },
      ['Space arm/disarm buzzers', 'C correct', 'X wrong', 'Enter reveal / continue', 'Esc back to board', 'M replay media', 'U undo score']
        .map(t => { const [k, ...rest] = t.split(' '); return h('span', h('kbd', k), ' ', rest.join(' ')); }))));

  // ---------- actions
  const act = (fn) => (...a) => { fn(...a); changed(); };
  const A = {
    open: async (r, c, i) => {
      if (S.phase !== 'board') return;
      if (!boardOk()) {
        const pick = await choose('The board isn\u2019t open', 'Nobody can see the clue yet: the board window (TV / Discord share) isn\u2019t open. Open it first?', ['🖥 Open board window', 'Show clue anyway', 'Cancel']);
        if (pick === 0) { openBoard(); return; }
        if (pick !== 1) return;
      }
      E.openClue(game, S, r, c, i); changed();
    },
    arm: act(() => {
      if (S.phase !== 'clue' || S.ddPid) return;
      if (S.armed) E.disarm(S);
      else if (S.active) toast(`${pname(S.active)} is answering — press C or X first`);
      else { conn?.clearBuzz(); E.arm(S); }
    }),
    judge: act(ok => E.judge(S, ok)),
    reveal: act(() => E.reveal(S)),
    back: act(() => E.backToBoard(S)),
    putBack: act(() => E.putBack(S)),
    start: act(() => E.startPlaying(S)),
    media: act(() => S.mediaTick++),
    undo: act(() => { const u = E.undo(S); toast(u ? `Undid ${S.players[u.pid]?.name}: ${money(u.after - u.before, S.settings.currency)}` : 'Nothing to undo'); }),
    round: async r => {
      if (r === S.round) return;
      const left = E.cluesLeft(game, S);
      if (left && !(await ask(`There are ${left} clue${left > 1 ? 's' : ''} left in this round. Skip them and go to ${game.rounds[r].name || 'round ' + (r + 1)}?`, 'Change round'))) return;
      E.setRound(game, S, r); changed();
    },
    final: async () => {
      const left = E.cluesLeft(game, S);
      if (!(await ask(left ? `There are still ${left} clues left in this round. Skip them and start Final Jeopardy?` : 'Start Final Jeopardy?', 'Start Final'))) return;
      conn?.clearFinal(); E.startFinal(S); changed();
    },
    showFinalClue: act(() => E.showFinalClue(S)),
    finalReveal: act(() => E.startFinalReveal(S)),
    judgeFinal: act(ok => E.judgeFinal(S, ok)),
    nextFinal: act(() => E.nextFinal(S)),
    control: act(pid => { S.control = pid; }),
    manualBuzz: act(pid => {
      if (S.phase !== 'clue' || S.ddPid) return;
      if (!S.armed && S.active) return toast(`${pname(S.active)} is answering — press C or X first`);
      if (!S.armed) E.arm(S);
      E.receiveBuzz(S, pid, { armId: S.armId, rt: 5000 + S.buzzes.length });
      if (S.settings.buzzMode !== 'queue') E.closeBuzzWindow(S);
    }),
  };

  // ---------- keyboard
  const onKey = e => {
    if (isTyping(e) || e.ctrlKey && e.key !== 'z' || e.metaKey || e.altKey) return;
    if (document.querySelector('.modal-wrap')) return;
    if (e.target?.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) e.target.blur();
    const k = e.key.toLowerCase();
    if (k === ' ') { e.preventDefault(); if (S.phase === 'clue') A.arm(); }
    else if (k === 'c') { if (S.phase === 'clue') A.judge(true); else if (S.phase === 'final_reveal' && S.finalShow === 'answer') A.judgeFinal(true); }
    else if (k === 'x') { if (S.phase === 'clue') A.judge(false); else if (S.phase === 'final_reveal' && S.finalShow === 'answer') A.judgeFinal(false); }
    else if (k === 'enter') {
      e.preventDefault();
      if (S.phase === 'lobby') A.start();
      if (S.phase === 'clue') A.reveal();
      else if (S.phase === 'answer') A.back();
      else if (S.phase === 'final_reveal' && S.finalShow === 'wager') A.nextFinal();
    }
    else if (k === 'escape') { if (S.phase === 'clue' || S.phase === 'answer') A.back(); }
    else if (k === 'm') A.media();
    else if (k === 'u' || (k === 'z' && e.ctrlKey)) { e.preventDefault(); A.undo(); }
  };
  addEventListener('keydown', onKey);
  const stop = () => { removeEventListener('keydown', onKey); clearInterval(boardTimer); conn?.close(); boardCh.close(); gamesCh.close(); };
  addEventListener('hashchange', stop, { once: true });

  // ---------- render
  function renderHead() {
    fill(el.head, 
      h('a', { href: '#/', class: 'logo', title: 'Home (the game is saved and can be resumed)' }, 'J!'),
      h('div', { class: 'h-title' }, h('b', game.title), h('span', { class: 'muted' }, game.rounds[S.round]?.name || '')),
      h('div', { class: 'room' }, h('span', { class: 'muted' }, 'Room'), h('b', { class: 'code' }, S.code)),
      h('button', { class: 'btn', onclick: () => { navigator.clipboard?.writeText(joinUrl); toast('Join link copied'); } }, '🔗 Copy join link'),
      h('button', { class: 'btn', onclick: showJoin }, '📱 QR'),
      h('span', { class: 'status ' + (/online|test/i.test(status) ? 'ok' : 'warn') }, status),
      h('div', { class: 'grow' }),
      !boardOk() ? h('button', { class: 'btn gold', onclick: openBoard }, '🖥 Open board window')
        : boardSound ? h('span', { class: 'status ok', title: 'The board window is open' }, '🖥 Board open')
        : h('span', { class: 'status warn', title: 'Browsers only allow sound after a click' }, '🔇 Click the board window once for sound'),
      h('button', { class: 'btn', onclick: () => modal('Rules', settingsForm(S.settings, changed), { wide: true }) }, '⚙ Rules'),
      h('button', { class: 'btn ghost', onclick: endGame }, 'End game'),
    );
  }

  function openBoard() {
    const w = window.open(`${baseUrl()}#/board`, 'jeopardy-board', 'width=1280,height=760');
    if (!w) toast('Pop-up blocked — open ' + baseUrl() + '#/board in a new window', 6000);
  }
  function showJoin() {
    modal('Join the game', h('div', { class: 'join-modal' },
      h('div', { class: 'qr', html: qrSvg(joinUrl) }),
      h('div', { class: 'code big' }, S.code),
      h('input', { class: 'copy', readonly: true, value: joinUrl, onclick: e => e.target.select() }),
      S.mode === 'local' && h('p', { class: 'muted' }, 'Test mode: open this link in another tab of this same browser to play as a player.')));
  }
  async function endGame() {
    if (!await ask('End this game and close the room? (Scores will be deleted.)')) return;
    localStorage.removeItem(SAVE_KEY);
    S.phase = 'closed'; conn?.publish({ phase: 'closed' }); sendBoard();
    await conn?.destroy?.();
    location.hash = '#/';
  }

  function renderBoard() {
    const show = S.phase === 'board';
    el.board.style.display = show ? '' : 'none';
    el.clue.style.display = show ? 'none' : '';
    if (!show) { el.board._key = null; return; }
    const round = game.rounds[S.round];
    const allUsed = E.roundDone(game, S);
    const isLast = S.round >= game.rounds.length - 1;
    const ctl = S.players[S.control];
    const icons = q => [...new Set((q.prompt || []).filter(b => b.type !== 'text').map(b => ({ image: '🖼', audio: '♪', video: '🎬', youtube: '▶' })[b.type]))].join(' ');
    fill(el.board,
      h('div', { class: 'panel-head' },
        h('div', { class: 'row gap-s' },
          game.rounds.map((r, i) => h('button', { class: 'btn small' + (i === S.round ? ' sel' : ''), onclick: () => A.round(i) }, r.name || `Round ${i + 1}`)),
          S.settings.finalRound && game.final && h('button', { class: 'btn small', onclick: A.final }, 'Final Jeopardy')),
        h('div', { class: 'muted small' }, ctl ? h('span', '♛ ', h('b', ctl.name), ' picks next') : S.order.length ? '' : 'Waiting for players… (📱 QR at the top)')),
      h('div', { class: 'hb-grid', style: { gridTemplateColumns: `repeat(${round.categories.length}, minmax(0, 1fr))` } },
        round.categories.map(c => h('div', { class: 'hb-cat' }, c.name || '—')),
        round.categories[0]?.clues.map((_, i) => round.categories.map((cat, c) => {
          const q = cat.clues[i];
          const k = E.key(S.round, c, i);
          const used = S.used[k];
          const empty = !E.hasContent(q);
          const dd = S.dd[k] && S.settings.dailyDoubles;
          return h('button', {
            class: 'hb-cell' + (used ? ' used' : '') + (empty ? ' empty' : ''),
            disabled: empty,
            title: used ? 'Already played — click to play it again' : empty ? 'Empty clue (skipped)' : `${plainText(q.prompt)}\n\n→ ${plainText(q.answer)}`,
            onclick: async () => {
              if (used) { if (!(await ask('This clue was already played. Put it back on the board and open it again?', 'Play again'))) return; E.unplay(S, S.round, c, i); }
              A.open(S.round, c, i);
            },
          },
            h('div', { class: 'hb-val' }, $m(q?.value), dd && !used ? h('span', { class: 'dd-mark' }, 'DD') : null),
            !used && !empty ? h('div', { class: 'hb-snip' }, plainText(q.prompt)) : null,
            !used && !empty ? h('div', { class: 'hb-ans' }, plainText(q.answer)) : null,
            !used && icons(q) ? h('div', { class: 'hb-icons' }, icons(q)) : null);
        })).flat()),
      allUsed && h('div', { class: 'round-done' },
        'Round complete! ',
        !isLast ? h('button', { class: 'btn gold', onclick: () => A.round(S.round + 1) }, `Start ${game.rounds[S.round + 1].name} ▶`)
          : S.settings.finalRound && game.final ? h('button', { class: 'btn gold', onclick: A.final }, 'Start Final Jeopardy ▶')
          : h('button', { class: 'btn gold', onclick: act(() => { E.backToBoard(S); S.phase = 'end'; }) }, 'Show winner ▶')),
    );
  }

  function pname(pid) { return S.players[pid]?.name || '?'; }
  const mname = did => E.deviceName(S, did) || '?';
  /** "Team Red · Anna" in teams mode, just "Anna" otherwise */
  const buzzName = b => S.teamsMode && b.by && b.by !== b.pid ? `${pname(b.pid)} · ${mname(b.by)}` : pname(b.pid);
  const unit = S.teamsMode ? 'team' : 'player';

  function renderClue() {
    const q = E.clueAt(game, S.cur);
    const phase = S.phase;
    if (phase === 'board') return;
    if (phase === 'lobby') return renderLobby();
    if (phase === 'dd') {
      return keyed(el.clue, 'dd' + S.mediaTick + S.order.join(), () => {
        const sel = h('select', {}, S.order.map(pid => h('option', { value: pid, selected: pid === S.ddPid }, pname(pid))));
        const max = () => E.ddMaxWager(game, S, sel.value);
        const inp = h('input', { type: 'number', min: 0, step: 'any', value: Math.min(1000, max()) });
        const hint = h('span', { class: 'muted' });
        const upd = () => hint.textContent = `max ${$m(max())}`;
        sel.onchange = upd; upd();
        return h('div', { class: 'dd-panel' },
          h('div', { class: 'cat-line' }, `${S.cur.cat} · ${$m(S.cur.value)}`),
          h('h2', { class: 'gold-text' }, 'DAILY DOUBLE!'),
          h('label', S.teamsMode ? 'Team ' : 'Player ', sel), h('label', 'Wager ', inp, ' ', hint),
          h('div', { class: 'row gap' },
            h('button', { class: 'btn small', onclick: () => inp.value = max() }, 'True Daily Double (all in)'),
            h('button', { class: 'btn gold', onclick: () => { if (!sel.value) return toast('No players yet'); E.startDailyDouble(S, sel.value, inp.value); changed(); } }, 'Show clue ▶')),
          h('p', { class: 'muted' }, `The ${unit} says their wager out loud; you type it in. Only they can answer.`),
          h('button', { class: 'btn small ghost', onclick: A.putBack }, '↩ Put back unplayed'));
      });
    }
    if (phase === 'clue' || phase === 'answer') {
      const queue = S.buzzes;
      const keyStr = JSON.stringify([phase, S.cur, S.armed, queue, S.tried, S.active, S.ddPid, S.ddWager, S.mediaTick, S.timer?.end]);
      return keyed(el.clue, keyStr, () => h('div', { class: 'clue-panel' },
        h('div', { class: 'cat-line' }, h('b', S.cur.cat), ' · ', S.ddPid ? `Daily Double — ${pname(S.ddPid)} wagered ${$m(S.ddWager)}` : $m(S.cur.value)),
        h('div', { class: 'clue-box' }, renderBlocks(q?.prompt, { mode: 'host' })),
        h('div', { class: 'answer-box' }, h('span', { class: 'lbl' }, 'Answer (only you see this)'), renderBlocks(q?.answer, { mode: 'host' })),
        timerBar(),
        phase === 'clue' && !S.ddPid && h('div', { class: 'arm-row' },
          h('button', { class: 'btn arm ' + (S.armed ? 'on' : ''), onclick: A.arm },
            S.armed ? '🟢 Buzzers OPEN — press Space to close'
              : S.active ? `🔒 Locked — ${pname(S.active)} is answering (C / X)`
              : S.tried.length ? '🔒 Buzzers locked — press Space to re-open' : '🔒 Buzzers locked — press Space when done reading'),
        ),
        phase === 'clue' && h('div', { class: 'queue' },
          h('div', { class: 'lbl' }, S.ddPid ? 'Answering' : S.settings.buzzMode === 'queue' ? 'Buzz order' : 'Buzzed in'),
          S.ddPid ? h('div', { class: 'q-item active' }, pname(S.ddPid)) :
            queue.length ? queue.map((b, n) => h('div', {
              class: 'q-item' + (b.pid === S.active ? ' active' : '') + (S.tried.includes(b.pid) ? ' tried' : ''),
            }, h('span', { class: 'q-n' }, n + 1), buzzName(b), h('span', { class: 'muted small' }, b.rt < 5000 ? ` ${b.rt} ms` : ' (by host)')))
              : h('div', { class: 'muted' }, S.armed ? 'Waiting for buzzes…' : '—')),
        phase === 'clue' && h('div', { class: 'judge-row' },
          h('button', { class: 'btn ok', disabled: !(S.active || S.ddPid), onclick: () => A.judge(true) }, '✓ Correct (C)'),
          h('button', { class: 'btn bad', disabled: !(S.active || S.ddPid), onclick: () => A.judge(false) }, '✗ Wrong (X)'),
          h('button', { class: 'btn', onclick: A.reveal }, 'Reveal answer (Enter)')),
        phase === 'answer' && h('div', { class: 'judge-row' },
          h('button', { class: 'btn gold', onclick: A.back }, 'Back to board (Enter)')),
        h('div', { class: 'row gap-s' },
          h('button', { class: 'btn small ghost', onclick: A.media }, '↻ Replay media on board (M)'),
          phase === 'clue' && h('button', { class: 'btn small ghost', onclick: A.back }, 'Skip clue (Esc)'),
          h('button', { class: 'btn small ghost', title: 'Opened the wrong clue? Close it without marking it as played.', onclick: A.putBack }, '↩ Put back unplayed')),
      ));
    }
    if (phase.startsWith('final') || phase === 'end') return renderFinal();
  }

  function renderLobby() {
    const k = JSON.stringify([S.order, S.teamsMode && S.order.map(p => S.players[p]?.name), S.members, S.teamsMode ? null : S.order.map(p => [S.players[p]?.name, S.players[p]?.connected])]);
    keyed(el.clue, 'lobby' + k, () => {
      const title = h('input', { class: 'show-title big', value: S.showTitle || S.title, maxlength: 60, onchange: e => { S.showTitle = e.target.value.trim() || game.title; changed(); } });
      const people = S.teamsMode
        ? h('div', { class: 'lobby-teams' }, S.order.map(pid => {
            const t = S.players[pid];
            const mem = E.teamMembers(S, pid);
            return h('div', { class: 'lobby-team', style: { borderColor: t.color } },
              h('div', { class: 'row gap-s' }, h('span', { class: 'swatch', style: { background: t.color } }),
                h('input', { class: 'team-name', value: t.name, maxlength: 24, onchange: e => { t.name = e.target.value.trim() || t.name; changed(); } }),
                S.order.length > 2 && h('button', { class: 'icon', title: 'Remove team', onclick: async () => { if (await ask(`Remove ${t.name}? Its players move to other teams.`)) { E.removeTeam(S, pid); changed(); } } }, '✕')),
              h('div', { class: 'lobby-members' }, mem.length ? mem.map(m => memberChip(m)) : h('span', { class: 'muted small' }, 'Nobody yet')));
          }), S.order.length < 8 && h('button', { class: 'btn', onclick: () => { E.addTeam(S); changed(); } }, '+ Add team'))
        : h('div', { class: 'lobby-players' }, S.order.length ? S.order.map(pid => h('span', { class: 'chip' + (S.players[pid].connected ? '' : ' off') }, S.players[pid].name)) : h('span', { class: 'muted' }, 'Nobody has joined yet…'));
      return h('div', { class: 'lobby' },
        h('div', { class: 'cat-line' }, 'Lobby — the TV shows the title and how to join'),
        title,
        h('div', { class: 'lobby-join' },
          h('div', { class: 'qr', html: qrSvg(joinUrl) }),
          h('div', { class: 'col gap-s' },
            h('div', { class: 'muted' }, 'Room code'), h('div', { class: 'code big' }, S.code),
            h('input', { class: 'copy', readonly: true, value: joinUrl, onclick: e => e.target.select() }),
            h('button', { class: 'btn small', onclick: () => { navigator.clipboard?.writeText(joinUrl).catch(() => {}); toast('Join link copied — paste it in Discord'); } }, '🔗 Copy join link'))),
        h('h3', S.teamsMode ? 'Teams — players pick a team on their phone until you start (click a name to move them; after the start, only you can move people)' : `Players (${S.order.length})`),
        people,
        h('button', { class: 'btn gold big', onclick: A.start }, 'Start the game ▶ (Enter)'));
    });
  }

  function memberChip(m) {
    return h('button', { class: 'chip' + (m.connected ? '' : ' off'), title: 'Move or remove', onclick: () => editMember(m.did) }, m.name);
  }
  function editMember(did) {
    const m = S.members[did]; if (!m) return;
    const md = modal(m.name, h('div', { class: 'col gap' },
      h('h3', 'Move to team'),
      h('div', { class: 'row gap-s wrap' }, S.order.map(pid => h('button', { class: 'btn' + (m.team === pid ? ' sel' : ''), style: { borderColor: S.players[pid].color }, onclick: () => { m.team = pid; md.close(); changed(); } }, S.players[pid].name))),
      h('button', { class: 'btn bad small', onclick: async () => { if (await ask(`Remove ${m.name} from the game?`)) { E.removeMember(S, did); md.close(); changed(); } } }, 'Remove from game')));
  }

  function timerBar() {
    if (!S.timer) return null;
    const left = Math.max(0, S.timer.end - Date.now());
    const pct = (left / (S.timer.secs * 1000)) * 100;
    const bar = h('div', { class: 'tbar-fill', style: { width: pct + '%', transitionDuration: left + 'ms' } });
    requestAnimationFrame(() => requestAnimationFrame(() => bar.style.width = '0%'));
    return h('div', { class: 'tbar' }, h('span', { class: 'tbar-lbl' }, S.timer.kind === 'buzz' ? 'buzz' : S.timer.kind === 'final' ? 'final' : 'answer'), bar);
  }

  function renderFinal() {
    const F = game.final || {};
    const keyStr = JSON.stringify([S.phase, S.final, S.finalIdx, S.finalShow, S.mediaTick]);
    keyed(el.clue, keyStr, () => {
      const rows = Object.entries(S.final);
      if (S.phase === 'final_cat') return h('div', { class: 'final-panel' },
        h('div', { class: 'cat-line' }, 'FINAL JEOPARDY'),
        h('h2', F.category || '(no category)'),
        h('p', { class: 'muted' }, 'Players type their wager on their phones. For players without a phone, set a wager here.'),
        h('div', { class: 'f-list' }, rows.length ? rows.map(([pid, f]) => h('div', { class: 'f-row' },
          h('b', pname(pid)), h('span', { class: 'muted' }, `${$m(S.players[pid]?.score)} · max bet ${$m(E.finalMaxWager(S, pid))}`),
          f.wager != null ? h('span', { class: 'ok-text' }, `✓ wagered ${$m(f.wager)}`) : h('span', { class: 'muted' }, 'waiting…'),
          S.players[pid]?.local && f.wager == null && h('input', { type: 'number', placeholder: 'wager', class: 'w-in', onchange: e => { E.receiveFinal(S, pid, { wager: e.target.value }); changed(); } }),
        )) : h('p', 'Nobody qualifies for Final Jeopardy.')),
        h('button', { class: 'btn gold', onclick: A.showFinalClue }, 'Show Final clue ▶'));
      if (S.phase === 'final_clue') return h('div', { class: 'final-panel' },
        h('div', { class: 'cat-line' }, 'FINAL JEOPARDY · ', F.category),
        h('div', { class: 'clue-box' }, renderBlocks(F.prompt, { mode: 'host' })),
        h('div', { class: 'answer-box' }, h('span', { class: 'lbl' }, 'Answer'), renderBlocks(F.answer, { mode: 'host' })),
        timerBar(),
        h('div', { class: 'f-list' }, rows.map(([pid, f]) => h('div', { class: 'f-row' },
          h('b', pname(pid)), (f.text || f.drawing) ? h('span', { class: 'ok-text' }, '✓ answered' + (S.teamsMode && f.by ? ` (by ${mname(f.by)})` : '')) : h('span', { class: 'muted' }, 'writing…'),
          S.players[pid]?.local && h('input', { placeholder: 'their answer', value: f.text, onchange: e => { f.text = e.target.value; changed(); } })))),
        h('button', { class: 'btn gold', onclick: A.finalReveal }, 'Lock answers & start reveal ▶'));
      if (S.phase === 'final_reveal') {
        const pid = S.finalOrder[S.finalIdx];
        const f = S.final[pid];
        return h('div', { class: 'final-panel' },
          h('div', { class: 'cat-line' }, `Reveal ${S.finalIdx + 1} of ${S.finalOrder.length}`),
          h('div', { class: 'answer-box' }, h('span', { class: 'lbl' }, 'Correct answer'), renderBlocks(F.answer, { mode: 'host' })),
          h('h2', pname(pid), S.teamsMode && f.by ? h('span', { class: 'muted small' }, ` — answer from ${mname(f.by)}`) : null),
          h('div', { class: 'f-answer' }, f.text ? h('div', { class: 'f-text' }, f.text) : null, f.drawing ? h('img', { src: f.drawing, class: 'f-draw' }) : null, !f.text && !f.drawing ? h('i', { class: 'muted' }, '(no answer)') : null),
          h('p', 'Wager: ', h('b', $m(f.wager)), h('span', { class: 'muted' }, ' (shown on board after judging)')),
          S.finalShow === 'answer' ? h('div', { class: 'judge-row' },
            h('button', { class: 'btn ok', onclick: () => A.judgeFinal(true) }, '✓ Correct (C)'),
            h('button', { class: 'btn bad', onclick: () => A.judgeFinal(false) }, '✗ Wrong (X)'))
            : h('button', { class: 'btn gold', onclick: A.nextFinal }, S.finalIdx < S.finalOrder.length - 1 ? 'Next player ▶ (Enter)' : 'Show winner ▶ (Enter)'));
      }
      const ranked = E.sortedPlayers(S).sort((a, b) => b.score - a.score);
      return h('div', { class: 'final-panel' },
        h('h2', { class: 'gold-text' }, '🏆 Game over'),
        h('ol', { class: 'standings' }, ranked.map(p => h('li', h('b', p.name), ' ', $m(p.score)))),
        h('button', { class: 'btn', onclick: endGame }, 'Close room'));
    });
  }

  function renderSide() {
    const ps = E.sortedPlayers(S);
    fill(el.side,
      h('div', { class: 'panel-head' }, h('h3', S.teamsMode ? `Teams (${ps.length})` : `Players (${ps.length})`),
        S.teamsMode ? (ps.length < 8 && h('button', { class: 'btn small', onclick: () => { E.addTeam(S); changed(); } }, '+ Team'))
          : h('button', { class: 'btn small', title: 'For someone without a phone. You buzz for them by clicking 🔔.', onclick: addLocal }, '+ Add')),
      h('div', { class: 'plist' }, ps.length ? ps.map(p => h('div', { class: 'prow' + (p.pid === S.active || p.pid === S.ddPid ? ' active' : '') + (p.connected ? '' : ' off') + (p.team ? ' teamrow' : ''), style: p.color ? { borderLeft: `5px solid ${p.color}` } : null },
        h('button', { class: 'crown' + (S.control === p.pid ? ' on' : ''), title: 'In control (picks next clue)', onclick: () => A.control(p.pid) }, '♛'),
        h('div', { class: 'pname' }, p.name, p.local ? h('span', { class: 'tag' }, 'no phone') : !p.connected ? h('span', { class: 'tag warn' }, 'offline') : null,
          p.team && h('div', { class: 'members' }, E.teamMembers(S, p.pid).map(memberChip))),
        h('button', { class: 'pscore' + (p.score < 0 ? ' neg' : ''), title: 'Click to edit score', onclick: () => editScore(p.pid) }, $m(p.score)),
        S.phase === 'clue' && !S.ddPid && h('button', { class: 'btn small ghost', title: `Buzz in for this ${unit}`, disabled: S.buzzes.some(b => b.pid === p.pid) || S.tried.includes(p.pid), onclick: () => A.manualBuzz(p.pid) }, '🔔'),
      )) : h('p', { class: 'muted' }, 'No players yet.')),
      h('div', { class: 'panel-head' }, h('h3', 'Score log'), h('button', { class: 'btn small', onclick: A.undo, disabled: !S.history.length }, '↶ Undo (U)')),
      h('div', { class: 'hist' }, S.history.slice(-8).reverse().map(x => h('div', { class: 'hrow' },
        h('b', pname(x.pid)), ' ', h('span', { class: x.after >= x.before ? 'ok-text' : 'bad-text' }, (x.after >= x.before ? '+' : '') + $m(x.after - x.before)),
        h('span', { class: 'muted small' }, ' ' + (x.reason || ''))))),
    );
  }

  function addLocal() {
    const inp = h('input', { placeholder: 'Name', maxlength: 20 });
    const m = modal('Add a player without a phone', h('form', { class: 'col gap', onsubmit: e => {
      e.preventDefault(); if (!inp.value.trim()) return;
      E.addLocalPlayer(S, inp.value.trim()); m.close(); changed();
    } }, inp, h('p', { class: 'muted' }, 'They answer out loud. When they shout/raise a hand, click 🔔 next to their name to put them in the buzz queue.'), h('button', { class: 'btn gold' }, 'Add')));
    inp.focus();
  }

  function editScore(pid) {
    const p = S.players[pid];
    const cur = h('b', { class: 'gold-text' }, $m(p.score));
    const amt = h('input', { type: 'number', step: 'any', inputmode: 'numeric', placeholder: 'e.g. 1, 50, 300', class: 'amt' });
    const exact = h('input', { type: 'number', step: 'any', value: p.score });
    const nameInp = h('input', { value: p.name, maxlength: 20 });
    const done = () => { m.close(); changed(); };
    const give = sign => {
      const n = Math.round(+amt.value);
      if (!n) { amt.focus(); return; }
      E.addScore(S, pid, sign * n, sign > 0 ? 'bonus' : 'penalty'); done();
    };
    amt.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); give(e.shiftKey ? -1 : 1); } });
    const m = modal(`${p.name} — ${$m(p.score)}`, h('div', { class: 'col gap' },
      h('h3', 'Give or take points'),
      h('div', { class: 'row gap-s' }, amt,
        h('button', { class: 'btn ok', onclick: () => give(1) }, '+ Give'),
        h('button', { class: 'btn bad', onclick: () => give(-1) }, '− Take')),
      h('div', { class: 'row gap-s wrap' }, [1, 5, 10, 50, 100, 500].map(d => h('button', { class: 'btn small', onclick: () => { amt.value = d; amt.focus(); } }, d))),
      h('h3', 'Set exact score'),
      h('div', { class: 'row gap-s' }, exact, h('button', { class: 'btn', onclick: () => {
        if (exact.value === '' || isNaN(+exact.value)) return;
        if (Math.round(+exact.value) !== p.score) E.overrideScore(S, pid, exact.value);
        done();
      } }, 'Set')),
      h('h3', 'Name'),
      h('div', { class: 'row gap-s' }, nameInp, h('button', { class: 'btn', onclick: () => { if (nameInp.value.trim()) p.name = nameInp.value.trim(); done(); } }, 'Rename')),
      h('div', { class: 'row space' }, h('span', { class: 'muted small' }, 'Every change goes in the score log and can be undone (U).'),
        h('button', { class: 'btn bad small', onclick: async () => {
          if (!(await ask(`Remove ${p.name} from the game?`))) return;
          p.team ? E.removeTeam(S, pid) : E.removePlayer(S, pid); done();
        } }, p.team ? 'Remove team' : 'Remove player'))));
    amt.focus();
  }

  function render() { renderHead(); renderBoard(); renderClue(); renderSide(); }
  render();

  // ---------- connection
  try {
    conn = await hostConnect(S.mode, S.code, {
      player(pid, d) { S.teamsMode ? E.upsertMember(S, pid, d) : E.upsertPlayer(S, pid, d); changed(); },
      buzz(pid, d) {
        const first = !S.buzzes.length;
        if (!E.receiveBuzz(S, E.entityOf(S, pid), d, pid)) return;
        changed();
        // Classic rules: lock the buzzers once the fairness window after the first buzz is over.
        if (first && S.settings.buzzMode !== 'queue') {
          const armId = S.armId;
          setTimeout(() => { if (S.armId === armId && E.closeBuzzWindow(S)) changed(); }, S.settings.fairnessMs + 30);
        }
      },
      final(pid, d) { if (E.receiveFinal(S, E.entityOf(S, pid), d, pid)) changed(); },
      status(t) { status = t; renderHead(); },
    });
  } catch (e) {
    status = 'Connection failed: ' + e.message;
    toast('Could not connect: ' + e.message, 6000);
  }
  changed();
}
