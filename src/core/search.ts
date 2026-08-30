/**
 * Randomised backtracking search for closed loops.
 *
 * The train's state between pieces is a cursor (cell, dir, up). Because the
 * connectors are keyed there is exactly ONE way to attach a given piece to a
 * given cursor, so the search only ever branches on WHICH piece comes next -
 * never on how to orient it. Branching factor is at most 6.
 *
 * Two admissible prunes do the heavy lifting:
 *   1. distance  - L1 back to the start must be within the reach the remaining
 *                  pieces can still deliver
 *   2. rotation  - the remaining turn pieces must be able to compose back to
 *                  the identity orientation, or the loop can never join up
 */

import { COMPOSE, INVERSE, ROTS, add, cellKey, frame, l1, mulM, rotIndexOf, sub, transM, type V3 } from './math';
import { BOX_INVENTORY, PIECES, PIECE_IDS, type PieceId } from './pieces';
import { START, type Step, bbox, expand } from './track';
import { TABLE } from './tables';

// ---- seeded RNG ------------------------------------------------------------
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

// ---- minimum turns to get back to identity ---------------------------------
const IDENTITY_ROT = rotIndexOf(frame([1, 0, 0], [0, 0, 1]));

const turnDeltas: number[] = PIECE_IDS.filter((id) => PIECES[id].isTurn).map((id) => {
  const lane = PIECES[id].lanes[0];
  const le = frame(lane.entry.dir, lane.entry.up);
  const lx = frame(lane.exit.dir, lane.exit.up);
  return rotIndexOf(mulM(transM(le), lx));
});

/** MIN_TURNS[r] = fewest turn pieces whose deltas compose to rotation r. */
const MIN_TURNS: number[] = (() => {
  const dist = new Array<number>(ROTS.length).fill(Infinity);
  dist[IDENTITY_ROT] = 0;
  const queue = [IDENTITY_ROT];
  for (let i = 0; i < queue.length; i++) {
    const r = queue[i];
    for (const d of turnDeltas) {
      const n = COMPOSE[r][d];
      if (dist[n] === Infinity) {
        dist[n] = dist[r] + 1;
        queue.push(n);
      }
    }
  }
  return dist;
})();

// ---- options ---------------------------------------------------------------
export interface GenOptions {
  counts: Record<PieceId, number>;
  /** every piece in the inventory must be used */
  useAll: boolean;
  /** only meaningful when useAll is false */
  minPieces: number;
  seed: number;
  /** 0 = flat and simple, 1 = tall and twisty */
  adventure: number;
  /** node budget for a single attempt */
  maxNodes: number;
  /** budget for the cheap short-loop attempts that guarantee a result */
  shortNodes: number;
  /** how many distinct loop lengths to try around the slider's preference */
  lengthBand: number;
  /** node budget for the whole call, so a hopeless inventory fails fast */
  totalNodes: number;
  attempts: number;
  /** how many loops to find before picking the best-scoring one */
  maxSolutions: number;
}

export const defaultOptions = (): GenOptions => ({
  counts: { ...BOX_INVENTORY },
  useAll: false,
  minPieces: 8,
  seed: (Math.random() * 2 ** 31) | 0,
  adventure: 0.5,
  maxNodes: 160_000,
  shortNodes: 120_000,
  lengthBand: 8,
  totalNodes: 5_000_000,
  attempts: 60,
  maxSolutions: 12,
});

export interface Solution {
  steps: Step[];
  stats: TrackStats;
  score: number;
}

export interface TrackStats {
  pieces: number;
  used: Record<PieceId, number>;
  cells: number;
  size: [number, number, number];
  height: number;
  turns: number;
  climbs: number;
  usesCrossing: boolean;
}

/**
 * Bias piece choice by the adventure slider: at 1 we reach for climbs and turns
 * first, at 0 we reach for straights first.
 */
function weightFor(id: PieceId, a: number): number {
  if (id === 'C' || id === 'E') return 0.25 + a * 2.5;
  if (id === 'A' || id === 'B') return 0.6 + a * 1.0;
  if (id === 'F') return 0.4 + a * 0.8;
  return 1.6 - a * 1.0; // D
}

const isTurnId = (id: PieceId) => PIECES[id].isTurn;
const stepCost = (id: PieceId) => (id === 'F' ? 2 : 1);

