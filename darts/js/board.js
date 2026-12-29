import { BOARD_ORDER, dart, longLabel } from './darts.js';

const NS = 'http://www.w3.org/2000/svg';
// Rings are drawn a little wider than a real board so they are easier to tap.
const R = { bull: 11, outer: 24, tIn: 97, tOut: 114, dIn: 153, dOut: 170, num: 190, edge: 212 };

const key = (d) => `${d.n}x${d.m}`;
const pt = (r, deg) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [r * Math.cos(a), r * Math.sin(a)];
};
const f = (n) => n.toFixed(2);

function wedge(r1, r2, i) {
  const a1 = i * 18 - 9, a2 = i * 18 + 9;
  const [x1, y1] = pt(r2, a1), [x2, y2] = pt(r2, a2), [x3, y3] = pt(r1, a2), [x4, y4] = pt(r1, a1);
  return `M${f(x1)} ${f(y1)}A${r2} ${r2} 0 0 1 ${f(x2)} ${f(y2)}L${f(x3)} ${f(y3)}A${r1} ${r1} 0 0 0 ${f(x4)} ${f(y4)}Z`;
}
const circle = (r) => `M${-r} 0a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;

function el(name, attrs = {}, parent) {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}

/** Works out which segment lies at board coordinates. */
export function hitTest(x, y) {
  const r = Math.hypot(x, y);
  if (r <= R.bull) return dart(25, 2);
  if (r <= R.outer) return dart(25, 1);
  if (r > R.dOut) return dart(0);
  const deg = ((Math.atan2(x, -y) * 180) / Math.PI + 369) % 360;
  const n = BOARD_ORDER[Math.floor(deg / 18) % 20];
  if (r > R.dIn) return dart(n, 2);
  if (r > R.tIn && r <= R.tOut) return dart(n, 3);
  return dart(n, 1);
}

function shapesFor(d) {
  if (d.n === 25) return [d.m === 2 ? circle(R.bull) : circle(R.outer) + circle(R.bull)];
  const i = BOARD_ORDER.indexOf(d.n);
  if (d.m === 3) return [wedge(R.tIn, R.tOut, i)];
  if (d.m === 2) return [wedge(R.dIn, R.dOut, i)];
  return [wedge(R.outer, R.tIn, i), wedge(R.tOut, R.dIn, i)];
}

function centre(d) {
  if (d.n === 25) return d.m === 2 ? [0, 0] : [0, -(R.bull + R.outer) / 2];
  if (!d.n) return [150, 150];
  const a = BOARD_ORDER.indexOf(d.n) * 18;
  return pt(d.m === 3 ? (R.tIn + R.tOut) / 2 : d.m === 2 ? (R.dIn + R.dOut) / 2 : 134, a);
}

export function createBoard(host, onHit) {
  const svg = el('svg', { viewBox: '-215 -215 430 430', class: 'board', role: 'img', 'aria-label': 'Interactive dartboard. Tap where your dart landed.' });
  const defs = el('defs', {}, svg);
  defs.innerHTML = `
    <radialGradient id="b-edge"><stop offset="78%" stop-color="#1b1d1c"/><stop offset="100%" stop-color="#0b0c0c"/></radialGradient>
    <filter id="b-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`;
  el('circle', { r: R.edge, fill: 'url(#b-edge)', class: 'b-edge' }, svg);
  const segs = el('g', { class: 'b-segs' }, svg);
  const nums = el('g', { class: 'b-nums' }, svg);
  const numEls = {};
  BOARD_ORDER.forEach((n, i) => {
    const dark = i % 2 === 0;
    const single = dark ? '#1d1c1a' : '#efe2c4';
    const ring = dark ? '#c8322b' : '#1f8a4c';
    for (const m of [1, 2, 3]) {
      for (const path of shapesFor(dart(n, m))) {
        el('path', { d: path, fill: m === 1 ? single : ring, class: 'b-seg', 'data-seg': key(dart(n, m)) }, segs);
      }
    }
    const [x, y] = pt(R.num, i * 18);
    const t = el('text', { x: f(x), y: f(y), class: 'b-num' }, nums);
    t.textContent = n;
    numEls[n] = t;
  });
  el('circle', { r: R.outer, fill: '#1f8a4c', class: 'b-seg', 'data-seg': '25x1' }, segs);
  el('circle', { r: R.bull, fill: '#c8322b', class: 'b-seg', 'data-seg': '25x2' }, segs);
  const dim = el('circle', { r: R.dOut + 0.5, class: 'b-dim' }, svg);
  const marks = el('g', { class: 'b-marks' }, svg);
  const hits = el('g', { class: 'b-hits' }, svg);
  const badges = el('g', { class: 'b-badges' }, svg);
  const hover = el('path', { class: 'b-hover', 'fill-rule': 'evenodd' }, svg);
  const tip = document.createElement('div');
  tip.className = 'board-tip';
  tip.setAttribute('aria-hidden', 'true');
  host.append(svg, tip);

  const toBoard = (ev) => {
    const b = svg.getBoundingClientRect();
    return [((ev.clientX - b.left) / b.width) * 430 - 215, ((ev.clientY - b.top) / b.height) * 430 - 215];
  };
  let lastPoint = null;

  svg.addEventListener('click', (ev) => {
    const [x, y] = toBoard(ev);
    if (Math.hypot(x, y) > R.edge) return;
    const d = hitTest(x, y);
    lastPoint = { d, x, y };
    onHit(d);
  });
  svg.addEventListener('pointermove', (ev) => {
    if (ev.pointerType !== 'mouse') return;
    const [x, y] = toBoard(ev);
    if (Math.hypot(x, y) > R.dOut) { hover.setAttribute('d', ''); tip.textContent = ''; return; }
    const d = hitTest(x, y);
    hover.setAttribute('d', shapesFor(d).join(''));
    tip.textContent = `${longLabel(d)} · ${d.n * d.m}`;
  });
  svg.addEventListener('pointerleave', () => { hover.setAttribute('d', ''); tip.textContent = ''; });

  let placed = [];
  let lastSig = '';

  function setTargets(targets) {
    const sig = JSON.stringify(targets);
    if (sig === lastSig) return;
    lastSig = sig;
    marks.replaceChildren();
    badges.replaceChildren();
    for (const t of Object.values(numEls)) t.classList.remove('lit');
    const strong = targets.some((t) => t.tone === 'primary');
    dim.classList.toggle('on', strong);
    const order = { soft: 0, ring: 1, danger: 2, next: 3, primary: 4 };
    const spots = [];
    for (const t of [...targets].sort((a, b) => order[a.tone] - order[b.tone])) {
      const g = el('g', { class: `b-target ${t.tone}`, 'data-target': t.darts.map(key).join(' ') }, marks);
      const first = t.darts[0];
      const isWhole = t.darts.length === 3 && first.n <= 20 && t.darts.every((d) => d.n === first.n);
      if (isWhole) el('path', { d: wedge(R.outer, R.dOut, BOARD_ORDER.indexOf(first.n)) }, g);
      else if (t.darts.length === 2 && first.n === 25) el('path', { d: circle(R.outer) }, g);
      else if (t.tone === 'ring') {
        const m = first.m;
        el('path', { d: m === 3 ? circle(R.tOut) + circle(R.tIn) : circle(R.dOut) + circle(R.dIn) + circle(R.bull), 'fill-rule': 'evenodd' }, g);
      } else for (const d of t.darts) el('path', { d: shapesFor(d).join('') }, g);
      if (t.tone === 'primary' && numEls[first.n]) numEls[first.n].classList.add('lit');

      if (!t.badge) continue;
      // Put the badge just off the segment so the segment stays visible.
      let [bx, by] = [0, 0];
      if (first.n === 25) { bx = 0; by = R.outer + 16; }
      else {
        const a = BOARD_ORDER.indexOf(first.n) * 18;
        const r = isWhole ? 78 : first.m === 1 ? 134 : first.m === 2 ? 136 : 80;
        [bx, by] = pt(r, a);
      }
      for (let k = 0; k < 4 && spots.some(([sx, sy]) => Math.hypot(sx - bx, sy - by) < 26); k++) {
        if (first.n === 25) by = -by; else { bx *= 0.72; by *= 0.72; }
      }
      spots.push([bx, by]);
      const b = el('g', { class: `b-badge ${t.tone}`, transform: `translate(${f(bx)} ${f(by)})` }, badges);
      const w = Math.max(24, t.badge.length * 8.5 + 10);
      el('rect', { x: -w / 2, y: -12, width: w, height: 24, rx: 12 }, b);
      el('text', { y: 0.5 }, b).textContent = t.badge;
    }
  }

  function setHits(visit) {
    placed = visit.map((d, i) => {
      const prev = placed[i];
      if (prev && prev.d.n === d.n && prev.d.m === d.m) return prev;
      if (i === visit.length - 1 && lastPoint && lastPoint.d.n === d.n && lastPoint.d.m === d.m) return lastPoint;
      const [x, y] = centre(d);
      return { d, x: x + i * 4 - 4, y: y + i * 3 - 3 };
    });
    lastPoint = null;
    hits.replaceChildren();
    for (const p of placed) {
      const g = el('g', { class: 'b-hit', transform: `translate(${f(p.x)} ${f(p.y)})` }, hits);
      el('circle', { r: 7, class: 'b-hit-ring' }, g);
      el('circle', { r: 3.2, class: 'b-hit-dot' }, g);
    }
  }

  return { setTargets, setHits };
}
