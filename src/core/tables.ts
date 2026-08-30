/**
 * Precomputed placement tables.
 *
 * Every piece, in every one of the 24 orientations, always occupies the same
 * cubes relative to where it is dropped. Because the cell-packing function is
 * linear, those cubes can be stored as integer KEY OFFSETS: the occupancy test
 * for a placement is then just `base + offset` lookups with no vector maths and
 * no allocation in the search's inner loop.
 */

import { COMPOSE, INVERSE, ROTS, applyM, frame, mulM, rotIndexOf, transM, type V3 } from './math';
import { PIECES, PIECE_IDS, type PieceId } from './pieces';

const SPAN = 512;
/** cellKey(a + b) === cellKey(a) + keyDelta(b) */
export const keyDelta = (v: V3): number => v[0] + v[1] * SPAN + v[2] * SPAN * SPAN;

export interface LaneTable {
  /** placement rotation for a cursor in orientation r is COMPOSE[r][entryInv] */
  entryInv: number;
  /** the cursor's orientation after this lane is COMPOSE[r][delta] */
  delta: number;
  /** indexed by PLACEMENT rotation */
  plastic: Int32Array[];
  sweep: Int32Array[];
  next: V3[];
  nextKey: Int32Array;
}

function buildLane(id: PieceId, laneIndex: number): LaneTable {
  const def = PIECES[id];
  const lane = def.lanes[laneIndex];
  const entryFrame = frame(lane.entry.dir, lane.entry.up);
  const exitFrame = frame(lane.exit.dir, lane.exit.up);
  const entryIdx = rotIndexOf(entryFrame);
  const delta = rotIndexOf(mulM(transM(entryFrame), exitFrame));

  const plastic: Int32Array[] = [];
  const sweep: Int32Array[] = [];
  const next: V3[] = [];
  const nextKey = new Int32Array(ROTS.length);

  for (let r = 0; r < ROTS.length; r++) {
    const m = ROTS[r];
    plastic.push(Int32Array.from(def.plastic.map((c) => keyDelta(applyM(m, c)))));
    sweep.push(Int32Array.from(def.sweep.map((c) => keyDelta(applyM(m, c)))));
    const n = applyM(m, lane.exit.next);
    next.push(n);
    nextKey[r] = keyDelta(n);
  }

  return { entryInv: INVERSE[entryIdx], delta, plastic, sweep, next, nextKey };
}

export const TABLE: Record<PieceId, LaneTable[]> = Object.fromEntries(
  PIECE_IDS.map((id) => [id, PIECES[id].lanes.map((_, i) => buildLane(id, i))]),
) as Record<PieceId, LaneTable[]>;

export { COMPOSE };