/**
 * Draw a sub-inventory of exactly `targetSteps` traversals from the box.
 *
 * Solving "use exactly these pieces" is far easier than "use at least N of
 * whatever you like": once the counts are fixed they deplete as the search goes,
 * which keeps the reach and rotation bounds tight all the way down. Without this
 * a 45-piece loop out of a 66-piece box is effectively unsearchable.
 */
function sampleInventory(
  box: Record<PieceId, number>,
  targetSteps: number,
  rand: () => number,
  adventure: number,
): Record<PieceId, number> | null {
  const sub: Record<PieceId, number> = { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0 };

  // Decide the shape of the multiset first, then fill it. Drawing piece by piece
  // gives wildly unbalanced samples - twice as many left curves as right, say -
  // and those almost never close.
  let steps = targetSteps;

  // A crossing costs two steps and forces the track back through one cube, so
  // only on loops long enough to have somewhere to cross.
  if (box.F > 0 && targetSteps >= 16) {
    const want = rand();
    sub.F = want < 0.18 ? Math.min(2, box.F) : want < 0.42 ? 1 : 0;
    steps -= sub.F * 2;
  }

  // Clamp the turn count to what the box can actually supply, and to what the
  // straights can cover. Without this a long target asks for more curves than
  // exist and every sample is rejected.
  const maxTurns = Math.min(steps, box.A + box.B + box.C + box.E);
  const minTurns = Math.max(4, steps - box.D);
  if (minTurns > maxTurns) return null;

  const turnFraction = 0.32 + adventure * 0.34 + (rand() - 0.5) * 0.14;
  let turns = Math.round(steps * Math.max(0.2, Math.min(0.85, turnFraction)));
  turns = Math.max(minTurns, Math.min(maxTurns, turns));
  if (turns % 2 === 1) turns += turns + 1 <= maxTurns ? 1 : -1; // quarter-turns must be even
  if (turns % 2 === 1 || turns < minTurns || turns > maxTurns) return null;

  // split turns between yaw (A/B) and pitch (C/E), respecting what is in stock
  const pitchShare = 0.25 + adventure * 0.4 + (rand() - 0.5) * 0.2;
  let pitch = Math.round(turns * Math.max(0.05, Math.min(0.85, pitchShare)));
  pitch = Math.max(Math.max(0, turns - (box.A + box.B)), Math.min(pitch, Math.min(turns, box.C + box.E)));
  const yaw = turns - pitch;
  if (yaw > box.A + box.B || pitch > box.C + box.E) return null;

  // Balance each pair near evenly. A loop whose left and right curves are wildly
  // uneven cannot bring the train back to its starting heading.
  sub.A = Math.min(box.A, Math.max(yaw - box.B, Math.round(yaw / 2 + (rand() - 0.5) * 2)));
  sub.B = yaw - sub.A;
  if (sub.A < 0 || sub.B < 0 || sub.A > box.A || sub.B > box.B) return null;

  sub.E = Math.min(box.E, Math.max(pitch - box.C, Math.round(pitch * (0.2 + rand() * 0.3))));
  sub.C = pitch - sub.E;
  if (sub.C < 0 || sub.E < 0 || sub.C > box.C || sub.E > box.E) return null;

  sub.D = steps - turns;
  if (sub.D < 0 || sub.D > box.D) return null;

  return sub;
}

// ---- one attempt -----------------------------------------------------------
interface Cur {
  cell: V3;
  key: number; // packed cell key, kept in step with `cell`
  rot: number; // index into ROTS: column 0 is the heading, column 2 is "up"
}

interface Pending {
  origin: V3;
  originKey: number;
  rot: number; // the placed F's own rotation
  lane: number;
  entryRot: number; // the orientation a train must arrive in to use this lane
  exitCell: V3; // where the train lands after taking this lane
  /** step index by which this lane must have been taken */
  deadline: number;
}

interface Attempt {
  solutions: Step[][];
  nodes: number;
}

/**
 * One depth-first attempt at a loop of exactly `targetSteps` traversals.
 *
 * Committing to a length up front is what makes this tractable: it turns the
 * two admissible bounds into a hard "can we still get home in the steps we have
 * left" test at every node, instead of a bound that only bites near the end.
 */
