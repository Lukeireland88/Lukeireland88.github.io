// Game rules. A match is a config plus a list of events; state is rebuilt by
// replaying events, so undo is simply dropping the last event.
import { dart, MISS, value, label, longLabel, isValidDart, isPossibleTotal } from './darts.js';
import { checkout, canFinish, minLeft, minCheckoutDarts } from './checkout.js';

export const GAMES = {
  x01: { name: 'X01', blurb: 'Count down to zero and finish on a double.', min: 1 },
  clock: { name: 'Around the Clock', blurb: 'Hit 1 to 20 in order. First one round wins.', min: 1 },
  killer: { name: 'Killer', blurb: 'Claim your number, then knock out your rivals.', min: 2 },
  cricket: { name: 'Cricket', blurb: 'Close 15–20 and the bull while outscoring others.', min: 1 },
  shanghai: { name: 'Shanghai', blurb: 'One number per round. Single, double and treble wins.', min: 1 },
  bobs27: { name: "Bob's 27", blurb: 'Doubles practice from D1 to the bull. Stay above zero.', min: 1 },
  halveit: { name: 'Halve It', blurb: 'Hit each target or watch your score get cut in half.', min: 1 },
};

export const CRICKET_NUMBERS = [20, 19, 18, 17, 16, 15, 25];
export const HALVE_TARGETS = [15, 16, 'D', 17, 18, 'T', 19, 20, 25];

export const DEFAULTS = {
  game: 'x01',
  start: 501,
  out: 'double',
  doubleIn: false,
  legs: 3,
  sets: 1,
  clockBull: true,
  clockSkip: false,
  killerLives: 3,
  killerAny: false,
  killerSelf: false,
  killerAssign: 'random',
  killerNumbers: [],
  shanghaiRounds: 7,
  first: 0,
};

const OUT_TEXT = { double: 'Double out', master: 'Master out', straight: 'Straight out' };

export function describe(cfg) {
  if (cfg.game === 'x01') {
    const legs = `First to ${cfg.legs} leg${cfg.legs > 1 ? 's' : ''}`;
    const fmt = cfg.sets > 1 ? `First to ${cfg.sets} sets · ${cfg.legs} leg${cfg.legs > 1 ? 's' : ''} a set` : legs;
    return { title: String(cfg.start), sub: `${cfg.doubleIn ? 'Double in · ' : ''}${OUT_TEXT[cfg.out]} · ${fmt}` };
  }
  const sub = {
    clock: `1–20${cfg.clockBull ? ' + bull' : ''}${cfg.clockSkip ? ' · Doubles and trebles skip ahead' : ''}`,
    killer: `${cfg.killerLives} lives · ${cfg.killerAny ? 'Whole number counts' : 'Doubles only'}`,
    cricket: '15–20 and bull',
    shanghai: `${cfg.shanghaiRounds} rounds`,
    bobs27: 'D1–D20 and bull',
    halveit: '9 rounds · Start on 40',
  }[cfg.game];
  return { title: GAMES[cfg.game].name, sub };
}

export function replay(match) {
  const cfg = { ...DEFAULTS, ...match.config };
  const s = {
    cfg,
    players: cfg.players.map((name, i) => ({
      i, name,
      score: 0, legs: 0, sets: 0, legsTotal: 0,
      points: 0, darts: 0, hits: 0, marks: 0,
      best: 0, bestOut: 0, tons: 0, ton40s: 0, one80s: 0, bestLeg: 0,
      legDarts: 0, last: null, out: false, opened: !cfg.doubleIn,
      target: 1, lives: 0, killer: false, num: 0, cricket: {},
    })),
    turn: (cfg.first || 0) % cfg.players.length,
    starter: (cfg.first || 0) % cfg.players.length,
    setStarter: (cfg.first || 0) % cfg.players.length,
    visit: [],
    visitStart: 0,
    round: 0,
    legsPlayed: 0,
    phase: 'play',
    over: false,
    winners: [],
    history: [],
    lastEvent: null,
    lastLeg: null,
  };
  for (const p of s.players) {
    if (cfg.game === 'x01') p.score = cfg.start;
    if (cfg.game === 'bobs27') p.score = 27;
    if (cfg.game === 'halveit') p.score = 40;
    if (cfg.game === 'killer') {
      p.lives = cfg.killerLives;
      p.num = cfg.killerAssign === 'throw' ? 0 : cfg.killerNumbers[p.i];
    }
    if (cfg.game === 'cricket') for (const n of CRICKET_NUMBERS) p.cricket[n] = 0;
  }
  if (cfg.game === 'killer' && cfg.killerAssign === 'throw') s.phase = 'assign';
  s.visitStart = s.players[s.turn].score;
  for (const e of match.events) apply(s, e);
  return s;
}

