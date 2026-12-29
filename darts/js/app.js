import { dart, MISS, label, longLabel, value } from './darts.js';
import { checkout, minCheckoutDarts } from './checkout.js';
import * as E from './engine.js';
import { parseEntry } from './parse.js';
import { createBoard } from './board.js';
import { createVoice, voiceSupported } from './voice.js';

const STORE = 'darts-scorer:v1';
const MAX_PLAYERS = 8;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const wide = window.matchMedia('(min-width: 900px)');
const touch = window.matchMedia('(pointer: coarse)').matches;

const RULES = {
  x01: ['Each player starts on the chosen score and counts down to exactly zero.', 'Double out: the winning dart must land in a double or the bullseye. Master out also allows a treble. Straight out allows any dart.', 'You bust if you go below zero, leave 1 (unless straight out), or reach zero on the wrong dart. Your score goes back to where the visit started.', 'The first throw alternates each leg. Averages are points per three darts.'],
  clock: ['Hit the numbers 1 to 20 in order, then the bull if that option is on.', 'Any part of the number counts. With skipping on, a double moves you on two numbers and a treble three.', 'The first player to finish wins.'],
  killer: ['Each player owns one number and starts with the same number of lives.', 'Hit your own number to become a Killer. After that, each hit on a rival\'s number takes one of their lives.', 'By default only doubles count. The last player standing wins.'],
  cricket: ['Only 15 to 20 and the bull are in play. Singles score one mark, doubles two and trebles three.', 'Three marks close a number. Further hits on it score points until every opponent has closed it too.', 'Close every number with at least as many points as your opponents to win.'],
  shanghai: ['In round 1 everyone aims at 1, in round 2 at 2, and so on. Only that number scores.', 'Hit the single, double and treble in one visit for a Shanghai and an instant win.', 'Otherwise the highest score after the last round wins.'],
  bobs27: ['Start on 27 and work through D1 to D20, finishing on the bullseye.', 'Each hit adds the value of that double. Miss with all three darts and that value is taken off.', 'Drop to zero or below and you are out. The highest score at the end wins.'],
  halveit: ['Start on 40. The targets are 15, 16, any double, 17, 18, any treble, 19, 20 and the bull.', 'Hits on the target add their value. Miss with all three darts and your score is halved, rounding up.', 'The highest score after nine rounds wins.'],
};

// ---------- storage ----------
function load() {
  try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; }
}
const saved = load();
const store = {
  match: saved.match && saved.match.config && Array.isArray(saved.match.events) ? saved.match : null,
  setup: { ...E.DEFAULTS, players: ['Player 1', 'Player 2'], ...(saved.setup || {}) },
  known: saved.known || [],
  results: saved.results || [],
  prefs: { mode: 'board', kind: 'total', handsFree: false, confirm: false, guide: true, ...(saved.prefs || {}) },
};
function save() {
  try { localStorage.setItem(STORE, JSON.stringify(store)); } catch { /* storage unavailable */ }
}

let state = null;
let mult = 1;
let keypadSig = '';

// ---------- setup screen ----------
const choice = (name, options, cur) => `<div class="seg" role="group">${options.map(([v, t]) =>
  `<button type="button" data-set="${name}" data-val="${v}" aria-pressed="${String(cur) === String(v)}">${t}</button>`).join('')}</div>`;
const toggle = (name, text, hint = '') => `<label class="toggle"><span><b>${text}</b>${hint ? `<small>${hint}</small>` : ''}</span><input type="checkbox" data-toggle="${name}" ${store.setup[name] ? 'checked' : ''}><i></i></label>`;
const stepper = (name, text, min, max) => `<div class="field row"><span class="field-label">${text}</span><div class="stepper"><button type="button" data-step="${name}" data-d="-1" data-min="${min}" data-max="${max}" aria-label="Fewer: ${text}">−</button><output>${store.setup[name]}</output><button type="button" data-step="${name}" data-d="1" data-min="${min}" data-max="${max}" aria-label="More: ${text}">+</button></div></div>`;
const field = (text, body) => `<div class="field"><span class="field-label">${text}</span>${body}</div>`;

