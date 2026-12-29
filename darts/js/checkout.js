import { ALL_DARTS, dart, value, parseLabel, isPossibleTotal } from './darts.js';

// Standard double-out checkout chart for a full three-dart visit.
const CHART_TEXT = `
170 T20 T20 Bull
167 T20 T19 Bull
164 T20 T18 Bull
161 T20 T17 Bull
160 T20 T20 D20
158 T20 T20 D19
157 T20 T19 D20
156 T20 T20 D18
155 T20 T19 D19
154 T20 T18 D20
153 T20 T19 D18
152 T20 T20 D16
151 T20 T17 D20
150 T20 T18 D18
149 T20 T19 D16
148 T20 T16 D20
147 T20 T17 D18
146 T20 T18 D16
145 T20 T15 D20
144 T20 T20 D12
143 T20 T17 D16
142 T20 T14 D20
141 T20 T19 D12
140 T20 T20 D10
139 T20 T13 D20
138 T20 T18 D12
137 T20 T19 D10
136 T20 T20 D8
135 Bull T15 D20
134 T20 T14 D16
133 T20 T19 D8
132 Bull Bull D16
131 T20 T13 D16
130 T20 T18 D8
129 T19 T16 D12
128 T18 T14 D16
127 T20 T17 D8
126 T19 T19 D6
125 25 T20 D20
124 T20 T16 D8
123 T19 T16 D9
122 T18 T18 D7
121 T20 T11 D14
120 T20 20 D20
119 T19 T12 D13
118 T20 18 D20
117 T20 17 D20
116 T20 16 D20
115 T20 15 D20
114 T20 14 D20
113 T20 13 D20
112 T20 12 D20
111 T20 11 D20
110 T20 10 D20
109 T20 9 D20
108 T20 16 D16
107 T19 10 D20
106 T20 10 D18
105 T20 13 D16
104 T18 18 D16
103 T19 10 D18
102 T20 10 D16
101 T17 10 D20
100 T20 D20
99 T19 10 D16
98 T20 D19
97 T19 D20
96 T20 D18
95 T19 D19
94 T18 D20
93 T19 D18
92 T20 D16
91 T17 D20
90 T18 D18
89 T19 D16
88 T16 D20
87 T17 D18
86 T18 D16
85 T15 D20
84 T20 D12
83 T17 D16
82 T14 D20
81 T19 D12
80 T20 D10
79 T13 D20
78 T18 D12
77 T19 D10
76 T20 D8
75 T17 D12
74 T14 D16
73 T19 D8
72 T16 D12
71 T13 D16
70 T18 D8
69 T15 D12
68 T16 D10
67 T17 D8
66 T10 D18
65 25 D20
64 T16 D8
63 T13 D12
62 T10 D16
61 25 D18
60 20 D20
59 19 D20
58 18 D20
57 17 D20
56 16 D20
55 15 D20
54 14 D20
53 13 D20
52 12 D20
51 11 D20
50 18 D16
49 9 D20
48 16 D16
47 15 D16
46 6 D20
45 13 D16
44 12 D16
43 11 D16
42 10 D16
41 9 D16
39 7 D16
37 5 D16
35 3 D16
33 1 D16
31 15 D8
29 13 D8
27 11 D8
25 9 D8
23 7 D8
21 5 D8
19 3 D8
17 1 D8
15 7 D4
13 5 D4
11 3 D4
9 1 D4
7 3 D2
5 1 D2
3 1 D1`;

export const CHART = new Map(
  CHART_TEXT.trim().split('\n').map((line) => {
    const [score, ...parts] = line.split(' ');
    return [Number(score), parts.map(parseLabel)];
  })
);

export function canFinish(d, out) {
  if (!d.n) return false;
  if (out === 'straight') return true;
  if (out === 'master') return d.m >= 2;
  return d.m === 2;
}

export const minLeft = (out) => (out === 'straight' ? 1 : 2);
export const maxCheckout = (out) => (out === 'double' ? 170 : 180);

// Lower is better.
const DOUBLE_PREF = [20, 16, 18, 12, 10, 8, 14, 6, 4, 19, 15, 11, 9, 13, 17, 7, 5, 3, 2, 1];
const TREBLE_PREF = [20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1];

function finishCost(d, out) {
  if (d.m === 1) return d.n === 25 ? 8 : (20 - d.n) * 0.1;
  if (d.m === 3) return 30 + TREBLE_PREF.indexOf(d.n);
  if (d.n === 25) return out === 'double' ? 26 : 28;
  return (out === 'double' ? 0 : 12) + DOUBLE_PREF.indexOf(d.n);
}

function setupCost(d) {
  if (d.m === 1) return d.n === 25 ? 14 : (20 - d.n) * 0.05;
  if (d.m === 3) return 20 + TREBLE_PREF.indexOf(d.n) * 1.2;
  if (d.n === 25) return 32;
  return 40 + DOUBLE_PREF.indexOf(d.n);
}

const cache = new Map();

function compute(score, dartsLeft, out) {
  const finishers = ALL_DARTS.filter((d) => canFinish(d, out));
  let best = null;
  let bestCost = Infinity;
  const consider = (route, cost) => {
    if (cost < bestCost) { bestCost = cost; best = route; }
  };
  for (const f of finishers) {
    const rest = score - value(f);
    const fc = finishCost(f, out);
    if (rest === 0) consider([f], fc);
    if (rest <= 0 || dartsLeft < 2) continue;
    for (const a of ALL_DARTS) {
      const r2 = rest - value(a);
      const c = fc + setupCost(a) + 25;
      if (r2 === 0) consider([a, f], c);
      if (r2 <= 0 || r2 > 60 || dartsLeft < 3 || c + 25 >= bestCost) continue;
      for (const b of ALL_DARTS) {
        if (value(b) !== r2) continue;
        // Throw the harder dart first.
        const [x, y] = setupCost(a) >= setupCost(b) ? [a, b] : [b, a];
        consider([x, y, f], c + setupCost(b) + 25);
      }
    }
  }
  return best;
}

/** Returns the recommended checkout route, or null if no finish is possible. */
export function checkout(score, dartsLeft = 3, out = 'double') {
  if (dartsLeft < 1 || score < minLeft(out) || score > Math.min(maxCheckout(out), 60 * dartsLeft)) return null;
  if (out === 'double') {
    if (score <= 40 && score % 2 === 0) return [dart(score / 2, 2)];
    const route = CHART.get(score);
    if (route && route.length <= dartsLeft) return route;
  }
  const key = `${out}:${score}:${dartsLeft}`;
  if (!cache.has(key)) cache.set(key, compute(score, dartsLeft, out));
  return cache.get(key);
}

/** Fewest darts that can check out `score`, or 0 if impossible. */
export function minCheckoutDarts(score, out = 'double') {
  if (score < minLeft(out) || score > maxCheckout(out)) return 0;
  for (let k = 1; k <= 3; k++) {
    for (const f of ALL_DARTS) {
      if (canFinish(f, out) && isPossibleTotal(score - value(f), k - 1)) return k;
    }
  }
  return 0;
}
