// Turns typed or spoken text into darts, visit totals and commands.
import { dart, MISS } from './darts.js';

const UNITS = {
  zero: 0, nought: 0, nil: 0, one: 1, won: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const HOMOPHONES = { to: 2, too: 2, for: 4, fore: 4, ate: 8, tree: 3, free: 3, sicks: 6, tin: 10 };
const MULT = {
  t: 3, treble: 3, trebles: 3, triple: 3, triples: 3, trouble: 3, travel: 3, trebel: 3, trebble: 3, trible: 3,
  d: 2, double: 2, doubles: 2, doubled: 2,
  s: 1, single: 1, singles: 1, big: 1, small: 1, fat: 1, thin: 1, top: 1,
};
const FILLER = new Set(['and', 'then', 'score', 'scored', 'i', 'got', 'a', 'an', 'the', 'is', 'it', 'was', 'plus', 'please', 'hit', 'of', 'points', 'point', 'dart', 'darts', 'scorer', 'um', 'uh', 'er', 'threw', 'throw', 'with', 'followed', 'by', 'in', 'on', 'okay', 'ok']);

const COMMANDS = [
  [/^(undo|undo that|undo last|take (that|it) back|go back|scratch that|cancel that|oops)$/, 'undo'],
  [/^(bust|busted|bust it|i bust|i'm bust|i busted|bust score)$/, 'bust'],
  [/^(game shot|gameshot|game shot and the (leg|match)|checkout|check out|checked out|finish|finished)$/, 'checkout'],
  [/^(next|next player|done|end turn|end visit|pass|skip|turn over)$/, 'skip'],
];

function normalise(text) {
  return text.toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/(\d),(\d)/g, '$1 $2')
    .replace(/[-–—,.;:!?&+/]/g, ' ')
    .replace(/(\d)([sdt])(?=\d|\b)/g, '$1 $2')
    .replace(/\b([sdt])(\d)/g, '$1 $2')
    .replace(/\bbull'?s?'? ?eye\b|\bbullseye\b|\bbulls eye\b|\bbull eyes?\b|\bbulleye\b/g, 'bullseye')
    .replace(/\b(inner|red|double|centre|center|middle) (bull|bullseye)\b/g, 'bullseye')
    .replace(/\b(outer|outter|green|single|outside) (bull|bullseye)\b/g, 'outerbull')
    .replace(/\b(half bull|half bullseye|sb)\b/g, 'outerbull')
    .replace(/\b(db|d 25)\b/g, 'bullseye')
    .replace(/\b(double top|double tops|tops|top top)\b/g, 'double 20')
    .replace(/\bmad ?house\b/g, 'double 1')
    .replace(/\bbed and breakfast\b/g, '26')
    .replace(/\b(no score|no scoring|scored nothing|nothing)\b/g, 'noscore')
    .replace(/\s+/g, ' ').trim();
}

const isDigits = (w) => /^\d+$/.test(w);

/** Reads one number starting at i. Returns { n, len, spoken } or null. */
function readNumber(w, i, afterMult = false, totals = false) {
  const t = w[i];
  if (t === undefined) return null;
  if (isDigits(t)) {
    const n = Number(t);
    // "1 80" from some recognisers
    if (totals && n === 1 && w.length === 2 && isDigits(w[1]) && Number(w[1]) >= 20 && Number(w[1]) <= 80) {
      return { n: 100 + Number(w[1]), len: 2 };
    }
    return { n, len: 1 };
  }
  if (afterMult && HOMOPHONES[t] !== undefined) return { n: HOMOPHONES[t], len: 1 };

  const under100 = (j) => {
    const x = w[j];
    if (x === undefined) return null;
    if (TENS[x] !== undefined) {
      const u = UNITS[w[j + 1]];
      if (u >= 1 && u <= 9) return { n: TENS[x] + u, len: 2 };
      return { n: TENS[x], len: 1 };
    }
    if (UNITS[x] !== undefined) return { n: UNITS[x], len: 1 };
    return null;
  };

  if (!afterMult && totals) {
    // hundred forms: "hundred", "a hundred", "one hundred and eighty", "ton forty", "ton"
    let j = -1;
    if (t === 'hundred' || t === 'ton' || t === 'tonne' || t === 'tun') j = i + 1;
    else if ((t === 'one' || t === 'a') && (w[i + 1] === 'hundred' || (t === 'a' && w[i + 1] === 'ton'))) j = i + 2;
    if (j > 0) {
      let k = j;
      if (w[k] === 'and') k++;
      const rest = under100(k) || (isDigits(w[k] || '') ? { n: Number(w[k]), len: 1 } : null);
      if (rest && rest.n <= 80 && (k > j || rest.n >= 10)) return { n: 100 + rest.n, len: k + rest.len - i };
      return { n: 100, len: j - i };
    }
    if (t === 'maximum') return { n: 180, len: 1 };
    // "one eighty", "one forty five", "one twenty"
    if (t === 'one' && TENS[w[i + 1]] !== undefined && TENS[w[i + 1]] <= 80) {
      const rest = under100(i + 1);
      if (rest.n <= 80) return { n: 100 + rest.n, len: 1 + rest.len };
    }
    if (t === 'one' && isDigits(w[i + 1] || '') && Number(w[i + 1]) >= 20 && Number(w[i + 1]) <= 80) {
      return { n: 100 + Number(w[i + 1]), len: 2 };
    }
  }
  return under100(i);
}

function toDart(n, m) {
  if (m === 0) {
    if (n === 0) return MISS;
    if (n >= 1 && n <= 20) return dart(n, 1);
    if (n === 25) return dart(25, 1);
    if (n === 50) return dart(25, 2);
    return null;
  }
  if (n === 25 && m <= 2) return dart(25, m);
  if (n >= 1 && n <= 20) return dart(n, m);
  return null;
}

/**
 * Parses text.
 * mode 'total': a lone plain number is a visit total.
 * mode 'darts': plain numbers are single darts.
 * Returns { type: 'darts', darts } | { type: 'visit', total } | { type: 'command', command } | { type: 'error', message }.
 */
export function parseEntry(text, mode = 'darts') {
  const raw = String(text || '').trim();
  if (!raw) return { type: 'error', message: 'Nothing entered.' };
  const clean = raw.toLowerCase().replace(/[.!?,]/g, '').replace(/\s+/g, ' ').trim();
  for (const [re, command] of COMMANDS) if (re.test(clean)) return { type: 'command', command };

  const w = normalise(raw).split(' ').filter(Boolean);
  const items = [];
  let i = 0;
  while (i < w.length) {
    const t = w[i];
    if (t === 'noscore') { items.push({ noscore: true }); i++; continue; }
    if (['miss', 'missed', 'misses', 'm', 'x', 'outside', 'off', 'bounce', 'bounceout'].includes(t)) {
      items.push({ d: MISS });
      i += w[i + 1] === 'out' ? 2 : 1;
      continue;
    }
    if (t === 'board') { i++; continue; }
    if (t === 'bull' || t === 'bulls' || t === 'bullseye' || t === 'b') { items.push({ d: dart(25, 2) }); i++; continue; }
    if (t === 'outerbull') { items.push({ d: dart(25, 1) }); i++; continue; }

    if (MULT[t] && !(t === 'top' && !readNumber(w, i + 1))) {
      const m = MULT[t];
      let j = i + 1;
      if (w[j] === 'top' && m === 1) j++;
      const r = readNumber(w, j, true);
      if (!r) return { type: 'error', message: `Which number after "${t}"?` };
      const d = toDart(r.n, m);
      if (!d) return { type: 'error', message: `"${w.slice(i, j + r.len).join(' ')}" isn't on the board.` };
      items.push({ d });
      i = j + r.len;
      continue;
    }
    const r = readNumber(w, i, false, mode === 'total');
    if (r) { items.push({ n: r.n }); i += r.len; continue; }
    if (FILLER.has(t)) { i++; continue; }
    return { type: 'error', message: `Didn't understand "${raw}".` };
  }

  if (!items.length) return { type: 'error', message: `Didn't understand "${raw}".` };
  if (items.length === 1 && items[0].noscore) {
    return mode === 'total' ? { type: 'visit', total: 0 } : { type: 'command', command: 'skip' };
  }
  if (items.some((x) => x.noscore)) return { type: 'error', message: `Didn't understand "${raw}".` };
  if (mode === 'total' && items.length === 1 && items[0].n !== undefined) return { type: 'visit', total: items[0].n };
  if (items.length > 3) return { type: 'error', message: 'Enter at most three darts at a time.' };

  const darts = [];
  for (const x of items) {
    const d = x.d || toDart(x.n, 0);
    if (!d) return { type: 'error', message: `${x.n} isn't a single dart. Try T20, D16, 5 or Bull.` };
    darts.push(d);
  }
  return { type: 'darts', darts };
}