function optionsHtml() {
  const c = store.setup;
  switch (c.game) {
    case 'x01': return [
      field('Starting score', choice('start', [101, 201, 301, 501, 701, 1001].map((n) => [n, n]), c.start) +
        `<label class="custom"><span>Custom</span><input type="number" inputmode="numeric" id="custom-start" min="2" max="10001" value="${c.start}"></label>`),
      field('Finish', choice('out', [['double', 'Double out'], ['master', 'Master out'], ['straight', 'Straight out']], c.out)),
      stepper('legs', c.sets > 1 ? 'Legs to win a set' : 'Legs to win', 1, 21),
      stepper('sets', 'Sets to win', 1, 13),
      `<p class="hint">${c.sets > 1 ? `Sets play: first to ${c.sets} sets.` : `Match play: first to ${c.legs} leg${c.legs > 1 ? 's' : ''}. Raise sets above 1 for sets play.`}</p>`,
      toggle('doubleIn', 'Double in', 'Scoring starts once you hit a double'),
    ].join('');
    case 'clock': return toggle('clockBull', 'Finish on the bull') + toggle('clockSkip', 'Doubles and trebles skip ahead', 'A double moves you on 2, a treble 3');
    case 'killer': return [
      stepper('killerLives', 'Lives each', 1, 9),
      field('What counts', choice('killerAny', [['false', 'Doubles only'], ['true', 'Whole number']], c.killerAny)),
      field('Numbers', choice('killerAssign', [['random', 'Random'], ['throw', 'Throw for them']], c.killerAssign)),
      toggle('killerSelf', 'Hitting your own number costs a life', 'Once you are a Killer'),
    ].join('');
    case 'shanghai': return field('Rounds', choice('shanghaiRounds', [[7, '1–7'], [10, '1–10'], [20, '1–20']], c.shanghaiRounds));
    default: return '';
  }
}

function renderSetup() {
  const c = store.setup;
  const g = E.GAMES[c.game];
  const suggestions = store.known.filter((n) => !c.players.includes(n)).slice(0, 8);
  const resumable = store.match && state && !state.over;
  $('setup').innerHTML = `
  <div class="setup-head">
    <h1>Game on.</h1>
    <p>Pick a game, add your players and step up to the oche.</p>
    ${resumable ? `<button class="btn resume" data-action="resume">Resume ${esc(E.describe(state.cfg).title)} · ${state.players.map((p) => esc(p.name)).join(' v ')}</button>` : ''}
  </div>
  <div class="setup-grid">
    <section class="card">
      <h2>Game</h2>
      <div class="games">${Object.entries(E.GAMES).map(([id, x]) => `
        <button type="button" class="game-card" data-game="${id}" aria-pressed="${c.game === id}">
          <b>${id === 'x01' ? `${c.start} <em>X01</em>` : x.name}</b><small>${x.blurb}</small>
        </button>`).join('')}</div>
      <div class="options">${optionsHtml()}</div>
      <details class="rules"><summary>How to play ${c.game === 'x01' ? 'X01' : g.name}</summary><ul>${RULES[c.game].map((r) => `<li>${r}</li>`).join('')}</ul></details>
    </section>
    <section class="card players-card">
      <h2>Players <span class="muted">${c.players.length}/${MAX_PLAYERS}</span></h2>
      <ol class="player-list">${c.players.map((n, i) => `
        <li><span class="dot c${i}"></span>
          <input type="text" value="${esc(n)}" data-player="${i}" maxlength="16" aria-label="Player ${i + 1} name" placeholder="Player ${i + 1}">
          <button type="button" class="icon-btn" data-up="${i}" aria-label="Move up" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button type="button" class="icon-btn" data-remove="${i}" aria-label="Remove player" ${c.players.length === 1 ? 'disabled' : ''}>✕</button>
        </li>`).join('')}</ol>
      <div class="row-btns">
        <button type="button" class="btn" data-action="add-player" ${c.players.length >= MAX_PLAYERS ? 'disabled' : ''}>+ Add player</button>
        <button type="button" class="btn ghost" data-action="shuffle" ${c.players.length < 2 ? 'disabled' : ''}>Shuffle order</button>
      </div>
      ${suggestions.length ? `<div class="chips"><span class="muted">Recent:</span>${suggestions.map((n) => `<button type="button" class="chip" data-known="${esc(n)}">+ ${esc(n)}</button>`).join('')}</div>` : ''}
      <p class="hint">The first player throws first.</p>
      <p class="entry-error" id="setup-error" role="alert">${c.players.length < g.min ? `${g.name} needs at least ${g.min} players.` : ''}</p>
      <button class="btn primary big" data-action="start" ${c.players.length < g.min ? 'disabled' : ''}>Start ${c.game === 'x01' ? c.start : g.name}</button>
      ${store.results.length ? `<div class="recent"><h3>Recent games</h3><ul>${store.results.slice(0, 5).map((r) => `<li><b>${esc(r.title)}</b><span>${esc(r.summary)}</span><small>${esc(new Date(r.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))}</small></li>`).join('')}</ul><button class="link" data-action="clear-results">Clear history</button></div>` : ''}
    </section>
  </div>`;
}

const shuffled = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };

