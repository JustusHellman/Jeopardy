// Player screen (phone or PC): buzzer, score, Final Jeopardy wager + typed/drawn answer.
import { h, fill, keyed, money, uid, toast, isTyping } from './util.js';
import { playerConnect, firebaseConfigured } from './net.js';
import { BUZZ_SOUNDS, SOUND_IDS, playBuzz, audioCtx } from './sfx.js';

export function playerView(root, code, query) {
  document.title = 'Jeopardy! — Play';
  const local = query.get('local') === '1' || !firebaseConfigured();
  const store = local ? sessionStorage : localStorage;
  // In test mode several "phones" share one browser, so each tab/frame gets its own identity.
  if (local && !window.name) window.name = 'p-' + uid();
  const KEY = local ? 'jeop-player-' + window.name : 'jeop-player';
  let me = {};
  try { me = JSON.parse(store.getItem(KEY)) || {}; } catch {}
  if (!me.pid) me.pid = uid();
  if (!me.sound) me.sound = SOUND_IDS[Math.floor(Math.random() * SOUND_IDS.length)];
  const saveMe = () => store.setItem(KEY, JSON.stringify(me));

  const codeInp = h('input', { class: 'code-in', maxlength: 4, placeholder: 'ABCD', value: code || '', autocapitalize: 'characters', autocomplete: 'off' });
  const nameInp = h('input', { maxlength: 20, placeholder: 'Your name', value: me.name || '', autocomplete: 'nickname' });
  const err = h('p', { class: 'bad-text' });
  fill(root, h('div', { class: 'player join-screen' },
    h('div', { class: 'p-logo' }, 'JEOPARDY!'),
    h('form', { class: 'col gap', onsubmit: async e => {
      e.preventDefault();
      const c = codeInp.value.trim().toUpperCase(), n = nameInp.value.trim();
      if (c.length !== 4) return err.textContent = 'Enter the 4-letter room code.';
      if (!n) return err.textContent = 'Enter your name.';
      me.name = n; me.code = c; saveMe();
      err.textContent = 'Joining…';
      try { await play(root, c, me, local); }
      catch (ex) { err.textContent = ex.message || String(ex); }
    } },
      h('label', 'Room code', codeInp), h('label', 'Name', nameInp),
      h('label', 'Your buzzer sound (tap to hear it)', soundPicker(me, () => saveMe())), err,
      h('button', { class: 'btn gold big' }, 'Join game'),
      local && h('p', { class: 'muted small' }, 'Test mode: only works in the same browser as the host.')),
  ));
  (code ? nameInp : codeInp).focus();
  // Reloaded the page (or phone went to sleep)? Rejoin the same room automatically, keeping your score.
  if (code && me.name && me.code === code) {
    err.textContent = 'Rejoining…';
    play(root, code, me, local).catch(ex => { err.textContent = ex.message || String(ex); });
  }
}

const fineMouse = matchMedia('(pointer: fine)').matches; // a PC with a mouse/keyboard

function soundPicker(me, onPick) {
  const grid = h('div', { class: 'sound-grid' });
  const draw = () => fill(grid, SOUND_IDS.map(id => h('button', { type: 'button', class: 'sound-btn' + (me.sound === id ? ' sel' : ''),
    onclick: () => { audioCtx(); playBuzz(id); me.sound = id; onPick(); draw(); } }, BUZZ_SOUNDS[id].label)));
  draw();
  return grid;
}

