/**
 * Headless generator + geometry self-test.
 *   npm run cli -- --check          run the geometry assertions
 *   npm run cli -- --seed 42        generate one track
 */
import { PIECES } from '../src/core/pieces';
import { START, cursorAfter, placementRot, sameCursor, worldCells, expand, bbox } from '../src/core/track';
import { defaultOptions, generate, sequenceOf, statsFor } from '../src/core/search';
import type { V3 } from '../src/core/math';

function chain(ids: (keyof typeof PIECES)[]) {
  let cur = START;
  const cells: V3[] = [];
  const sweeps: V3[] = [];
  for (const id of ids) {
    const def = PIECES[id];
    const rot = placementRot(def, 0, cur);
    cells.push(...worldCells(def.plastic, rot, cur.cell));
    sweeps.push(...worldCells(def.sweep, rot, cur.cell));
    cur = cursorAfter(def, 0, rot, cur.cell);
  }
  return { cur, cells, sweeps };
}

function check() {
  const fmt = (v: V3) => `(${v.join(',')})`;
  let fails = 0;
  const ok = (name: string, cond: boolean, extra = '') => {
    console.log(`${cond ? '  ok  ' : ' FAIL '} ${name}${extra ? '  ' + extra : ''}`);
    if (!cond) fails++;
  };

  // four climbs make a closed vertical circle
  const c4 = chain(['C', 'C', 'C', 'C']);
  ok('4 x C closes the loop', sameCursor(c4.cur, START), `ended ${fmt(c4.cur.cell)} dir ${fmt(c4.cur.dir)} up ${fmt(c4.cur.up)}`);
  const uniq = new Set(c4.cells.map((c) => c.join(',')));
  ok('4 x C fills 12 distinct cubes', uniq.size === 12, `got ${uniq.size}`);
  ok('4 x C spans a 4x4 in x-z', (() => { const b = bbox(c4.cells); return b.size[0] === 4 && b.size[1] === 1 && b.size[2] === 4; })(),
     `size ${bbox(c4.cells).size.join('x')}`);
  const sweepSet = new Set(c4.sweeps.map((c) => c.join(',')));
  ok('4 x C train rides the 4 inner cubes', sweepSet.size === 4 && [...sweepSet].every((k) => !uniq.has(k)));

  // two drops make a 180
  const e2 = chain(['E', 'E']);
  ok('2 x E turns the train 180', e2.cur.dir[0] === -1 && e2.cur.dir[1] === 0 && e2.cur.dir[2] === 0,
     `dir ${fmt(e2.cur.dir)}`);

  // four lefts make a flat circle
  const a4 = chain(['A', 'A', 'A', 'A']);
  ok('4 x A closes the loop', sameCursor(a4.cur, START), `ended ${fmt(a4.cur.cell)}`);
  ok('4 x A fills 12 cubes in a 4x4', (() => {
    const b = bbox(a4.cells);
    return new Set(a4.cells.map((c) => c.join(','))).size === 12 && b.size[0] === 4 && b.size[1] === 4;
  })());

  // A reversed is geometrically B (they are mirror images) - sanity on the table
  const a = PIECES.A, b = PIECES.B;
  ok('A and B are mirror images', a.plastic.every((c, i) => c[0] === b.plastic[i][0] && c[1] === -b.plastic[i][1] && c[2] === b.plastic[i][2]));

  // reach values match the lane geometry
  for (const id of Object.keys(PIECES) as (keyof typeof PIECES)[]) {
    const def = PIECES[id];
    const r = def.lanes[0].exit.next;
    const l1 = Math.abs(r[0]) + Math.abs(r[1]) + Math.abs(r[2]);
    ok(`${id} reach matches its exit offset`, l1 === def.reach, `${l1} vs ${def.reach}`);
  }

  console.log(fails ? `\n${fails} FAILED` : '\nall geometry checks passed');
  return fails;
}

const args = process.argv.slice(2);
if (args.includes('--check')) {
  process.exit(check() ? 1 : 0);
}

const seedArg = args.indexOf('--seed');
const opts = defaultOptions();
if (seedArg >= 0) opts.seed = Number(args[seedArg + 1]);
if (args.includes('--all')) opts.useAll = true;
const advArg = args.indexOf('--adventure');
if (advArg >= 0) opts.adventure = Number(args[advArg + 1]);

const t0 = Date.now();
const sol = generate(opts);
const ms = Date.now() - t0;
if (!sol) {
  console.log(`no loop found in ${ms}ms with seed ${opts.seed}`);
} else {
  const st = statsFor(sol.steps);
  console.log(`seed ${opts.seed}  ${ms}ms`);
  console.log(`pieces ${st.pieces}  cubes ${st.cells}  size ${st.size.join('x')}  turns ${st.turns}  score ${sol.score.toFixed(3)}`);
  console.log(`used  ${Object.entries(st.used).map(([k, v]) => `${k}:${v}`).join('  ')}`);
  console.log(sequenceOf(sol.steps));
}