$('setup').addEventListener('input', (ev) => {
  const t = ev.target;
  if (t.dataset.player !== undefined) { store.setup.players[+t.dataset.player] = t.value; save(); }
  if (t.id === 'custom-start') {
    const n = Number(t.value);
    const ok = Number.isInteger(n) && n >= 2 && n <= 10001;
    $('setup-error').textContent = ok ? '' : 'Choose a starting score from 2 to 10001.';
    document.querySelector('[data-action="start"]').disabled = !ok;
    if (ok) {
      store.setup.start = n; save();
      document.querySelector('[data-action="start"]').textContent = `Start ${n}`;
      document.querySelector('[data-game="x01"] b').firstChild.textContent = `${n} `;
      document.querySelectorAll('[data-set="start"]').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.val === n));
    }
  }
});
$('setup').addEventListener('focusin', (ev) => {
  if (ev.target.dataset.player !== undefined && /^Player \d$/.test(ev.target.value)) ev.target.select();
});
$('setup').addEventListener('change', (ev) => {
  const k = ev.target.dataset.toggle;
  if (k) { store.setup[k] = ev.target.checked; save(); }
});
$('setup').addEventListener('click', (ev) => {
  const b = ev.target.closest('button');
  if (!b) return;
  const c = store.setup, d = b.dataset;
  if (d.game) c.game = d.game;
  else if (d.set) c[d.set] = d.val === 'true' ? true : d.val === 'false' ? false : /^\d+$/.test(d.val) ? +d.val : d.val;
  else if (d.step) c[d.step] = Math.min(+d.max, Math.max(+d.min, c[d.step] + +d.d));
  else if (d.up) { const i = +d.up; [c.players[i - 1], c.players[i]] = [c.players[i], c.players[i - 1]]; }
  else if (d.remove) c.players.splice(+d.remove, 1);
  else if (d.known) {
    const slot = c.players.findIndex((n) => /^Player \d$/.test(n) || !n.trim());
    if (slot >= 0) c.players[slot] = d.known;
    else if (c.players.length < MAX_PLAYERS) c.players.push(d.known);
  } else if (d.action === 'add-player') {
    let k = c.players.length + 1;
    while (c.players.includes(`Player ${k}`)) k++;
    c.players.push(`Player ${k}`);
    save(); renderSetup();
    document.querySelector(`[data-player="${c.players.length - 1}"]`).focus();
    return;
  } else if (d.action === 'shuffle') c.players = shuffled(c.players);
  else if (d.action === 'clear-results') store.results = [];
  else if (d.action === 'start') return startMatch();
  else if (d.action === 'resume') return showGame();
  else return;
  save();
  renderSetup();
});

function startMatch(config) {
  if (!config) {
    const seen = {};
    const players = store.setup.players.map((n, i) => {
      let name = n.trim() || `Player ${i + 1}`;
      seen[name] = (seen[name] || 0) + 1;
      return seen[name] > 1 ? `${name} (${seen[name]})` : name;
    });
    store.setup.players = players;
    store.known = [...new Set([...players.filter((n) => !/^Player \d$/.test(n)), ...store.known])].slice(0, 16);
    config = { ...store.setup, players, first: 0 };
  }
  config = { ...config, killerNumbers: shuffled(Array.from({ length: 20 }, (_, i) => i + 1)).slice(0, config.players.length) };
  store.match = { id: Date.now(), config, events: [], acked: 0 };
  state = E.replay(store.match);
  save();
  showGame();
}

// ---------- screens ----------
function showSetup() {
  voice.stop();
  hideToast();
  closeModal();
  $('game').hidden = true;
  $('game-actions').hidden = true;
  $('setup').hidden = false;
  $('match-sub').textContent = 'Darts scorer';
  renderSetup();
  window.scrollTo(0, 0);
}

function showGame() {
  hideToast();
  mult = 1;
  input.value = '';
  setError('');
  $('setup').hidden = true;
  $('game').hidden = false;
  $('game-actions').hidden = false;
  keypadSig = '';
  voiceMsg = { heard: '', result: '', error: '' };
  pending = null;
  renderVoice();
  render();
  window.scrollTo(0, 0);
  maybeShowResult();
}

// ---------- playing ----------
function submit(e, { quiet = false } = {}) {
  const err = E.validate(state, e);
  if (err) { if (!quiet) toast(err, 'bust'); return err; }
  const before = state.turn;
  store.match.events.push(e);
  state = E.replay(store.match);
  if (state.over) recordResult();
  save();
  setError('');
  render(before !== state.turn);
  const ev = state.lastEvent;
  if (ev && ev.kind !== 'leg' && !state.over) toast(ev.text, ev.kind);
  maybeShowResult();
  return null;
}

const throwDart = (d) => submit({ type: 'dart', n: d.n, m: d.m });

function undo() {
  if (!store.match.events.length) return;
  store.match.events.pop();
  state = E.replay(store.match);
  store.match.acked = Math.min(store.match.acked, state.legsPlayed);
  store.results = store.results.filter((r) => r.id !== store.match.id);
  save();
  closeModal();
  hideToast();
  setError('');
  render();
}

function resultTitle() {
  const w = state.winners.map((i) => state.players[i].name);
  if (!w.length) return state.players.length === 1 ? `${state.players[0].name} is out` : 'Everyone is out';
  if (w.length > 1) return `Draw: ${w.join(' & ')}`;
  if (state.players.length === 1) return `${w[0]} finished!`;
  return `${w[0]} wins!`;
}

