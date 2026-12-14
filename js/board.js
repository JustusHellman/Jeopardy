// The big public screen (TV / projector / Discord screen-share). Runs on the host computer.
import { h, fill, keyed, money } from './util.js';
import { getGame } from './db.js';
import * as E from './engine.js';
import { renderBlocks } from './blocks.js';
import { sfx, audioCtx, playBuzz } from './sfx.js';
import { qrSvg } from './qr.js';

export function boardView(root) {
  document.title = 'Jeopardy! — Board';
  const ch = new BroadcastChannel('jeop-board');
  let S = null, game = null, joinUrl = '', prev = null, started = false;
  let timesUpT = null;

  const el = {
    main: h('div', { class: 'bs-main' }),
    grid: h('div', { class: 'bs-grid' }),
    overlay: h('div', { class: 'bs-overlay' }),
    join: h('div', { class: 'bs-join' }),
    scores: h('div', { class: 'bs-scores' }),
  };
  el.main.append(el.grid, el.overlay);
  // Browsers only allow sound after someone clicks the page, so show a small hint until then.
  const soundHint = h('button', { class: 'bs-soundhint' }, '🔇 Click anywhere on this window to turn on sound');
  const fsBtn = h('button', { class: 'bs-fs', title: 'Fullscreen (or double-click / F11)' }, '⛶');
  const toggleFs = () => document.fullscreenElement ? document.exitFullscreen?.() : document.documentElement.requestFullscreen?.().catch(() => {});
  fsBtn.onclick = e => { e.stopPropagation(); toggleFs(); };
  const unlock = () => {
    audioCtx(); started = true; soundHint.remove(); ping();
    document.querySelectorAll('.bs-overlay audio, .bs-overlay video').forEach(m => m.paused && m.dataset.autoplay === '1' && m.play().catch(() => {}));
  };
  addEventListener('pointerdown', unlock);
  addEventListener('keydown', unlock);
  addEventListener('dblclick', toggleFs);
  fill(root, h('div', { class: 'board-screen' }, el.main, h('div', { class: 'bs-bottom' }, el.scores, el.join), soundHint, fsBtn));

  const waiting = h('div', { class: 'bs-wait' }, 'Waiting for the host… (start or resume a game in the host window)');
  el.grid.append(waiting);

  ch.onmessage = async ({ data }) => {
    if (data.t === 'reload') { game = null; return; }
    if (data.t !== 'state') return;
    const next = data.S;
    joinUrl = data.joinUrl;
    if (!game || game.id !== next.gameId) {
      game = await getGame(next.gameId);
      el.grid._key = null; el.overlay._key = null;
    }
    prev = S; S = next;
    sounds();
    render();
  };
  const ping = () => { try { ch.postMessage({ t: 'ping', sound: started }); } catch {} };
  ch.postMessage({ t: 'hello' });
  const pinger = setInterval(ping, 1000);
  addEventListener('pagehide', () => { try { ch.postMessage({ t: 'bye' }); } catch {} });
  addEventListener('hashchange', () => { clearInterval(pinger); ch.postMessage({ t: 'bye' }); ch.close(); }, { once: true });

  const $m = n => money(n, S?.settings?.currency);
  const pname = pid => S.players[pid]?.name || '?';

  let tickT = null;
  function sounds() {
    clearInterval(tickT);
    if (S.settings.sfx !== false && started && S.phase === 'final_clue' && S.timer?.kind === 'final') {
      // gentle clock ticking while players write their Final answers
      tickT = setInterval(() => { if (Date.now() < S.timer?.end) sfx.tick(); else clearInterval(tickT); }, 1000);
    }
    if (!prev || !started || S.settings.sfx === false) return;
    // Whoever gets the turn: play their personal buzzer sound
    if (S.active && S.active !== prev.active && !S.ddPid) {
      const b = S.buzzes.find(x => x.pid === S.active);
      const snd = b && E.soundOf(S, b.by || b.pid);
      if ((S.settings.buzzSoundOn || 'both') !== 'phones') snd ? playBuzz(snd) : sfx.buzz();
    }
    if (S.teamsMode || S.phase === 'lobby') {
      // a little "pop" when someone new joins the lobby
      const n = Object.keys(S.teamsMode ? S.members || {} : S.players).length;
      const n0 = Object.keys(prev.teamsMode ? prev.members || {} : prev.players).length;
      if (S.phase === 'lobby' && n > n0) sfx.reveal();
    }
    if (S.phase === 'dd' && prev.phase !== 'dd') sfx.dailyDouble();
    if (S.history.length > prev.history.length) {
      const x = S.history[S.history.length - 1];
      x.after >= x.before ? sfx.correct() : sfx.wrong();
    }
    if (S.armed && !prev.armed) sfx.armed();
    if (S.phase === 'end' && prev.phase !== 'end') sfx.fanfare();
    clearTimeout(timesUpT);
    if (S.timer) {
      const left = S.timer.end - Date.now();
      if (left > 0) timesUpT = setTimeout(() => sfx.timesUp(), left);
    }
  }

  function render() {
    if (!S || !game) return;
    if (S.phase === 'closed') { el.overlay.className = 'bs-overlay show'; keyed(el.overlay, 'closed', () => h('div', { class: 'bs-center' }, h('div', { class: 'bs-logo' }, 'Thanks for playing!'))); return; }
    renderGrid();
    renderOverlay();
    renderScores();
    renderJoin();
  }

  function renderGrid() {
    const round = game.rounds[S.round];
    if (!round) return;
    const k = JSON.stringify([S.round, S.used, game.updated, S.settings.currency]);
    keyed(el.grid, k, () => h('div', { class: 'bs-table', style: { gridTemplateColumns: `repeat(${round.categories.length}, 1fr)`, gridTemplateRows: `1.3fr repeat(${round.categories[0]?.clues.length || 5}, 1fr)` } },
      round.categories.map(c => h('div', { class: 'bs-cat' }, h('span', c.name))),
      round.categories[0]?.clues.map((_, i) => round.categories.map((cat, c) => {
        const used = S.used[E.key(S.round, c, i)] || !E.hasContent(cat.clues[i]);
        return h('div', { class: 'bs-cell' + (used ? ' used' : '') }, used ? '' : $m(cat.clues[i].value));
      })).flat()));
  }

  function timerBar() {
    if (!S.timer) return h('div', { class: 'tbar empty' });
    const left = Math.max(0, S.timer.end - Date.now());
    const bar = h('div', { class: 'tbar-fill', style: { width: (left / (S.timer.secs * 1000)) * 100 + '%', transitionDuration: left + 'ms' } });
    requestAnimationFrame(() => requestAnimationFrame(() => bar.style.width = '0%'));
    return h('div', { class: 'tbar' }, bar);
  }

  function renderOverlay() {
    const ph = S.phase;
    const show = ph !== 'board';
    el.overlay.className = 'bs-overlay' + (show ? ' show' : '') + (ph === 'dd' ? ' dd' : '');
    if (!show) { keyed(el.overlay, 'none', () => null); return; }
    const q = E.clueAt(game, S.cur);

    if (ph === 'lobby') {
      const k = JSON.stringify([S.showTitle, S.order.map(p => [S.players[p]?.name, S.players[p]?.color]), S.members, joinUrl]);
      return keyed(el.overlay, 'lobby' + k, () => h('div', { class: 'bs-center bs-lobby' },
        h('div', { class: 'bs-lobby-title' }, S.showTitle || S.title),
        h('div', { class: 'bs-lobby-join' },
          h('div', { class: 'qr', html: qrSvg(joinUrl) }),
          h('div', { class: 'col' },
            h('div', { class: 'bs-sub' }, 'Scan to join, or enter the code'),
            h('div', { class: 'bs-lobby-code' }, S.code),
            h('div', { class: 'bs-lobby-url' }, joinUrl.replace(/^https?:\/\//, '').replace(/\?local=1$/, '')))),
        S.teamsMode
          ? h('div', { class: 'bs-lobby-teams' }, S.order.map(pid => h('div', { class: 'bs-lobby-team', style: { background: S.players[pid].color } },
              h('b', S.players[pid].name),
              h('div', E.teamMembers(S, pid).map(m => h('span', { class: 'bs-chip' }, m.name))))))
          : h('div', { class: 'bs-lobby-players' }, S.order.length ? S.order.map(pid => h('span', { class: 'bs-chip big' }, S.players[pid].name)) : h('span', { class: 'bs-sub' }, 'Waiting for players…'))));
    }
    if (ph === 'dd') {
      return keyed(el.overlay, 'dd' + S.mediaTick, () => h('div', { class: 'bs-center' },
        h('div', { class: 'dd-splash' }, 'DAILY', h('br'), 'DOUBLE'),
        h('div', { class: 'bs-sub' }, S.ddPid ? `${pname(S.ddPid)}, how much will you wager?` : '')));
    }
    if (ph === 'clue' || ph === 'answer') {
      // keep the prompt (and any playing media) stable; only the dynamic parts update
      const fresh = keyed(el.overlay, 'clue' + JSON.stringify(S.cur) + S.mediaTick, () => h('div', { class: 'bs-clue' },
        h('div', { class: 'bs-clue-head' }),
        h('div', { class: 'bs-prompt' }, renderBlocks(q?.prompt, { mode: 'board' })),
        h('div', { class: 'bs-answer' }),
        h('div', { class: 'bs-clue-foot' })));
      const head = el.overlay.querySelector('.bs-clue-head');
      fill(head, h('span', S.cur.cat), h('span', { class: 'gold-text' }, S.ddPid ? `Daily Double · ${pname(S.ddPid)} · ${$m(S.ddWager)}` : $m(S.cur.value)));
      const ans = el.overlay.querySelector('.bs-answer');
      keyed(ans, ph + S.mediaTick, () => ph === 'answer' ? renderBlocks(q?.answer, { mode: 'board', autoplay: true }) : null);
      ans.classList.toggle('show', ph === 'answer');
      const foot = el.overlay.querySelector('.bs-clue-foot');
      fill(foot, 
        timerBar(),
        h('div', { class: 'bs-queue' },
          ph === 'clue' && !S.ddPid && !S.armed && !S.buzzes.length ? h('span', { class: 'bs-lock' }, '🔒') : null,
          ph === 'clue' && S.armed && !S.buzzes.length ? h('span', { class: 'bs-open' }, 'BUZZ NOW!') : null,
          ph === 'clue' ? S.buzzes.map((b, n) => h('span', {
            class: 'bs-q' + (b.pid === S.active ? ' active' : '') + (S.tried.includes(b.pid) ? ' tried' : ''),
            style: S.players[b.pid]?.color ? { borderBottom: `4px solid ${S.players[b.pid].color}` } : null,
          }, `${n + 1}. ${pname(b.pid)}`, S.teamsMode && b.by ? h('small', ` (${E.deviceName(S, b.by) || ''})`) : null)) : null));
      return fresh;
    }
    if (ph === 'final_cat') {
      return keyed(el.overlay, 'fcat', () => h('div', { class: 'bs-center' },
        h('div', { class: 'bs-final-title' }, 'FINAL JEOPARDY!'),
        h('div', { class: 'bs-final-cat' }, game.final?.category || ''),
        h('div', { class: 'bs-sub' }, 'Make your wagers on your phones')));
    }
    if (ph === 'final_clue') {
      keyed(el.overlay, 'fclue' + S.mediaTick, () => h('div', { class: 'bs-clue' },
        h('div', { class: 'bs-clue-head' }, h('span', 'FINAL JEOPARDY'), h('span', { class: 'gold-text' }, game.final?.category || '')),
        h('div', { class: 'bs-prompt' }, renderBlocks(game.final?.prompt, { mode: 'board' })),
        h('div', { class: 'bs-clue-foot' }, timerBar())));
      return;
    }
    if (ph === 'final_reveal') {
      const pid = S.finalOrder[S.finalIdx];
      const f = S.final[pid] || {};
      return keyed(el.overlay, 'frev' + S.finalIdx + S.finalShow, () => h('div', { class: 'bs-center bs-frev' },
        h('div', { class: 'bs-final-name' }, pname(pid), S.teamsMode && f.by ? h('div', { class: 'bs-sub' }, `answer from ${E.deviceName(S, f.by) || ''}`) : null),
        h('div', { class: 'bs-final-ans' },
          f.text ? h('div', { class: 'f-text' }, f.text) : null,
          f.drawing ? h('img', { src: f.drawing, class: 'f-draw' }) : null,
          !f.text && !f.drawing ? h('i', '(no answer)') : null),
        S.finalShow === 'wager'
          ? h('div', { class: 'bs-final-wager ' + (f.result === 'correct' ? 'ok' : 'bad') }, `${f.result === 'correct' ? '✓ +' : '✗ −'}${$m(f.wager)}`)
          : h('div', { class: 'bs-sub' }, '…')));
    }
    if (ph === 'end') {
      const ranked = E.sortedPlayers(S).sort((a, b) => b.score - a.score);
      return keyed(el.overlay, 'end' + JSON.stringify(ranked), () => h('div', { class: 'bs-center' },
        h('div', { class: 'bs-final-title' }, '🏆'),
        h('div', { class: 'bs-final-cat' }, ranked[0] ? `${ranked[0].name} wins!` : 'Game over'),
        h('ol', { class: 'bs-standings' }, ranked.map(p => h('li', h('span', p.name), h('b', $m(p.score)))))));
    }
  }

  function renderScores() {
    const ps = E.sortedPlayers(S);
    el.scores.parentElement.style.display = S.phase === 'lobby' ? 'none' : '';
    fill(el.scores, ...ps.map(p => h('div', {
      class: 'bs-player' + (p.pid === S.active || p.pid === S.ddPid ? ' active' : '') + (S.tried.includes(p.pid) ? ' tried' : ''),
      style: p.color ? { background: `linear-gradient(${p.color}, #0a1599)` } : null,
    },
      h('div', { class: 'bs-pscore' + (p.score < 0 ? ' neg' : '') }, $m(p.score)),
      h('div', { class: 'bs-pname' }, S.control === p.pid && S.phase === 'board' ? '♛ ' : '', p.name),
      p.team ? h('div', { class: 'bs-pmembers' }, E.teamMembers(S, p.pid).map(m => m.name).join(', ')) : null)));
    if (!ps.length) el.scores.append(h('div', { class: 'bs-noplayers' }, 'Waiting for players to join…'));
  }

  function renderJoin() {
    const show = S.settings.showJoinOnBoard && S.phase === 'board';
    el.join.className = 'bs-join' + (show ? ' show' : '');
    keyed(el.join, joinUrl + show, () => show ? h('div', { class: 'bs-join-in' },
      h('div', { class: 'qr', html: qrSvg(joinUrl) }),
      h('div', h('div', { class: 'muted' }, 'Join with code'), h('div', { class: 'code' }, S.code))) : null);
  }
}