export const current = (s) => s.players[s.turn];
export const dartsLeft = (s) => (s.phase === 'assign' ? 1 : 3 - s.visit.length);
export const visitTotal = (s) => s.visitStart - current(s).score;

// ---------- validation ----------

/** Checks an event against the current state. Returns an error string or null. */
export function validate(s, e) {
  if (s.over) return 'This game has finished.';
  if (e.type === 'dart') {
    if (!isValidDart(e)) return "That isn't a valid dart.";
    if (s.phase === 'assign') {
      if (e.n < 1 || e.n > 20) return 'Pick a number from 1 to 20.';
      const owner = s.players.find((p) => p.num === e.n);
      if (owner) return `${owner.name} already has ${e.n}. Pick another number.`;
    }
    return null;
  }
  if (e.type === 'skip') return s.phase === 'assign' ? 'Every player needs a number first.' : null;
  if (e.type === 'visit' || e.type === 'bust') {
    if (s.cfg.game !== 'x01') return `${GAMES[s.cfg.game].name} needs each dart entered separately.`;
    if (e.type === 'bust') return null;
    if (s.visit.length) return 'This visit already has darts in it. Finish it dart by dart, or undo those darts.';
    const t = e.total;
    if (!Number.isInteger(t) || t < 0 || t > 180) return 'Enter a score between 0 and 180.';
    if (!isPossibleTotal(t)) return `${t} can't be scored with three darts.`;
    const left = current(s).score;
    if (t === left) {
      const min = minCheckoutDarts(t, s.cfg.out);
      if (!min) return `${t} can't be checked out in three darts.`;
      if (e.darts !== undefined && (e.darts < min || e.darts > 3)) return `That checkout needs at least ${min} dart${min > 1 ? 's' : ''}.`;
    }
    return null;
  }
  return 'Unknown entry.';
}

// ---------- applying events ----------

function apply(s, e) {
  if (validate(s, e)) return;
  s.lastEvent = null;
  const p = current(s);
  if (e.type === 'skip') {
    const n = dartsLeft(s);
    for (let k = 0; k < n; k++) applyDart(s, MISS);
    return;
  }
  if (e.type === 'bust') return bust(s, p, 3);
  if (e.type === 'visit') {
    const left = p.score - e.total;
    if (left < 0 || (left > 0 && left < minLeft(s.cfg.out))) return bust(s, p, 3);
    p.score = left;
    if (e.total > 0) p.opened = true;
    if (left === 0) {
      const used = e.darts || (checkout(e.total, 3, s.cfg.out) || []).length || minCheckoutDarts(e.total, s.cfg.out);
      return endX01Visit(s, p, e.total, used, true);
    }
    return endX01Visit(s, p, e.total, 3, false);
  }
  applyDart(s, dart(e.n, e.m));
}

function bust(s, p, used) {
  p.score = s.visitStart;
  p.opened = s.openedAtStart ?? p.opened;
  endX01Visit(s, p, 0, used, false, true);
}

function endX01Visit(s, p, scored, used, won, busted = false) {
  s.openedAtStart = undefined;
  p.points += scored;
  p.darts += used;
  p.legDarts += used;
  p.best = Math.max(p.best, scored);
  if (scored === 180) p.one80s++;
  else if (scored >= 140) p.ton40s++;
  else if (scored >= 100) p.tons++;
  p.last = busted ? 'Bust' : String(scored);
  record(s, p, busted ? 'Bust' : String(scored), `${p.score} left`);
  s.visit = [];
  if (busted) s.lastEvent = { kind: 'bust', player: p.i, text: `Bust! ${p.name} goes back to ${p.score}.` };
  else if (scored === 180) s.lastEvent = { kind: 'big', player: p.i, text: `180 for ${p.name}!` };
  else if (scored >= 100 && !won) s.lastEvent = { kind: 'good', player: p.i, text: `${scored} for ${p.name}` };
  if (won) return winLeg(s, p, scored);
  nextTurn(s);
}