function scoreline() {
  if (state.cfg.game !== 'x01') return '';
  if (state.players.length === 1) return `${state.lastLeg.darts} darts`;
  return state.players.map((p) => (state.cfg.sets > 1 ? p.sets : p.legs)).join('–');
}

function recordResult() {
  const line = scoreline();
  store.results = [{ id: store.match.id, at: Date.now(), title: E.describe(state.cfg).title, summary: resultTitle() + (line ? ` (${line})` : '') },
    ...store.results.filter((r) => r.id !== store.match.id)].slice(0, 10);
}

/** Applies parsed input from typing or speech. Returns an error string or null. */
function applyParsed(r) {
  if (r.type === 'error') return r.message;
  if (r.type === 'command') {
    if (r.command === 'undo') {
      if (!store.match.events.length) return 'Nothing to undo.';
      undo(); return null;
    }
    if (legPending()) { ackLeg(); if (r.command === 'skip') return null; }
    if (r.command === 'skip') return submit({ type: 'skip' }, { quiet: true });
    if (r.command === 'bust') return submit({ type: 'bust' }, { quiet: true });
    if (r.command === 'checkout') {
      if (state.cfg.game !== 'x01') return 'That only works in X01 games.';
      return enterTotal(E.current(state).score);
    }
  }
  if (legPending()) ackLeg();
  if (state.over) return 'This game has finished.';
  if (r.type === 'visit') return enterTotal(r.total);
  const left = E.dartsLeft(state);
  if (r.darts.length > left) return `Only ${left} dart${left > 1 ? 's' : ''} left in this visit.`;
  for (const d of r.darts) { const err = E.validate(state, { type: 'dart', ...d }); if (err) return err; }
  const turn = state.turn, legs = state.legsPlayed;
  for (const d of r.darts) {
    submit({ type: 'dart', n: d.n, m: d.m }, { quiet: true });
    if (state.over || state.turn !== turn || state.legsPlayed !== legs || !state.visit.length) break;
  }
  return null;
}

function enterTotal(total) {
  const e = { type: 'visit', total };
  const err = E.validate(state, e);
  if (err) return err;
  const left = E.current(state).score;
  if (total === left) {
    const min = minCheckoutDarts(total, state.cfg.out);
    if (min === 3) return submit({ ...e, darts: 3 }, { quiet: true });
    const guess = (checkout(total, 3, state.cfg.out) || []).length || min;
    openModal(`<h2>Checkout ${total}!</h2><p>How many darts did ${esc(E.current(state).name)} use?</p>
      <div class="pick">${[1, 2, 3].map((k) => `<button class="btn ${k === guess ? 'primary' : ''}" data-used="${k}" ${k < min ? 'disabled' : ''}>${k} dart${k > 1 ? 's' : ''}</button>`).join('')}</div>
      <div class="modal-actions"><button class="btn ghost" data-action="close">Cancel</button></div>`, 'used');
    modal.querySelector('.primary').focus();
    modal.dataset.total = total;
    return null;
  }
  return submit(e, { quiet: true });
}

// ---------- rendering ----------
const board = createBoard($('board-wrap'), (d) => { if (!state.over) throwDart(d); });

function render(turnChanged = false) {
  const s = state, cfg = s.cfg;
  const info = E.describe(cfg);
  $('match-sub').textContent = `${info.title} · ${info.sub}`;
  renderScores();
  const g = E.guidance(s);
  renderGuide(g);
  board.setTargets(store.prefs.guide ? g.targets : []);
  board.setHits(s.visit);

  const n = s.phase === 'assign' ? 1 : 3;
  $('slots').innerHTML = Array.from({ length: n }, (_, i) => {
    const d = s.visit[i];
    return `<li class="${d ? 'filled' : i === s.visit.length ? 'now' : ''}" title="${d ? longLabel(d) : `Dart ${i + 1}`}">${d ? label(d) : i + 1}</li>`;
  }).join('');
  $('btn-undo').disabled = !store.match.events.length;
  $('btn-miss').disabled = $('btn-skip').disabled = s.over || s.phase === 'assign';

  renderMode();
  renderKeypad(g);
  renderExtra();
  if (turnChanged) {
    const card = $('scoreboard').querySelector('.active');
    const sb = $('scoreboard');
    if (card && sb.scrollWidth > sb.clientWidth) sb.scrollTo({ left: card.offsetLeft - sb.offsetLeft - 12, behavior: 'smooth' });
  }
}

