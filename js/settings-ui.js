// Rules / settings form, used both in the editor (game defaults) and while hosting.
import { h } from './util.js';

const FIELDS = [
  ['Rules', null],
  ['dailyDoubles', 'Daily Doubles', 'bool'],
  ['ddPerRound', 'Random Daily Doubles per round (used when none are marked by hand), e.g. 1,2', 'list', 'dailyDoubles'],
  ['finalRound', 'Final Jeopardy', 'bool'],
  ['finalLowAllowed', 'Players with 0 or less may play Final Jeopardy too', 'bool', 'finalRound'],
  ['finalMinWager', 'Everyone may wager up to at least this much in Final (even with less money, or below 0)', 'num', ['finalRound', 'finalLowAllowed']],
  ['finalSeconds', 'Seconds to answer Final Jeopardy', 'num', 'finalRound'],
  ['negativeScores', 'Allow negative scores', 'bool'],
  ['rebound', 'After a wrong answer, the others get a chance to answer', 'bool'],
  ['lowestPicksNextRound', 'Lowest score picks first in a new round', 'bool'],
  ['Buzzers & timers', null],
  ['buzzMode', 'How buzzing works', 'choice', null, [['classic', 'Classic (TV rules): only the fastest buzz counts. On a wrong answer, buzzers re-open for the others'], ['queue', 'Queue: everyone who buzzes lines up. On a wrong answer, the next in line answers']]],
  ['lockoutMs', 'Early-buzz lockout (ms) — the show uses about 250', 'num'],
  ['fairnessMs', 'Fairness window (ms): buzzes this close together are ordered by reaction time', 'num'],
  ['buzzSeconds', 'Seconds to buzz after arming (0 = no timer)', 'num'],
  ['answerSeconds', 'Seconds to answer after buzzing (0 = no timer; the show uses about 5)', 'num'],
  ['Display', null],
  ['currency', 'Currency symbol (e.g. $, kr, €)', 'text'],
  ['showJoinOnBoard', 'Show room code + QR on the board', 'bool'],
  ['buzzSoundOn', 'Where should each player\u2019s buzzer sound play?', 'choice', null, [['both', 'On the buzzing phone and the board'], ['phones', 'Only on the buzzing phone (nice in the same room — you hear who buzzed)'], ['board', 'Only on the board (good over Discord)']]],
  ['sfx', 'Sound effects on the board (buzz, correct, wrong, time\u2019s up, Final ticking)', 'bool'],
];

/** Renders an editable form bound to `settings`. Calls onChange() after each edit.
 *  Options that depend on a switched-off rule are hidden. */
export function settingsForm(settings, onChange) {
  const form = h('div', { class: 'settings-form' });
  const draw = () => {
    form.replaceChildren(...FIELDS.filter(f => !f[3] || [].concat(f[3]).every(d => settings[d])).map(([k, label, type, dep, opts]) => {
      if (!label) return h('h3', k);
      let input;
      const cls = 'set-row' + (dep ? ' sub' + ([].concat(dep).length > 1 ? ' sub2' : '') : '');
      if (type === 'choice') {
        const cur = settings[k] || opts[0][0];
        return h('div', { class: 'set-choice' }, h('span', label), opts.map(([val, text]) => h('label', { class: 'check' },
          h('input', { type: 'radio', name: 'set-' + k, checked: cur === val, onchange: () => { settings[k] = val; onChange(); draw(); } }), h('span', text))));
      }
      if (type === 'bool') {
        input = h('input', { type: 'checkbox', checked: settings[k], onchange: e => { settings[k] = e.target.checked; onChange(); draw(); } });
        return h('label', { class: cls + ' check' }, input, h('span', label));
      }
      if (type === 'list') {
        input = h('input', { type: 'text', value: (settings[k] || []).join(','), onchange: e => {
          settings[k] = e.target.value.split(',').map(x => Math.max(0, parseInt(x) || 0)); onChange();
        } });
      } else if (type === 'num') {
        input = h('input', { type: 'number', min: 0, step: 'any', value: settings[k], onchange: e => { settings[k] = Math.max(0, Math.round(+e.target.value) || 0); e.target.value = settings[k]; onChange(); } });
      } else {
        input = h('input', { type: 'text', value: settings[k], maxlength: 4, onchange: e => { settings[k] = e.target.value.trim() || '$'; onChange(); } });
      }
      return h('label', { class: cls }, h('span', label), input);
    }));
  };
  draw();
  return form;
}

export function modal(title, body, { onClose, wide } = {}) {
  const close = () => { wrap.remove(); onClose?.(); };
  const wrap = h('div', { class: 'modal-wrap', onmousedown: e => e.target === wrap && close() },
    h('div', { class: 'modal' + (wide ? ' wide' : '') },
      h('div', { class: 'modal-head' }, h('h2', title), h('button', { class: 'btn ghost', onclick: close }, '✕')),
      h('div', { class: 'modal-body' }, body)));
  document.body.append(wrap);
  wrap.close = close;
  return wrap;
}

/** In-page replacement for confirm() (works inside embedded frames too). */
export function ask(text, okLabel = 'Yes') {
  return new Promise(res => {
    let done = false;
    const finish = v => { if (done) return; done = true; m.close(); res(v); };
    const m = modal('Are you sure?', h('div', { class: 'col gap' }, h('p', text),
      h('div', { class: 'row gap' },
        h('button', { class: 'btn gold', onclick: () => finish(true) }, okLabel),
        h('button', { class: 'btn', onclick: () => finish(false) }, 'Cancel'))), { onClose: () => finish(false) });
    m.querySelector('.btn.gold').focus();
  });
}

/** Dialog with several buttons. Resolves to the index clicked, or -1 if dismissed. */
export function choose(title, text, labels) {
  return new Promise(res => {
    let done = false;
    const finish = v => { if (done) return; done = true; m.close(); res(v); };
    const m = modal(title, h('div', { class: 'col gap' }, h('p', text),
      h('div', { class: 'row gap' }, labels.map((l, i) => h('button', { class: 'btn' + (i === 0 ? ' gold' : ''), onclick: () => finish(i) }, l)))),
      { onClose: () => finish(-1) });
    m.querySelector('.btn.gold')?.focus();
  });
}