function runAttempt(opts: GenOptions, rand: () => number, targetSteps: number, out: Attempt) {
  const counts: Record<PieceId, number> = { ...opts.counts };
  const plasticSet = new Set<number>();
  const sweepCount = new Map<number, number>();
  const steps: Step[] = [];
  const pending: Pending[] = [];

  // reach-3 pieces (the big curves) and reach-1 pieces, tracked so the
  // remaining-distance bound only counts the steps we can actually still take
  let r3 = counts.A + counts.B + counts.C;
  let r1 = counts.D + counts.E + counts.F;
  let turnsLeft = PIECE_IDS.reduce((n, id) => n + (PIECES[id].isTurn ? counts[id] : 0), 0);
  let placed = 0;
  const exactTurns = opts.useAll;

  const maxReach = (k: number) =>
    3 * Math.min(k, r3) + Math.min(Math.max(0, k - r3), r1 + pending.length);

  const weightOf = (id: PieceId) => weightFor(id, opts.adventure);

  const startKey = cellKey(START.cell);

  /** cheapest a leg can be: L1 distance in steps, and turns to re-orient */
  const legSteps = (from: V3, fromRot: number, to: V3, toRot: number) =>
    Math.max(Math.ceil(l1(sub(to, from)) / 3), MIN_TURNS[COMPOSE[INVERSE[fromRot]][toRot]]);
  const legDist = (from: V3, to: V3) => l1(sub(to, from));

  /**
   * Lower bound on the steps and the travel still required: visit every unused
   * crossing lane in some order, then return to the start. Enumerated exactly
   * for up to two pending lanes, which is all a normal box can produce at once.
   */
  const routeBound = (cur: Cur): { steps: number; dist: number } | null => {
    if (pending.length === 0) {
      return { steps: legSteps(cur.cell, cur.rot, START.cell, IDENTITY_ROT), dist: legDist(cur.cell, START.cell) };
    }
    const orders: Pending[][] =
      pending.length === 1
        ? [pending]
        : pending.length === 2
          ? [[pending[0], pending[1]], [pending[1], pending[0]]]
          : [pending];
    let best: { steps: number; dist: number } | null = null;
    for (const order of orders) {
      let steps = 0;
      let dist = 0;
      let cell = cur.cell;
      let rot = cur.rot;
      for (const p of order) {
        steps += legSteps(cell, rot, p.origin, p.entryRot) + 1; // + the lane itself
        dist += legDist(cell, p.origin) + 1;
        cell = p.exitCell;
        rot = p.entryRot; // a crossing lane is straight, so the orientation is unchanged
      }
      steps += legSteps(cell, rot, START.cell, IDENTITY_ROT);
      dist += legDist(cell, START.cell);
      if (!best || steps < best.steps) best = { steps, dist };
    }
    return best;
  };


  type Cand = { kind: 'place'; id: PieceId; lane: number } | { kind: 'reuse'; index: number };

  const dfs = (cur: Cur): boolean => {
    if (out.nodes++ > opts.maxNodes) return true; // out of budget, unwind

    if (placed > 0 && cur.key === startKey && cur.rot === IDENTITY_ROT) {
      const complete = pending.length === 0;
      const enough = opts.useAll ? PIECE_IDS.every((id) => counts[id] === 0) : placed >= opts.minPieces;
      if (complete && enough) {
        out.solutions.push(steps.map((x) => ({ ...x })));
        if (out.solutions.length >= opts.maxSolutions) return true;
      }
      return false; // loop is closed either way - cannot drive on past the start
    }

    const k = targetSteps - placed;
    if (k <= 0) return false;

    // Route bound. The loop still has to visit every unused crossing lane AND
    // get home, so the bound is over the whole remaining ROUTE, not just the
    // distance back to the start. Without this the search places a crossing and
    // then wanders, only ever picking up its second lane by coincidence - which
    // is why two crossings were never found.
    const route = routeBound(cur);
    if (route === null) return false;
    if (route.steps > k) return false;
    if (route.dist > maxReach(k - pending.length)) return false;

    // Deadlines. When a crossing goes down, the search commits to coming back
    // for its second lane within a set number of steps. Without that commitment
    // the walk has no reason to ever return, and only picks the lane up by
    // coincidence - which is why two crossings were never found.
    for (let i = 0; i < pending.length; i++) {
      const p = pending[i];
      if (placed + legSteps(cur.cell, cur.rot, p.origin, p.entryRot) > p.deadline) return false;
    }

    // can the remaining turns still undo our orientation?
    const need = MIN_TURNS[INVERSE[cur.rot]];
    if (need > Math.min(turnsLeft, k)) return false;
    // Every remaining turn has to be used, and turn-count parity is invariant,
    // so a leftover of odd size can never compose back to the identity.
    if (exactTurns && (turnsLeft - need) % 2 === 1) return false;

    const cands: Cand[] = [];
    // a pending F lane is free track, so always try it first
    for (let i = 0; i < pending.length; i++) {
      if (pending[i].originKey === cur.key && pending[i].entryRot === cur.rot) {
        cands.push({ kind: 'reuse', index: i });
      }
    }
    const placeable: { kind: 'place'; id: PieceId; lane: number }[] = [];
    for (const id of PIECE_IDS) {
      if (counts[id] === 0) continue;
      // an F is only worth placing if we can still afford its second pass
      if (id === 'F' && k < 2) continue;
      for (let lane = 0; lane < PIECES[id].lanes.length; lane++) placeable.push({ kind: 'place', id, lane });
    }
    // Candidate ordering. With slack to spare we shuffle by weight (exponential
    // race: heavier pieces tend to come first, every ordering stays reachable)
    // so the tracks stay varied. As the slack runs out we switch to steering -
    // ordering by how much closer each candidate leaves us to the rest of the
    // route. Random ordering alone will not thread a train back onto a crossing's
    // second lane; that needs aiming.
    const slack = k - route.steps;
    let urgent = false;
    for (let i = 0; i < pending.length; i++) {
      if (pending[i].deadline - placed <= 8) { urgent = true; break; }
    }
    const steering = slack <= 6 || urgent;
    const keyed = placeable.map((c) => {
      const noise = -Math.log(Math.max(1e-9, rand())) / weightOf(c.id);
      if (!steering) return { c, k: noise };
      const tab = TABLE[c.id][c.lane];
      const rot = COMPOSE[cur.rot][tab.entryInv];
      const after: Cur = {
        cell: add(cur.cell, tab.next[rot]),
        key: cur.key + tab.nextKey[rot],
        rot: COMPOSE[cur.rot][tab.delta],
      };
      const rb = routeBound(after);
      return { c, k: (rb ? rb.steps : 99) * 2 + noise * 0.6 };
    });
    keyed.sort((x, y) => x.k - y.k);
    for (const e of keyed) cands.push(e.c);

    for (const cand of cands) {
      if (cand.kind === 'reuse') {
        const p = pending[cand.index];
        const tab = TABLE.F[p.lane];
        pending.splice(cand.index, 1);
        steps.push({ piece: 'F', rot: p.rot, origin: p.origin, lane: p.lane, reuse: true });
        placed++;
        const stop = dfs({
          cell: add(p.origin, tab.next[p.rot]),
          key: p.originKey + tab.nextKey[p.rot],
          rot: COMPOSE[p.entryRot][tab.delta],
        });
        placed--;
        steps.pop();
        pending.splice(cand.index, 0, p);
        if (stop) return true;
        continue;
      }

      const def = PIECES[cand.id];
      const tab = TABLE[cand.id][cand.lane];
      const rot = COMPOSE[cur.rot][tab.entryInv];
      const plastic = tab.plastic[rot];
      const sweep = tab.sweep[rot];

      // collision: plastic x plastic and plastic x sweep are forbidden,
      // sweep x sweep is fine - there is only ever one train
      let clash = false;
      for (let i = 0; i < plastic.length; i++) {
        const key = cur.key + plastic[i];
        if (plasticSet.has(key) || sweepCount.has(key)) { clash = true; break; }
      }
      if (!clash) {
        for (let i = 0; i < sweep.length; i++) {
          if (plasticSet.has(cur.key + sweep[i])) { clash = true; break; }
        }
      }
      if (clash) continue;

      for (let i = 0; i < plastic.length; i++) plasticSet.add(cur.key + plastic[i]);
      for (let i = 0; i < sweep.length; i++) {
        const key = cur.key + sweep[i];
        sweepCount.set(key, (sweepCount.get(key) ?? 0) + 1);
      }
      counts[cand.id]--;
      if (def.reach === 3) r3--; else r1--;
      if (def.isTurn) turnsLeft--;
      steps.push({ piece: cand.id, rot, origin: cur.cell, lane: cand.lane, reuse: false });
      placed++;

      if (cand.id === 'F') {
        const other = 1 - cand.lane;
        const otherTab = TABLE.F[other];
        pending.push({
          origin: cur.cell,
          originKey: cur.key,
          rot,
          lane: other,
          entryRot: COMPOSE[rot][INVERSE[otherTab.entryInv]],
          exitCell: add(cur.cell, otherTab.next[rot]),
          deadline: placed + 4 + Math.floor(rand() * 16),
        });
      }

      const stop = dfs({
        cell: add(cur.cell, tab.next[rot]),
        key: cur.key + tab.nextKey[rot],
        rot: COMPOSE[cur.rot][tab.delta],
      });

      if (cand.id === 'F') pending.pop();
      placed--;
      steps.pop();
      if (def.isTurn) turnsLeft++;
      if (def.reach === 3) r3++; else r1++;
      counts[cand.id]++;
      for (let i = 0; i < plastic.length; i++) plasticSet.delete(cur.key + plastic[i]);
      for (let i = 0; i < sweep.length; i++) {
        const key = cur.key + sweep[i];
        const n = (sweepCount.get(key) ?? 1) - 1;
        if (n <= 0) sweepCount.delete(key);
        else sweepCount.set(key, n);
      }

      if (stop) return true;
    }
    return false;
  };

  dfs({ cell: START.cell, key: startKey, rot: IDENTITY_ROT });
}