function renderScores() {
  const s = state, cfg = s.cfg;
  const sb = $('scoreboard');
  sb.dataset.count = Math.min(s.players.length, 5);
  sb.innerHTML = s.players.map((p) => {
    const h = E.headline(s, p);
    const active = !s.over && p.i === s.turn;
    let tally = '';
    if (cfg.game === 'x01') {
      tally = `<span class="tally">${cfg.sets > 1 ? `<span><small>Sets</small>${p.sets}</span>` : ''}<span><small>Legs</small>${p.legs}</span></span>`;
    } else if (cfg.game === 'killer') {
      tally = `<span class="lives" aria-label="${p.lives} lives">${cfg.killerLives <= 5 ? '♥'.repeat(p.lives) + `<i>${'♥'.repeat(cfg.killerLives - p.lives)}</i>` : `♥ × ${p.lives}`}</span>`;
    }
    const big = cfg.game === 'killer' ? (p.num ? `${cfg.killerAny ? '' : 'D'}${p.num}` : '?') : h.big;
    const stat = cfg.game === 'killer' ? (p.out ? 'Knocked out' : p.killer ? 'Killer' : 'Not armed') : h.stat;
    return `<div class="pcard c${p.i} ${active ? 'active' : ''} ${p.out ? 'out' : ''} ${p.killer && !p.out ? 'armed' : ''}" ${active ? 'aria-current="true"' : ''}>
      <div class="pname"><span class="dot c${p.i}"></span><span class="nm">${esc(p.name)}</span>${active ? '<span class="throwing">To throw</span>' : ''}</div>
      <div class="pscore">${big}</div>
      <div class="pmeta"><span class="pstat">${stat}</span>${tally}</div>
      <div class="plast">${p.last ? `Last: ${esc(p.last)}` : '&nbsp;'}</div>
    </div>`;
  }).join('');
}

function renderGuide(g) {
  const el = $('guide');
  const p = E.current(state);
  el.className = `guide ${g.kind}`;
  let body;
  if (state.over) body = `<b>${esc(resultTitle())}</b><button class="btn small" data-action="result">Result</button>`;
  else if (g.kind === 'checkout') {
    body = `<span class="gtitle">${g.title}</span><ol class="route">${g.route.map((d, i) =>
      `<li class="${i === 0 ? 'first' : ''}" title="${longLabel(d)}"><i>${i + 1}</i>${label(d)}</li>`).join('')}</ol>`;
  } else {
    body = `<span class="gtitle">${esc(g.title)}</span>`;
  }
  const eye = state.over ? '' : `<button class="eye" data-action="guide" aria-pressed="${store.prefs.guide}" title="Highlight targets on the board" aria-label="Highlight targets on the board"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>${store.prefs.guide ? '' : '<path d="M4 4l16 16"/>'}</svg></button>`;
  const sofar = !state.over && state.cfg.game === 'x01' && state.visit.length ? `<span class="sofar"><small>Visit</small> ${E.visitTotal(state)}</span>` : '';
  el.innerHTML = `<span class="who"><span class="dot c${p.i}"></span>${state.over ? 'Game over' : esc(p.name)}</span><div class="gbody">${body}</div>${sofar}${eye}`;
}

function mode() {
  const m = store.prefs.mode;
  return wide.matches && m === 'board' ? 'type' : m;
}
// Once a dart is in, the rest of that visit is entered dart by dart.
const kind = () => (state.cfg.game === 'x01' && !state.visit.length ? store.prefs.kind : 'darts');

function renderMode() {
  const m = mode();
  $('game').dataset.mode = m;
  $('game').dataset.game = state.cfg.game;
  document.querySelectorAll('[data-mode]').forEach((b) => { if (b.tagName === 'BUTTON') b.setAttribute('aria-selected', b.dataset.mode === m); });
  $('panel-type').hidden = m !== 'type';
  $('panel-voice').hidden = m !== 'voice';
  $('type-kind').hidden = state.cfg.game !== 'x01';
  document.querySelectorAll('[data-kind]').forEach((b) => {
    b.setAttribute('aria-pressed', b.dataset.kind === kind());
    if (b.dataset.kind === 'total') { b.disabled = state.visit.length > 0; b.title = b.disabled ? 'Finish or undo the current visit first' : ''; }
  });
  const input = $('entry-input');
  input.placeholder = kind() === 'total' ? 'Visit total, e.g. 85' : 'e.g. T20, D16, 5, Bull';
  // On touch screens the on-screen keypad does the typing.
  input.inputMode = touch ? 'none' : kind() === 'total' ? 'numeric' : 'text';
  input.disabled = state.over;
}