async function play(root, code, me, local) {
  let P = null;                 // latest public state
  const armSeen = {};           // armId -> performance.now() when this device first saw it armed
  let lockUntil = 0, buzzedArm = null, lockTimer = null;
  const fin = { wager: null, text: '', drawing: null };
  let status = '';
  let seenMissing = 0, clockOff = 0;

  const el = {
    title: h('div', { class: 'p-title' }),
    top: h('div', { class: 'p-top' }),
    teams: h('div', { class: 'p-teams' }),
    buzz: h('button', { class: 'buzz' }),
    msg: h('div', { class: 'p-msg' }),
    hint: h('div', { class: 'p-hint' }, h('kbd', 'Space'), ' also buzzes'),
    final: h('div', { class: 'p-final' }),
    scores: h('div', { class: 'p-scores' }),
  };
  const conn = await playerConnect(local ? 'local' : 'online', code, me.pid, {
    public(s) {
      if (!s) { if (P) { P = { ...P, phase: 'closed' }; render(); } return; }
      if (s.armed && s.armId && !armSeen[s.armId]) armSeen[s.armId] = performance.now();
      if (s.now) clockOff = s.now - Date.now(); // host clock vs this device (for the Final countdown)
      if (!s.phase?.startsWith('final') && s.phase !== 'end') { fin.wager = null; fin.text = ''; fin.drawing = null; }
      // My buzz won the turn: play my own buzzer sound on this phone, so the room hears who it was.
      const E2 = s.teamsMode ? s.members?.[me.pid]?.team : me.pid;
      const won = s.phase === 'clue' && !s.ddPid && s.active && s.active === E2 && (s.queueBy?.[s.queue?.indexOf(E2)] || E2) === me.pid;
      const wasWon = P && P.active === s.active && P.armId === s.armId && P.phase === 'clue';
      if (won && !wasWon && (s.settings?.buzzSoundOn || 'both') !== 'board') playBuzz(me.sound);
      P = s; render();
    },
    status(t) { status = t; render(); },
  });
  await conn.join({ name: me.name, sound: me.sound, ...(me.team && me.teamCode === code ? { team: me.team } : {}) });
  const saveMe = () => { try { (local ? sessionStorage : localStorage).setItem(local ? 'jeop-player-' + window.name : 'jeop-player', JSON.stringify(me)); } catch {} };
  const pickTeam = team => { me.team = team; me.teamCode = code; saveMe(); conn.join({ name: me.name, sound: me.sound, team }); };
  /** The scoring unit this phone plays for: itself, or its team. */
  const ent = () => P?.teamsMode ? P.members?.[me.pid]?.team || null : me.pid;
  history.replaceState(null, '', `#/play/${code}${local ? '?local=1' : ''}`);

  fill(root, h('div', { class: 'player' }, el.title, el.top, h('div', { class: 'p-buzz-wrap' }, el.buzz, el.msg, el.hint), el.teams, el.final, el.scores));

  const press = e => {
    e?.preventDefault?.();
    if (P && ['lobby', 'board'].includes(P.phase)) { audioCtx(); playBuzz(me.sound); return; } // try your sound between clues
    if (!P || P.phase !== 'clue' || P.ddPid) return;
    const now = performance.now();
    if (now < lockUntil) return;
    const E = ent();
    if (!E || P.tried?.includes(E) || P.queue?.includes(E) || buzzedArm === P.armId && P.armed) return;
    if (!P.armed && P.active) return; // someone else is answering: nothing happens, no penalty
    if (!P.armed) {
      lockUntil = now + (P.settings?.lockoutMs ?? 250);
      navigator.vibrate?.([30, 30, 30]);
      clearTimeout(lockTimer); lockTimer = setTimeout(render, (P.settings?.lockoutMs ?? 250) + 10);
      render(); return;
    }
    buzzedArm = P.armId;
    audioCtx(); // this tap unlocks sound, so the phone can play its buzzer when the buzz is accepted
    conn.buzz({ armId: P.armId, rt: Math.round(now - (armSeen[P.armId] ?? now)) });
    navigator.vibrate?.(60);
    render();
  };
  el.buzz.addEventListener('pointerdown', press);
  addEventListener('keydown', e => { if ((e.code === 'Space' || e.key === ' ') && !isTyping(e)) { e.preventDefault(); if (!e.repeat) press(e); } });

  const $m = n => money(n, P?.settings?.currency);

  function buzzState() {
    const name = pid => P.players?.[pid]?.name || P.allScores?.find(x => x.pid === pid)?.name || '?';
    const E = ent();
    const T = P.teamsMode;
    switch (P.phase) {
      case 'lobby': return ['idle', 'Get ready!', 'Waiting for the host to start. Tap to test your buzzer sound.'];
      case 'board': return ['idle', 'Waiting', P.control === E ? (T ? '♛ Your team picks the next clue!' : '♛ You pick the next clue!') : P.control ? `${name(P.control)} picks the next clue` : ''];
      case 'dd': return ['idle', 'Daily Double', P.ddPid === E ? (T ? 'Your team found it! Tell the host your wager.' : 'It’s yours! Tell the host your wager.') : `${name(P.ddPid)} found a Daily Double!`];
      case 'answer': return ['idle', '…', 'Look at the board'];
      case 'clue': {
        if (P.ddPid) return ['idle', 'Daily Double', P.ddPid === E ? (T ? 'Your team answers — out loud!' : 'Answer the host out loud!') : `${name(P.ddPid)} is answering`];
        if (P.tried?.includes(E)) return ['tried', 'Locked', T ? 'Your team answered wrong — wait for the next clue' : 'Wrong answer — wait for the next clue'];
        if (P.active === E) {
          const by = P.queueBy?.[P.queue.indexOf(E)];
          if (T && by && by !== me.pid) return ['turn', 'TEAM TURN!', `${P.members?.[by]?.name || 'A teammate'} buzzed — answer together!`];
          return ['turn', 'YOUR TURN!', 'Answer the host out loud'];
        }
        const pos = P.queue?.indexOf(E) ?? -1;
        if (pos >= 0) return ['queued', `#${pos + 1}`, P.active ? `${name(P.active)} is answering` : 'Buzzed!'];
        if (performance.now() < lockUntil) return ['early', 'Too early!', `Locked out for ${(P.settings?.lockoutMs ?? 250) / 1000} s`];
        if (P.armed) return ['armed', 'BUZZ!', P.active ? `${name(P.active)} is answering — buzz to get in line` : 'Tap fast!'];
        if (P.active) return ['tried', 'Locked', `${name(P.active)} is answering`];
        return ['wait', 'Wait…', 'Buzzers open when the host finishes reading'];
      }
      case 'closed': return ['idle', 'Game over', 'The host closed the room. Thanks for playing!'];
      default: return ['idle', 'Final Jeopardy', ''];
    }
  }

  function render() {
    if (!P) { el.msg.textContent = 'Waiting for host…'; return; }
    const mine = P.allScores?.find(x => x.pid === ent());
    const inGame = P.teamsMode ? !!P.members?.[me.pid] : !!mine;
    if (!inGame && P.phase !== 'closed') { seenMissing ||= Date.now(); } else seenMissing = 0;
    if (seenMissing && Date.now() - seenMissing > 2500) {
      fill(el.top); el.buzz.style.display = 'none'; el.hint.style.display = 'none'; keyed(el.final, 'none', () => null);
      el.msg.textContent = 'You are not in this game (the host may have removed you). Reload to join again.';
      return;
    }
    if (seenMissing) setTimeout(render, 2600);
    el.title.textContent = P.title || '';
    fill(el.top,
      h('div', { class: 'p-name' }, me.name, h('span', { class: 'muted small' }, ` · ${code}`),
        P.teamsMode && mine ? h('div', h('span', { class: 'p-team', style: { background: mine.color } }, mine.name)) : null),
      h('div', { class: 'p-score' + ((mine?.score || 0) < 0 ? ' neg' : '') }, $m(mine?.score || 0)),
      h('span', { class: 'dot ' + (/online|test/i.test(status) ? 'ok' : 'warn'), title: status }));
    const [cls, label, msg] = buzzState();
    const inFinal = P.phase?.startsWith('final') || P.phase === 'end';
    el.buzz.className = 'buzz ' + cls;
    el.buzz.style.display = inFinal ? 'none' : '';
    el.buzz.textContent = label;
    el.msg.textContent = inFinal ? '' : msg;
    el.hint.style.display = inFinal || !fineMouse ? 'none' : '';
    renderFinal(inFinal);
    renderTeams();
    fill(el.scores, h('div', { class: 'muted small' }, P.roundName || ''),
      ...(P.allScores || []).slice().sort((a, b) => b.score - a.score).map(p => h('div', { class: 'p-srow' + (p.pid === ent() ? ' me' : ''), style: p.color ? { borderLeft: `6px solid ${p.color}` } : null },
        h('span', p.name), h('b', { class: p.score < 0 ? 'bad-text' : '' }, $m(p.score)))));
  }

  function renderTeams() {
    const between = ['lobby', 'board'].includes(P.phase);
    const can = P.teamsMode && P.phase === 'lobby'; // team choice is locked once the game starts
    const k = between ? JSON.stringify([can, ent(), P.allScores?.map(t => [t.pid, t.name, t.color])]) : 'none';
    keyed(el.teams, k, () => between ? h('div', { class: 'col gap' },
      can && h('div', { class: 'col gap-s' },
        h('div', { class: 'muted small', style: { textAlign: 'center' } }, 'Your team (tap to switch)'),
        h('div', { class: 'team-pick' }, (P.allScores || []).map(t => h('button', { class: t.pid === ent() ? 'sel' : '', style: { background: t.color }, onclick: () => pickTeam(t.pid) }, t.name)))),
      h('details', { class: 'p-sound' }, h('summary', '🔊 Change my buzzer sound'),
        soundPicker(me, () => { saveMe(); conn.join({ name: me.name, sound: me.sound, ...(P.teamsMode && ent() ? { team: ent() } : {}) }); }))) : null);
  }

  let pendingUi = null;
  const myFinal = () => P?.final?.[ent()];

  function renderFinal(inFinal) {
    if (!inFinal) { keyed(el.final, 'none', () => null); return; }
    const myF = P.final?.[ent()];
    const mine = P.allScores?.find(x => x.pid === ent());
    const T = P.teamsMode;
    const mname = did => P.members?.[did]?.name || 'a teammate';
    if (!myF && P.phase !== 'end') return keyed(el.final, 'out', () => h('div', { class: 'card' }, h('h2', 'Final Jeopardy'), h('p', T ? 'Only teams with money left play Final Jeopardy — sit back and enjoy!' : 'Only players with money left play Final Jeopardy — sit back and enjoy!')));
    if (P.phase === 'final_cat') {
      return keyed(el.final, 'cat' + (myF.wagered ? 'done' : ''), () => {
        if (myF.wagered) return h('div', { class: 'card' }, h('h2', P.finalCat),
          h('p', { class: 'ok-text' }, `✓ Wager locked in: ${$m(myF.wager ?? fin.wager ?? 0)}` + (T && myF.wagerBy && myF.wagerBy !== me.pid ? ` (by ${mname(myF.wagerBy)})` : '')),
          h('p', { class: 'muted' }, 'Wait for the clue…'));
        const max = myF.max ?? Math.max(0, mine?.score || 0);
        const inp = h('input', { type: 'number', inputmode: 'numeric', min: 0, max, placeholder: `0 – ${max}` });
        return h('form', { class: 'card col gap', onsubmit: e => {
          e.preventDefault();
          const w = Math.round(+inp.value);
          if (!(w >= 0 && w <= max) || inp.value === '') return toast(`Wager between 0 and ${max}`);
          fin.wager = w; conn.final(fin);
        } },
          h('div', { class: 'muted' }, 'FINAL JEOPARDY — category:'), h('h2', P.finalCat),
          h('label', `${T ? 'Your team\u2019s' : 'Your'} wager (max ${$m(max)})`, inp),
          T && h('p', { class: 'muted small' }, 'Agree as a team — the first wager sent counts.'),
          h('button', { class: 'btn gold big' }, 'Lock in wager'));
      });
    }
    if (P.phase === 'final_clue') {
      keyed(el.final, 'clue', () => {
        // Explicit submit: the button shows clearly whether what you see is what the host has.
        let sent = JSON.stringify([fin.text, fin.drawing]);
        const isDirty = () => JSON.stringify([fin.text, fin.drawing]) !== sent;
        const status = h('div', { class: 'f-status' });
        const submit = h('button', { class: 'btn gold big', onclick: () => send() });
        const updateUi = () => {
          const empty = !fin.text.trim() && !fin.drawing;
          if (locked) return;
          const f = myFinal();
          const byOther = T && f?.answered && f.by && f.by !== me.pid;
          if (byOther && !(fin.text.trim() || fin.drawing)) {
            submit.className = 'btn ok big'; submit.textContent = `✓ ${mname(f.by)} submitted for your team`; submit.disabled = true;
            status.className = 'f-status ok'; status.textContent = 'If you submit your own answer, it replaces theirs.';
          } else if (byOther) {
            submit.className = 'btn gold big'; submit.disabled = false; submit.textContent = 'Submit (replaces teammate\u2019s)';
            status.className = 'f-status warn'; status.textContent = `${mname(f.by)} already submitted an answer for your team.`;
          } else if (!isDirty() && f?.answered) {
            submit.className = 'btn ok big'; submit.textContent = '✓ Answer submitted'; submit.disabled = true;
            status.className = 'f-status ok'; status.textContent = 'The host has your answer. You can still change it until time runs out.';
          } else {
            submit.className = 'btn gold big'; submit.disabled = empty;
            submit.textContent = myFinal()?.answered ? 'Submit changes' : 'Submit answer';
            status.className = 'f-status' + (myFinal()?.answered ? ' warn' : '');
            status.textContent = myFinal()?.answered ? '⚠ You changed your answer — tap Submit again or the host keeps the old one.' : empty ? 'Type or draw your answer, then tap Submit.' : 'Not submitted yet.';
          }
        };
        const send = () => { sent = JSON.stringify([fin.text, fin.drawing]); conn.final({ ...fin, t: Date.now() + clockOff }); status.textContent = 'Sending…'; };
        const ta = h('textarea', { rows: 2, maxlength: 300, placeholder: 'Type your answer… (What is…?)', value: fin.text, oninput: e => { fin.text = e.target.value; updateUi(); } });
        const pad = drawPad(data => { fin.drawing = data; updateUi(); });
        const countdown = h('div', { class: 'p-count' });
        const clearBtn = h('button', { type: 'button', class: 'btn small', onclick: () => pad.clear() }, 'Clear drawing');
        let locked = false;
        const tick = () => {
          if (!document.body.contains(countdown) || locked) return;
          const left = P.finalEnd ? Math.max(0, Math.ceil((P.finalEnd - (Date.now() + clockOff)) / 1000)) : null;
          countdown.textContent = left != null ? `⏱ ${left}s` : '';
          if (left === 0) {
            locked = true;
            // Safety net: unsent changes are handed in automatically when time runs out.
            const auto = isDirty() && (fin.text.trim() || fin.drawing);
            if (auto) { sent = JSON.stringify([fin.text, fin.drawing]); conn.final({ ...fin, t: Date.now() + clockOff }); }
            ta.disabled = true; pad.setEnabled(false); clearBtn.remove();
            submit.disabled = true; submit.className = 'btn big'; submit.textContent = '⏰ Time\u2019s up';
            status.className = 'f-status'; status.textContent = auto ? 'Your latest answer was handed in automatically.' : (myFinal()?.answered ? 'Your answer is locked in.' : 'No answer was submitted.');
            return;
          }
          setTimeout(tick, 250);
        };
        setTimeout(tick, 0);
        pendingUi = updateUi;
        updateUi();
        return h('div', { class: 'card col gap' },
          h('div', { class: 'row space' }, h('h2', P.finalCat), countdown),
          h('p', { class: 'muted small' }, 'Read the clue on the board. Type, draw, or both.'),
          ta, pad.el,
          h('div', { class: 'row space' }, clearBtn), submit, status);
      });
      pendingUi?.();
      return;
    }
    keyed(el.final, 'rev' + JSON.stringify(myF), () => h('div', { class: 'card' },
      h('h2', P.phase === 'end' ? 'Game over!' : 'Final Jeopardy'),
      myF?.result ? h('p', { class: myF.result === 'correct' ? 'ok-text' : 'bad-text' }, myF.result === 'correct' ? (T ? '✓ Your team got it!' : '✓ You got it!') : '✗ Not this time') : h('p', 'Watch the board for the reveal…')));
  }

  render();
}

function drawPad(onChange) {
  const W = 600, H = 300;
  const c = h('canvas', { width: W, height: H, class: 'pad' });
  const ctx = c.getContext('2d');
  const clear = () => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H); dirty = false; };
  let dirty = false, last = null, enabled = true;
  clear();
  ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#111';
  const pos = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height]; };
  c.addEventListener('pointerdown', e => { if (!enabled) return; c.setPointerCapture(e.pointerId); last = pos(e); ctx.beginPath(); ctx.arc(...last, 2, 0, 7); ctx.fillStyle = '#111'; ctx.fill(); });
  c.addEventListener('pointermove', e => {
    if (!last) return;
    const p = pos(e);
    ctx.beginPath(); ctx.moveTo(...last); ctx.lineTo(...p); ctx.stroke();
    last = p; dirty = true;
  });
  const end = () => { if (!last) return; last = null; dirty = true; onChange(c.toDataURL('image/png')); };
  c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
  return { el: c, clear: () => { clear(); onChange(null); }, setEnabled: v => { enabled = v; c.style.opacity = v ? '' : '.6'; } };
}