function winLeg(s, p, scored) {
  const n = s.players.length;
  p.bestOut = Math.max(p.bestOut, scored);
  if (!p.bestLeg || p.legDarts < p.bestLeg) p.bestLeg = p.legDarts;
  p.legs++;
  p.legsTotal++;
  s.legsPlayed++;
  const leg = { player: p.i, checkout: scored, darts: p.legDarts, set: false, match: false };
  if (p.legs >= s.cfg.legs) {
    p.sets++;
    leg.set = s.cfg.sets > 1;
    if (p.sets >= s.cfg.sets) {
      leg.match = true;
      finish(s, [p.i]);
    } else {
      for (const q of s.players) q.legs = 0;
      s.setStarter = (s.setStarter + 1) % n;
      s.starter = s.setStarter;
    }
  } else {
    s.starter = (s.starter + 1) % n;
  }
  s.lastLeg = leg;
  s.lastEvent = { kind: 'leg', player: p.i, text: `Game shot! ${p.name} checks out ${scored}.` };
  if (s.over) return;
  for (const q of s.players) {
    q.score = s.cfg.start;
    q.legDarts = 0;
    q.last = null;
    q.opened = !s.cfg.doubleIn;
  }
  s.turn = s.starter;
  s.visitStart = s.cfg.start;
}

function record(s, p, text, detail) {
  s.history.push({ player: p.i, text, detail, darts: s.visit.map(label).join(' · '), leg: s.legsPlayed });
}

function finish(s, winners) {
  s.over = true;
  s.winners = winners;
  s.visit = [];
}

function nextTurn(s) {
  const n = s.players.length;
  const offset = (i) => (i - s.starter + n) % n;
  let i = s.turn;
  let wrapped = false;
  for (let k = 0; k < n; k++) {
    const j = (i + 1) % n;
    if (offset(j) <= offset(i)) wrapped = true;
    i = j;
    if (!s.players[i].out) break;
  }
  s.visit = [];
  s.turn = i;
  s.visitStart = current(s).score;
  if (wrapped) {
    s.round++;
    const limit = roundLimit(s.cfg);
    if (limit && s.round >= limit) {
      s.round = limit - 1;
      const alive = s.players.filter((p) => !p.out);
      const top = Math.max(...alive.map((p) => p.score));
      finish(s, alive.filter((p) => p.score === top).map((p) => p.i));
    }
  }
}

export function roundLimit(cfg) {
  return { shanghai: cfg.shanghaiRounds, bobs27: 21, halveit: HALVE_TARGETS.length }[cfg.game] || 0;
}