function renderKeypad(g) {
  const k = kind();
  const sig = JSON.stringify([k, mult, g.quick, state.cfg.game, state.over, state.phase]);
  if (sig === keypadSig) return;
  keypadSig = sig;
  const pad = $('keypad');
  pad.classList.toggle('disabled', state.over);
  if (k === 'total') {
    pad.innerHTML = `<div class="quick">${[26, 41, 45, 60, 81, 85, 100, 140, 180].map((n) => `<button class="key q" data-total="${n}">${n}</button>`).join('')}<button class="key q warn" data-action="bust">Bust</button></div>
      <div class="numpad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button class="key" data-digit="${n}">${n}</button>`).join('')}
      <button class="key" data-total="0"><small class="word">No score</small></button><button class="key" data-digit="0">0</button><button class="key" data-digit="back" aria-label="Delete">⌫</button></div>`;
    return;
  }
  const quick = g.quick.length ? `<div class="quick wrap">${g.quick.map((q) => `<button class="key q hit" data-dart="${q.d.n},${q.d.m}">${esc(q.text)}</button>`).join('')}<button class="key q" data-dart="0,0">Miss</button></div>` : '';
  pad.innerHTML = `${quick}<div class="seg mult">${[[1, 'Single'], [2, 'Double'], [3, 'Treble']].map(([m, t]) => `<button data-mult="${m}" aria-pressed="${mult === m}">${t}</button>`).join('')}</div>
    <div class="dartpad">${Array.from({ length: 20 }, (_, i) => `<button class="key m${mult}" data-dart="${i + 1},${mult}">${mult > 1 ? `<small>${mult === 2 ? 'D' : 'T'}</small>` : ''}${i + 1}</button>`).join('')}
    <button class="key span2" data-dart="25,1">25</button><button class="key span2" data-dart="25,2">Bull</button><button class="key" data-dart="0,0">Miss</button></div>`;
}

function renderExtra() {
  const s = state;
  let html = '';
  $('marks').hidden = s.cfg.game !== 'cricket';
  if (s.cfg.game === 'cricket') {
    const mark = ['', '/', '✕', '⊗'];
    html += `<div class="card cricket"><table><thead><tr><th></th>${s.players.map((p) => `<th class="${p.i === s.turn ? 'on' : ''}"><span class="dot c${p.i}"></span>${esc(p.name)}</th>`).join('')}</tr></thead><tbody>
      ${E.CRICKET_NUMBERS.map((n) => `<tr class="${s.players.every((p) => p.cricket[n] === 3) ? 'dead' : ''}"><th>${n === 25 ? 'Bull' : n}</th>${s.players.map((p) => `<td class="${p.i === s.turn ? 'on' : ''}" aria-label="${p.cricket[n]} marks">${mark[p.cricket[n]]}</td>`).join('')}</tr>`).join('')}
      </tbody></table></div>`;
  }
  $('marks').innerHTML = html;
  html = '';
  const recent = s.history.slice(-8).reverse();
  html += `<div class="card log"><h3>Recent visits</h3>${recent.length ? `<ul>${recent.map((h) => `<li><span class="dot c${h.player}"></span><span class="nm">${esc(s.players[h.player].name)}</span><span class="ld">${esc(h.darts)}</span><b>${esc(h.text)}</b><small>${esc(h.detail)}</small></li>`).join('')}</ul>` : '<p class="muted">Scores will appear here.</p>'}</div>`;
  $('extra').innerHTML = html;
}

// ---------- typing ----------
const input = $('entry-input');
function setError(msg) { $('entry-error').textContent = msg || ''; }

$('entry-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const text = input.value.trim();
  if (!text) return setError(kind() === 'total' ? 'Enter the visit total.' : 'Enter a dart, such as T20.');
  const err = applyParsed(parseEntry(text, kind()));
  if (err) { setError(err); input.select(); return; }
  input.value = '';
});
input.addEventListener('input', () => setError(''));

$('keypad').addEventListener('click', (ev) => {
  const b = ev.target.closest('button');
  if (!b || state.over) return;
  const d = b.dataset;
  if (d.digit) {
    input.value = d.digit === 'back' ? input.value.slice(0, -1) : (input.value + d.digit).slice(0, 3);
    setError('');
  } else if (d.total) {
    const err = enterTotal(+d.total);
    setError(err);
    if (!err) input.value = '';
  } else if (d.mult) {
    mult = +d.mult;
    renderKeypad(E.guidance(state));
  } else if (d.dart) {
    const [n, m] = d.dart.split(',').map(Number);
    mult = 1;
    throwDart(n ? dart(n, m) : MISS);
    renderKeypad(E.guidance(state));
  }
});

document.addEventListener('keydown', (ev) => {
  if ($('game').hidden || modal.open) return;
  const typing = ev.target === input;
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z' && !(typing && input.value)) { ev.preventDefault(); undo(); return; }
  if (typing || ev.ctrlKey || ev.metaKey || ev.altKey || ev.target.matches('input')) return;
  if (mode() === 'type' && /^[0-9a-z]$/i.test(ev.key) && !state.over) input.focus();
});

// ---------- voice ----------
let voiceMsg = { heard: '', result: '', error: '' };
let pending = null;

const voiceMode = () => (state.cfg.game === 'x01' && !state.visit.length ? 'total' : 'darts');

function describeParsed(r) {
  if (r.type === 'visit') return `Visit total ${r.total}`;
  if (r.type === 'darts') return r.darts.map(longLabel).join(', ') + (state.cfg.game === 'x01' ? ` (${r.darts.reduce((a, d) => a + value(d), 0)})` : '');
  return { undo: 'Undo', bust: 'Bust', checkout: 'Checkout', skip: 'End turn' }[r.command];
}

function commitVoice(r) {
  pending = null;
  const text = describeParsed(r);
  const err = applyParsed(r);
  voiceMsg = { ...voiceMsg, result: err ? '' : text, error: err || '' };
  renderVoice();
}

const voice = createVoice({
  onState: () => renderVoice(),
  onInterim: (t) => { voiceMsg = { heard: t, result: '', error: '' }; const h = $('heard'); if (h) h.textContent = `“${t}”`; },
  onError: (msg) => { voiceMsg = { heard: '', result: '', error: msg }; renderVoice(); },
  onFinal: (alts) => {
    if (!alts.length) return;
    let heard = alts[0];
    let r = parseEntry(heard, voiceMode());
    for (const a of alts.slice(1)) {
      if (r.type !== 'error') break;
      const alt = parseEntry(a, voiceMode());
      if (alt.type !== 'error') { r = alt; heard = a; }
    }
    voiceMsg = { heard, result: '', error: '' };
    if (r.type === 'error') { voiceMsg.error = `${r.message} Try again.`; renderVoice(); return; }
    if (store.prefs.confirm && r.command !== 'undo') { pending = r; renderVoice(); return; }
    commitVoice(r);
  },
});

function renderVoice() {
  const el = $('panel-voice');
  const fallback = `<div class="row-btns center"><button class="btn" data-mode="type">Type scores</button><button class="btn tab-board" data-mode="board">Use the board</button></div>`;
  if (!voiceSupported) {
    el.innerHTML = `<div class="voice-off"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M4 4l16 16"/></svg>
      <h3>Voice scoring isn't available here</h3>
      <p>This browser doesn't support speech recognition. Chrome, Edge and Safari usually do. You can still type your scores or tap the board.</p>${fallback}</div>`;
    return;
  }
  const on = voice.listening;
  const x01 = state && state.cfg.game === 'x01';
  el.innerHTML = `
    <button class="mic ${on ? 'on' : ''}" data-action="mic" aria-pressed="${on}" aria-label="${on ? 'Stop listening' : 'Start listening'}"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg></button>
    <p class="mic-label">${on ? 'Listening… tap to stop' : 'Tap to speak'}</p>
    <div class="heard-box" aria-live="polite">
      <p id="heard">${voiceMsg.heard ? `“${esc(voiceMsg.heard)}”` : ''}</p>
      ${voiceMsg.result ? `<p class="ok">✓ ${esc(voiceMsg.result)}</p>` : ''}
      ${voiceMsg.error ? `<p class="bad">${esc(voiceMsg.error)}</p>` : ''}
      ${pending ? `<p class="pend">${esc(describeParsed(pending))}?</p><div class="row-btns center"><button class="btn primary" data-action="voice-ok">Score it</button><button class="btn" data-action="voice-no">Discard</button></div>` : ''}
    </div>
    ${voiceMsg.error && !voiceMsg.heard ? fallback : ''}
    <p class="hint center">Try ${x01 ? '“one eighty”, “sixty”, “treble 20”, “double top”, “bullseye”, “no score”, “bust”, “game shot”' : '“treble 20”, “double 5”, “single 12”, “miss”, “next”'} or “undo”.${x01 ? '<br>A plain number at the start of a visit counts as the total. Say “single 20” for one dart.' : ''}</p>
    <label class="toggle"><span><b>Hands-free</b><small>Keep listening between scores</small></span><input type="checkbox" data-pref="handsFree" ${store.prefs.handsFree ? 'checked' : ''}><i></i></label>
    <label class="toggle"><span><b>Check before scoring</b><small>Confirm each spoken score</small></span><input type="checkbox" data-pref="confirm" ${store.prefs.confirm ? 'checked' : ''}><i></i></label>`;
}
$('panel-voice').addEventListener('change', (ev) => {
  const k = ev.target.dataset.pref;
  if (!k) return;
  store.prefs[k] = ev.target.checked;
  save();
  if (k === 'handsFree' && voice.listening) { voice.stop(); voice.start(store.prefs.handsFree); }
});