// ---- scoring ---------------------------------------------------------------
export function statsFor(steps: Step[]): TrackStats {
  const { plastic } = expand(steps);
  const box = bbox(plastic.map((p) => p.cell));
  const used = { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0 } as Record<PieceId, number>;
  let turns = 0;
  let climbs = 0;
  for (const s of steps) {
    if (!s.reuse) used[s.piece]++;
    if (PIECES[s.piece].isTurn) turns++;
    if (s.piece === 'C' || s.piece === 'E') climbs++;
  }
  return {
    pieces: steps.filter((s) => !s.reuse).length,
    used,
    cells: plastic.length,
    size: box.size,
    height: box.size[2],
    turns,
    climbs,
    usesCrossing: used.F > 0,
  };
}

export function scoreOf(st: TrackStats, adventure: number): number {
  const n = Math.max(1, st.pieces);
  const vertical = Math.min(1, (st.height - 1) / 6);
  const twisty = Math.min(1, st.turns / n / 0.6);
  const climbRatio = Math.min(1, st.climbs / n / 0.4);
  const compact = Math.min(1, n / Math.max(1, st.size[0] * st.size[1] * st.size[2] / 6));
  const wild = 0.45 * vertical + 0.3 * twisty + 0.25 * climbRatio;
  const calm = 0.5 * compact + 0.5 * (1 - vertical);
  return adventure * wild + (1 - adventure) * calm + (st.usesCrossing ? 0.05 : 0);
}