function applyDart(s, d) {
  const p = current(s);
  const g = s.cfg.game;

  if (g === 'x01') {
    if (!s.visit.length) s.openedAtStart = p.opened;
    s.visit.push(d);
    if (!p.opened && d.m === 2) p.opened = true;
    const left = p.score - (p.opened ? value(d) : 0);
    if (left < 0 || (left > 0 && left < minLeft(s.cfg.out)) || (left === 0 && !canFinish(d, s.cfg.out))) {
      return bust(s, p, s.visit.length);
    }
    p.score = left;
    if (left === 0) return endX01Visit(s, p, s.visitStart, s.visit.length, true);
    if (s.visit.length === 3) endX01Visit(s, p, s.visitStart - left, 3, false);
    return;
  }

  if (s.phase === 'assign') {
    p.num = d.n;
    s.lastEvent = { kind: 'good', player: p.i, text: `${p.name} takes ${d.n}.` };
    s.turn = (s.turn + 1) % s.players.length;
    if (s.players.every((q) => q.num)) s.phase = 'play';
    return;
  }

  s.visit.push(d);
  p.darts++;
  let hit = false;

  if (g === 'clock') {
    const target = p.target === 21 ? 25 : p.target;
    if (d.n === target) {
      hit = true;
      const end = s.cfg.clockBull ? 21 : 20;
      if (p.target >= end) {
        p.target = end + 1;
        p.hits++;
        record(s, p, 'Finished', `${p.darts} darts`);
        return finish(s, [p.i]);
      }
      const step = s.cfg.clockSkip ? d.m : 1;
      // With a bull finish, skipping past 20 stops on the bull.
      p.target = Math.min(p.target + step, 21);
      if (p.target > end) {
        p.hits++;
        record(s, p, 'Finished', `${p.darts} darts`);
        return finish(s, [p.i]);
      }
    }
  } else if (g === 'killer') {
    const counts = d.n >= 1 && d.n <= 20 && (s.cfg.killerAny || d.m === 2);
    const owner = counts ? s.players.find((q) => q.num === d.n && !q.out) : null;
    if (owner === p && !p.killer) {
      hit = true;
      p.killer = true;
      s.lastEvent = { kind: 'big', player: p.i, text: `${p.name} is a Killer!` };
    } else if (owner && p.killer && (owner !== p || s.cfg.killerSelf)) {
      hit = owner !== p;
      owner.lives--;
      s.lastEvent = { kind: owner === p ? 'bust' : 'good', player: p.i, text: `${owner.name} loses a life (${owner.lives} left).` };
      if (owner.lives <= 0) {
        owner.out = true;
        s.lastEvent = { kind: 'bust', player: p.i, text: `${owner.name} has been knocked out!` };
        const alive = s.players.filter((q) => !q.out);
        if (alive.length === 1) {
          if (hit) p.hits++;
          record(s, p, 'Knockout', `${owner.name} out`);
          return finish(s, [alive[0].i]);
        }
      }
    }
  } else if (g === 'cricket') {
    if (CRICKET_NUMBERS.includes(d.n)) {
      const others = s.players.filter((q) => q !== p);
      const open = others.some((q) => q.cricket[d.n] < 3);
      const closing = Math.min(d.m, 3 - p.cricket[d.n]);
      const extra = open ? d.m - closing : 0;
      p.cricket[d.n] += closing;
      p.score += extra * d.n;
      p.marks += closing + extra;
      hit = closing + extra > 0;
      if (CRICKET_NUMBERS.every((n) => p.cricket[n] === 3) && others.every((q) => p.score >= q.score)) {
        p.hits++;
        record(s, p, 'Closed out', `${p.score} pts`);
        return finish(s, [p.i]);
      }
    }
  } else if (g === 'shanghai') {
    if (d.n === s.round + 1) {
      hit = true;
      p.score += value(d);
      const got = new Set(s.visit.filter((x) => x.n === d.n).map((x) => x.m));
      if (got.size === 3) {
        p.hits++;
        record(s, p, 'Shanghai!', `${p.score} pts`);
        s.lastEvent = { kind: 'big', player: p.i, text: `Shanghai! ${p.name} wins outright.` };
        return finish(s, [p.i]);
      }
    }
  } else if (g === 'bobs27') {
    const t = bobsTarget(s.round);
    if (d.n === t.n && d.m === 2) { hit = true; p.score += value(d); }
  } else if (g === 'halveit') {
    if (halveHit(HALVE_TARGETS[s.round], d)) { hit = true; p.score += value(d); }
  }

  if (hit) p.hits++;
  if (s.visit.length === 3 || p.out) endVisit(s, p);
}

const bobsTarget = (r) => dart(r === 20 ? 25 : r + 1, 2);

function halveHit(t, d) {
  if (!d.n) return false;
  if (t === 'D') return d.m === 2;
  if (t === 'T') return d.m === 3;
  return d.n === t;
}

function endVisit(s, p) {
  const g = s.cfg.game;
  let text = '';
  let detail = '';
  if (g === 'clock') {
    text = `→ ${clockName(p.target)}`;
    detail = `${p.darts} darts thrown`;
  } else if (g === 'killer') {
    text = p.killer ? 'Killer' : 'Not armed';
    detail = `${p.lives} ${p.lives === 1 ? 'life' : 'lives'}`;
  } else if (g === 'cricket') {
    text = `+${p.score - s.visitStart}`;
    detail = `${p.score} pts`;
  } else if (g === 'shanghai') {
    text = `+${p.score - s.visitStart}`;
    detail = `${p.score} pts`;
  } else if (g === 'bobs27') {
    const t = bobsTarget(s.round);
    if (!s.visit.some((d) => d.n === t.n && d.m === 2)) p.score -= value(t);
    const diff = p.score - s.visitStart;
    text = diff > 0 ? `+${diff}` : String(diff);
    detail = `${p.score} pts`;
    if (p.score <= 0) {
      p.out = true;
      detail = 'Out';
      s.lastEvent = { kind: 'bust', player: p.i, text: `${p.name} is out on ${label(t)}.` };
    }
  } else if (g === 'halveit') {
    const t = HALVE_TARGETS[s.round];
    if (!s.visit.some((d) => halveHit(t, d))) {
      p.score = Math.ceil(p.score / 2);
      s.lastEvent = { kind: 'bust', player: p.i, text: `Halved! ${p.name} drops to ${p.score}.` };
    }
    const diff = p.score - s.visitStart;
    text = diff >= 0 ? `+${diff}` : String(diff);
    detail = `${p.score} pts`;
  }
  p.last = text;
  record(s, p, text, detail);
  if (s.players.every((q) => q.out)) return finish(s, []);
  nextTurn(s);
}

