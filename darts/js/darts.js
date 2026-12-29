// Core dart helpers shared by the game engine, parsers and board.

export const BOARD_ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

export const dart = (n, m = 1) => (n === 0 ? { n: 0, m: 0 } : { n, m });
export const MISS = dart(0);
export const value = (d) => d.n * d.m;
export const isDouble = (d) => d.m === 2;
export const same = (a, b) => a.n === b.n && a.m === b.m;

export function label(d) {
  if (!d.n) return 'Miss';
  if (d.n === 25) return d.m === 2 ? 'Bull' : '25';
  return (d.m === 3 ? 'T' : d.m === 2 ? 'D' : '') + d.n;
}

export function longLabel(d) {
  if (!d.n) return 'Miss';
  if (d.n === 25) return d.m === 2 ? 'Bullseye' : 'Outer bull';
  return (d.m === 3 ? 'Treble ' : d.m === 2 ? 'Double ' : 'Single ') + d.n;
}

export function parseLabel(s) {
  const t = s.trim().toUpperCase();
  if (t === 'BULL' || t === 'DB' || t === 'D25') return dart(25, 2);
  if (t === '25' || t === 'SB' || t === 'S25') return dart(25, 1);
  const match = /^([SDT]?)(\d{1,2})$/.exec(t);
  if (!match) return null;
  const n = Number(match[2]);
  if (n < 1 || n > 20) return null;
  return dart(n, match[1] === 'T' ? 3 : match[1] === 'D' ? 2 : 1);
}

export const ALL_DARTS = (() => {
  const out = [];
  for (let n = 1; n <= 20; n++) for (let m = 1; m <= 3; m++) out.push(dart(n, m));
  out.push(dart(25, 1), dart(25, 2));
  return out;
})();

export function isValidDart(d) {
  if (!d || !Number.isInteger(d.n) || !Number.isInteger(d.m)) return false;
  if (d.n === 0) return true;
  if (d.n === 25) return d.m === 1 || d.m === 2;
  return d.n >= 1 && d.n <= 20 && d.m >= 1 && d.m <= 3;
}

// Every total reachable with exactly `count` darts or fewer.
const reachable = [new Set([0])];
for (let k = 1; k <= 3; k++) {
  const set = new Set(reachable[k - 1]);
  for (const prev of reachable[k - 1]) for (const d of ALL_DARTS) set.add(prev + value(d));
  reachable.push(set);
}
export const isPossibleTotal = (total, count = 3) =>
  Number.isInteger(total) && count >= 0 && count <= 3 && reachable[count].has(total);
