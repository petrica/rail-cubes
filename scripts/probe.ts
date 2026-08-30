import { defaultOptions, generate, sequenceOf, statsFor } from '../src/core/search';
import { validate } from '../src/core/track';
import type { PieceId } from '../src/core/pieces';

const BOX: Record<PieceId, number> = { A: 9, B: 8, C: 10, D: 34, E: 3, F: 2 };

let bad = 0;
let none = 0;
const times: number[] = [];
console.log('seed   ms    pieces  size        turns  sequence');
for (let seed = 1; seed <= 20; seed++) {
  const opts = defaultOptions();
  opts.counts = { ...BOX };
  opts.minPieces = 10;
  opts.adventure = 0.6;
  opts.seed = seed;
  const t0 = Date.now();
  const sol = generate(opts);
  const ms = Date.now() - t0;
  times.push(ms);
  if (!sol) { console.log(`${String(seed).padEnd(6)} ${String(ms).padEnd(5)} none`); none++; continue; }
  const st = statsFor(sol.steps);
  const errs = validate(sol.steps);
  if (errs.length) { bad++; console.log(`  INVALID: ${errs.join(' | ')}`); }
  console.log(
    `${String(seed).padEnd(6)} ${String(ms).padEnd(5)} ${String(st.pieces).padEnd(7)} ${st.size.join('x').padEnd(11)} ${String(st.turns).padEnd(6)} ${sequenceOf(sol.steps)}`,
  );
}
times.sort((a, b) => a - b);
console.log(`\nmedian ${times[10]}ms  max ${times[times.length - 1]}ms  failures ${none}  invalid ${bad}`);