export const clockName = (t) => (t === 21 ? 'Bull' : String(t));

// ---------- guidance ----------

const whole = (n) => (n === 25 ? [dart(25, 1), dart(25, 2)] : [dart(n, 1), dart(n, 2), dart(n, 3)]);

/**
 * What the current player should aim at.
 * targets: [{ darts: [dart], step?: number, tone: 'primary'|'next'|'danger', badge?: string }]
 */
export function guidance(s) {
  const p = current(s);
  const g = s.cfg.game;
  const none = { kind: 'idle', title: '', route: [], targets: [], quick: [] };
  if (s.over) return none;

  if (g === 'x01') {
    if (!p.opened) {
      return { ...none, kind: 'target', title: 'Hit any double to start', targets: anyRing(2) };
    }
    const route = checkout(p.score, dartsLeft(s), s.cfg.out);
    if (!route) {
      const k = dartsLeft(s);
      const msg = p.score > 180 ? 'No checkout yet' : `No checkout in ${k} dart${k > 1 ? 's' : ''}`;
      return { ...none, title: msg };
    }
    const groups = [];
    route.forEach((d, i) => {
      const found = groups.find((x) => x.darts[0].n === d.n && x.darts[0].m === d.m);
      if (found) found.steps.push(i + 1);
      else groups.push({ darts: [d], steps: [i + 1], tone: i === 0 ? 'primary' : 'next' });
    });
    return {
      kind: 'checkout', title: `Checkout ${p.score}`, route, quick: [],
      targets: groups.map((x) => ({ ...x, badge: x.steps.join('·') })),
    };
  }

  if (g === 'clock') {
    const n = p.target === 21 ? 25 : p.target;
    const name = n === 25 ? 'Bull' : String(n);
    const quick = s.cfg.clockSkip && n !== 25
      ? [{ text: `S${n}`, d: dart(n, 1) }, { text: `D${n}`, d: dart(n, 2) }, { text: `T${n}`, d: dart(n, 3) }]
      : [{ text: `Hit ${name}`, d: dart(n, 1) }];
    return { kind: 'target', title: `Aim for ${n === 25 ? 'the bull' : n}`, route: [], quick,
      targets: [{ darts: whole(n), tone: 'primary', badge: name }] };
  }

  if (g === 'killer') {
    if (s.phase === 'assign') return { ...none, kind: 'target', title: `${p.name}, throw for your number` };
    const seg = (n) => (s.cfg.killerAny ? whole(n) : [dart(n, 2)]);
    const name = (n) => (s.cfg.killerAny ? String(n) : `D${n}`);
    if (!p.killer) {
      return { kind: 'target', title: `Hit ${name(p.num)} to become a Killer`, route: [],
        quick: [{ text: `Hit ${name(p.num)}`, d: dart(p.num, 2) }],
        targets: [{ darts: seg(p.num), tone: 'primary', badge: name(p.num) }] };
    }
    const rivals = s.players.filter((q) => q !== p && !q.out);
    const targets = rivals.map((q) => ({ darts: seg(q.num), tone: 'primary', badge: name(q.num) }));
    if (s.cfg.killerSelf) targets.push({ darts: seg(p.num), tone: 'danger', badge: '✕' });
    return { kind: 'target', title: 'Attack a rival', route: [], targets,
      quick: rivals.map((q) => ({ text: `${q.name} (${name(q.num)})`, d: dart(q.num, 2) })) };
  }

  if (g === 'cricket') {
    const others = s.players.filter((q) => q !== p);
    const behind = others.some((q) => q.score > p.score);
    const scoring = CRICKET_NUMBERS.filter((n) => p.cricket[n] === 3 && others.some((q) => q.cricket[n] < 3));
    const open = CRICKET_NUMBERS.filter((n) => p.cricket[n] < 3);
    const primary = (behind && scoring.length) ? scoring[0] : open[0] ?? scoring[0];
    const rest = [...open, ...(behind ? scoring : [])].filter((n) => n !== primary);
    const name = (n) => (n === 25 ? 'Bull' : String(n));
    return { kind: 'target', title: `Aim for ${primary === 25 ? 'the bull' : primary}${p.cricket[primary] === 3 ? ' to score' : ''}`,
      route: [], quick: [],
      targets: [{ darts: whole(primary), tone: 'primary', badge: name(primary) }, ...rest.map((n) => ({ darts: whole(n), tone: 'soft' }))] };
  }

  if (g === 'shanghai') {
    const n = s.round + 1;
    return { kind: 'target', title: `Round ${n} of ${s.cfg.shanghaiRounds}: aim for ${n}`, route: [],
      quick: [1, 2, 3].map((m) => ({ text: ['S', 'D', 'T'][m - 1] + n, d: dart(n, m) })),
      targets: [{ darts: whole(n), tone: 'primary', badge: String(n) }] };
  }

  if (g === 'bobs27') {
    const t = bobsTarget(s.round);
    return { kind: 'target', title: `Aim for ${longLabel(t)} (±${value(t)})`, route: [],
      quick: [{ text: `Hit ${label(t)}`, d: t }],
      targets: [{ darts: [t], tone: 'primary', badge: label(t) }] };
  }

  const t = HALVE_TARGETS[s.round];
  const pre = `Round ${s.round + 1} of 9: `;
  if (t === 'D' || t === 'T') {
    return { ...none, kind: 'target', title: pre + (t === 'D' ? 'any double' : 'any treble'), targets: anyRing(t === 'D' ? 2 : 3) };
  }
  return { kind: 'target', title: pre + (t === 25 ? 'the bull' : `aim for ${t}`), route: [],
    quick: t === 25 ? [{ text: '25', d: dart(25, 1) }, { text: 'Bull', d: dart(25, 2) }]
      : [1, 2, 3].map((m) => ({ text: ['S', 'D', 'T'][m - 1] + t, d: dart(t, m) })),
    targets: [{ darts: whole(t), tone: 'primary', badge: t === 25 ? 'Bull' : String(t) }] };
}