// ---------- modals ----------
const modal = $('modal');
function openModal(html, type) {
  modal.dataset.type = type;
  modal.innerHTML = `<div class="modal-body">${html}</div>`;
  if (!modal.open) modal.showModal();
}
function closeModal() { if (modal.open) modal.close(); }
const legPending = () => state && !state.over && state.legsPlayed > store.match.acked;
function ackLeg() { store.match.acked = state.legsPlayed; save(); closeModal(); }

modal.addEventListener('cancel', (ev) => {
  if (modal.dataset.type === 'leg') { ev.preventDefault(); ackLeg(); }
});
modal.addEventListener('click', (ev) => {
  if (ev.target === modal && modal.dataset.type !== 'leg' && modal.dataset.type !== 'over') closeModal();
  const b = ev.target.closest('[data-used]');
  if (b) { const total = +modal.dataset.total; closeModal(); submit({ type: 'visit', total, darts: +b.dataset.used }); }
});

function statsTable() {
  return `<div class="table-wrap"><table class="stats"><thead><tr><th></th>${state.players.map((p) => `<th><span class="dot c${p.i}"></span>${esc(p.name)}</th>`).join('')}</tr></thead>
    <tbody>${E.statRows(state).map((r) => `<tr><th>${r.name}</th>${r.values.map((v) => `<td>${v}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function maybeShowResult() {
  if (state.over) {
    const l = state.lastLeg;
    const sub = state.cfg.game === 'x01' ? `Checked out ${l.checkout} in a ${l.darts}-dart leg${state.players.length > 1 ? ` · ${scoreline()} in ${state.cfg.sets > 1 ? 'sets' : 'legs'}` : ''}`
      : state.lastEvent && state.lastEvent.kind === 'big' ? state.lastEvent.text : E.GAMES[state.cfg.game].name;
    openModal(`<div class="trophy">🏆</div><h2 class="center">${esc(resultTitle())}</h2><p class="center muted">${esc(sub)}</p>${statsTable()}
      <div class="modal-actions"><button class="btn ghost" data-action="undo">Undo</button><button class="btn" data-action="menu">New game</button><button class="btn primary" data-action="rematch">Rematch</button></div>`, 'over');
    modal.querySelector('.primary').focus();
  } else if (legPending()) {
    const l = state.lastLeg, p = state.players[l.player];
    openModal(`<p class="kicker">Game shot</p><h2 class="center">${esc(p.name)} wins the ${l.set ? 'set' : 'leg'}</h2>
      <p class="center muted">Checkout ${l.checkout} · ${l.darts} darts</p>
      <div class="leg-scores">${state.players.map((q) => `<div><span class="nm">${esc(q.name)}</span><b>${state.cfg.sets > 1 && l.set ? q.sets : q.legs}</b><small>${state.cfg.sets > 1 ? (l.set ? 'sets' : `legs · ${q.sets} sets`) : 'legs'}</small></div>`).join('')}</div>
      <p class="center">${esc(E.current(state).name)} throws first.</p>
      <div class="modal-actions"><button class="btn ghost" data-action="undo">Undo</button><button class="btn primary" data-action="next-leg">Next ${l.set ? 'set' : 'leg'}</button></div>`, 'leg');
    modal.querySelector('.primary').focus();
  }
}

// ---------- global actions ----------
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('button');
  if (!b || $('setup').contains(b)) return;
  if (b.dataset.mode) {
    if (b.dataset.mode !== 'voice') voice.stop();
    store.prefs.mode = b.dataset.mode; save(); renderMode();
    if (b.dataset.mode === 'type' && !touch) input.focus();
    return;
  }
  if (b.dataset.kind) {
    store.prefs.kind = b.dataset.kind; save(); input.value = ''; setError(''); render();
    if (!touch) input.focus();
    return;
  }
  switch (b.dataset.action) {
    case 'undo': undo(); break;
    case 'miss': throwDart(MISS); break;
    case 'skip': submit({ type: 'skip' }); break;
    case 'bust': input.value = ''; submit({ type: 'bust' }); break;
    case 'guide': store.prefs.guide = !store.prefs.guide; save(); render(); break;
    case 'close': closeModal(); break;
    case 'next-leg': ackLeg(); break;
    case 'result': maybeShowResult(); break;
    case 'menu': showSetup(); break;
    case 'rematch': closeModal(); startMatch({ ...store.match.config, first: (store.match.config.first + 1) % store.match.config.players.length }); break;
    case 'stats': openModal(`<h2>Match stats</h2>${statsTable()}<div class="modal-actions"><button class="btn primary" data-action="close">Close</button></div>`, 'stats'); break;
    case 'rules': openModal(`<h2>${E.GAMES[state.cfg.game].name} rules</h2><ul class="rule-list">${RULES[state.cfg.game].map((r) => `<li>${r}</li>`).join('')}</ul><div class="modal-actions"><button class="btn primary" data-action="close">Got it</button></div>`, 'rules'); break;
    case 'mic':
      if (voice.listening) voice.stop();
      else { voiceMsg = { heard: '', result: '', error: '' }; pending = null; voice.start(store.prefs.handsFree); renderVoice(); }
      break;
    case 'voice-ok': if (pending) commitVoice(pending); break;
    case 'voice-no': pending = null; voiceMsg = { heard: '', result: '', error: '' }; renderVoice(); break;
  }
});

// ---------- toast ----------
let toastTimer;
function toast(text, kindName = '') {
  const t = $('toast');
  t.textContent = text;
  t.className = `toast show ${kindName}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, kindName === 'big' ? 2600 : 2000);
}
function hideToast() { $('toast').classList.remove('show'); }

wide.addEventListener('change', () => { if (state && !$('game').hidden) renderMode(); });

// ---------- boot ----------
if (!E.GAMES[store.setup.game]) store.setup.game = 'x01';
if (store.match) {
  try { state = E.replay(store.match); } catch { store.match = null; state = null; }
}
if (state && !state.over) showGame(); else showSetup();