// ---- public entry point ----------------------------------------------------
export function generate(opts: GenOptions): Solution | null {
  const totalPieces = PIECE_IDS.reduce((n, id) => n + opts.counts[id], 0);
  const maxSteps = totalPieces + opts.counts.F;
  const lo = opts.useAll ? maxSteps : Math.max(4, Math.min(opts.minPieces, maxSteps));
  const lengths: number[] = [];
  for (let n = lo; n <= maxSteps; n++) lengths.push(n);

  // Longer loops when the slider is high, shorter when it is low. Only a narrow
  // band of lengths is tried: a big box offers dozens of possible lengths, and
  // spreading the node budget over all of them means no single length gets
  // enough search to succeed.
  const band = lengths
    .map((n) => ({ n, w: Math.abs((n - lo) / Math.max(1, maxSteps - lo) - opts.adventure) }))
    .sort((x, y) => x.w - y.w)
    .map((e) => e.n)
    .slice(0, Math.max(1, Math.min(lengths.length, opts.lengthBand)));

  // Above this length, picking freely from the box stops working and we switch
  // to drawing a fixed sub-inventory of exactly the target size.
  const subThreshold = Math.max(16, Math.round(maxSteps * 0.3));

  const found: Solution[] = [];
  const seenLengths = new Set<number>();
  const base = rng(opts.seed);

  const attempt = (target: number, budget: number, index: number, cap: number): number => {
    const rand = rng(((base() * 2 ** 32) | 0) ^ (index * 0x9e3779b9));
    // Short loops: pick freely from the whole box - plenty of choice, and the
    // length bound alone keeps things tight. Long loops: draw a sub-inventory of
    // exactly the target size and solve "use all of these", because a fixed
    // multiset is what keeps the reach and rotation bounds biting all the way
    // down. Neither approach works in the other's regime.
    const useSub = !opts.useAll && target > subThreshold;
    const sub = useSub ? sampleInventory(opts.counts, target, rand, opts.adventure) : opts.counts;
    if (!sub) return 0;
    const out: Attempt = { solutions: [], nodes: 0 };
    runAttempt(
      { ...opts, counts: sub, useAll: opts.useAll || useSub, maxNodes: budget, maxSolutions: cap },
      rand,
      target,
      out,
    );
    for (const steps of out.solutions) {
      const stats = statsFor(steps);
      found.push({ steps, stats, score: scoreOf(stats, opts.adventure) });
      seenLengths.add(steps.length);
    }
    return out.nodes;
  };

  // Pass 1: a few cheap attempts at the shortest lengths. These almost always
  // succeed, so the call has something to return even if the ambitious pass
  // comes up empty. Skipped when the user demanded the whole inventory.
  let spent = 0;
  if (!opts.useAll) {
    for (let i = 0; i < 4 && !found.length; i++) {
      spent += attempt(lengths[Math.min(i, lengths.length - 1)], opts.shortNodes, i, 2);
    }
  }

  // Pass 2: the lengths the slider actually asked for. Its stopping conditions
  // count only what IT found - otherwise the safety net from pass 1 satisfies
  // them instantly and the slider never gets to do anything.
  const before = found.length;
  const beforeLengths = seenLengths.size;
  for (let i = 0; i < opts.attempts; i++) {
    const budget = Math.min(opts.maxNodes, opts.totalNodes - spent);
    if (budget <= 0) break;
    spent += attempt(band[i % band.length], budget, 1000 + i, opts.maxSolutions);
    if (found.length - before >= opts.maxSolutions) break;
    if (i >= band.length && found.length - before >= 6 && seenLengths.size - beforeLengths >= 3) break;
  }

  if (!found.length) return null;

  // Pick a length first, then a track of that length, rather than taking the
  // single best-scoring loop - otherwise Generate keeps returning the same
  // track because one shape scores well.
  const byLength = new Map<number, Solution[]>();
  for (const sol of found) {
    const n = sol.steps.length;
    const bucket = byLength.get(n);
    if (bucket) bucket.push(sol);
    else byLength.set(n, [sol]);
  }
  const buckets = [...byLength.entries()].sort((x, y) => x[0] - y[0]);
  // weight toward the length the slider asked for
  const weights = buckets.map(([n]) => {
    const pos = (n - lo) / Math.max(1, maxSteps - lo);
    return 0.05 + Math.exp(-Math.pow(pos - opts.adventure, 2) / 0.04);
  });
  let pick = base() * weights.reduce((x, y) => x + y, 0);
  let chosen = buckets[0][1];
  for (let i = 0; i < buckets.length; i++) {
    pick -= weights[i];
    if (pick <= 0) { chosen = buckets[i][1]; break; }
  }
  chosen = [...chosen].sort((x, y) => y.score - x.score);
  const pool = chosen.slice(0, Math.max(1, Math.ceil(chosen.length * 0.5)));
  return pool[Math.floor(base() * pool.length) % pool.length];
}

/**
 * A quarter-turn is an odd element of the cube's rotation group, so a closed
 * loop must use an EVEN number of turn pieces. When the whole inventory has to
 * be used that is decidable before searching at all.
 */
export function oddTurnCount(counts: Record<PieceId, number>): boolean {
  return PIECE_IDS.reduce((n, id) => n + (PIECES[id].isTurn ? counts[id] : 0), 0) % 2 === 1;
}

/** Human-readable sequence, e.g. "C -> C -> D -> F(1) -> A -> F(2)". */
export function sequenceOf(steps: Step[]): string {
  return steps.map((s, i) => crossingLabel(steps, i) ?? s.piece).join(' → ');
}

/** e.g. "F1a" - first crossing, first pass. Null for anything that is not an F. */
export function crossingLabel(steps: Step[], index: number): string | null {
  const step = steps[index];
  if (step.piece !== 'F') return null;
  const key = step.origin.join(',');
  const order: string[] = [];
  for (const s of steps) {
    if (s.piece === 'F' && !s.reuse) order.push(s.origin.join(','));
  }
  const which = order.indexOf(key) + 1;
  return `F${which}${step.reuse ? 'b' : 'a'}`;
}