function anyRing(m) {
  const darts = [];
  for (let n = 1; n <= 20; n++) darts.push(dart(n, m));
  if (m === 2) darts.push(dart(25, 2));
  return [{ darts, tone: 'ring' }];
}

// ---------- stats ----------

export function average(s, p) {
  let pts = p.points;
  let darts = p.darts;
  if (!s.over && p.i === s.turn && s.visit.length) { pts += visitTotal(s); darts += s.visit.length; }
  return darts ? (pts / darts) * 3 : 0;
}

export const hitRate = (p) => (p.darts ? Math.round((p.hits / p.darts) * 100) : 0);

export function headline(s, p) {
  const g = s.cfg.game;
  if (g === 'x01') return { big: String(p.score), stat: `Avg ${average(s, p).toFixed(1)}` };
  if (g === 'clock') {
    const done = p.target > (s.cfg.clockBull ? 21 : 20);
    return { big: done ? '✓' : clockName(p.target), stat: `${hitRate(p)}% hit` };
  }
  if (g === 'killer') return { big: p.out ? 'Out' : String(p.lives), stat: p.num ? `${s.cfg.killerAny ? '' : 'D'}${p.num} · ${p.killer ? 'Killer' : 'Not armed'}` : 'No number' };
  if (g === 'cricket') return { big: String(p.score), stat: `${(p.darts ? (p.marks / p.darts) * 3 : 0).toFixed(1)} MPR` };
  return { big: String(p.score), stat: p.out ? 'Out' : `${hitRate(p)}% hit` };
}

export function statRows(s) {
  const g = s.cfg.game;
  const row = (name, f) => ({ name, values: s.players.map(f) });
  if (g === 'x01') {
    return [
      row('3-dart average', (p) => average(s, p).toFixed(2)),
      row('Darts thrown', (p) => p.darts),
      row('Legs won', (p) => p.legsTotal),
      row('Highest visit', (p) => p.best || '–'),
      row('Best checkout', (p) => p.bestOut || '–'),
      row('Best leg (darts)', (p) => p.bestLeg || '–'),
      row('100+', (p) => p.tons),
      row('140+', (p) => p.ton40s),
      row('180s', (p) => p.one80s),
    ];
  }
  const rows = [row('Darts thrown', (p) => p.darts), row('Hits', (p) => p.hits), row('Hit rate', (p) => `${hitRate(p)}%`)];
  if (g === 'cricket') rows.push(row('Marks per round', (p) => (p.darts ? (p.marks / p.darts) * 3 : 0).toFixed(2)));
  else rows.push(row('Hits per visit', (p) => (p.darts ? ((p.hits / p.darts) * 3).toFixed(2) : '0.00')));
  if (g === 'killer') rows.push(row('Lives left', (p) => p.lives));
  else if (g !== 'clock') rows.push(row('Score', (p) => p.score));
  return rows;
}
