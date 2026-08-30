/**
 * Placing pieces on the lattice and checking they do not collide.
 *
 * Collision rules (confirmed against the physical set):
 *   plastic x plastic  forbidden
 *   plastic x sweep    forbidden  (plastic in the train's path = crash)
 *   sweep   x sweep    allowed    (one train, same air used at different times)
 */

import {
  ROTS, add, applyM, cellKey, eqV, frame, inRange, mulM, rotIndexOf, transM,
  type Mat, type V3,
} from './math';
import { PIECES, type PieceDef, type PieceId } from './pieces';

export interface Cursor {
  cell: V3; // where the next piece's first plastic cube goes
  dir: V3;
  up: V3;
}

export const START: Cursor = { cell: [0, 0, 0], dir: [1, 0, 0], up: [0, 0, 1] };

export const sameCursor = (a: Cursor, b: Cursor) =>
  eqV(a.cell, b.cell) && eqV(a.dir, b.dir) && eqV(a.up, b.up);

export interface Step {
  piece: PieceId;
  rot: number; // index into ROTS
  origin: V3; // world cell of the piece's local (0,0,0)
  lane: number; // which lane the train entered by
  /** true when this is the second pass through an F that is already placed */
  reuse: boolean;
}

/**
 * The rotation that carries a piece's local lane entry onto the cursor.
 * Unique, because the connectors are keyed: matching dir AND up pins the roll.
 */
export function placementRot(piece: PieceDef, lane: number, cur: Cursor): number {
  const l = piece.lanes[lane].entry;
  const local: Mat = frame(l.dir, l.up);
  const world: Mat = frame(cur.dir, cur.up);
  return rotIndexOf(mulM(world, transM(local)));
}

export function cursorAfter(piece: PieceDef, lane: number, rot: number, origin: V3): Cursor {
  const m = ROTS[rot];
  const e = piece.lanes[lane].exit;
  return {
    cell: add(origin, applyM(m, e.next)),
    dir: applyM(m, e.dir),
    up: applyM(m, e.up),
  };
}

export const worldCells = (cells: V3[], rot: number, origin: V3): V3[] => {
  const m = ROTS[rot];
  return cells.map((c) => add(origin, applyM(m, c)));
};

/** Occupancy of a partially built track. */
export class Occupancy {
  plastic = new Set<number>();
  sweep = new Map<number, number>();

  canPlace(plastic: V3[], sweep: V3[]): boolean {
    for (const c of plastic) {
      if (!inRange(c)) return false;
      const k = cellKey(c);
      if (this.plastic.has(k) || this.sweep.has(k)) return false;
    }
    for (const c of sweep) {
      if (!inRange(c)) return false;
      if (this.plastic.has(cellKey(c))) return false;
    }
    return true;
  }

  addPiece(plastic: V3[], sweep: V3[]) {
    for (const c of plastic) this.plastic.add(cellKey(c));
    for (const c of sweep) {
      const k = cellKey(c);
      this.sweep.set(k, (this.sweep.get(k) ?? 0) + 1);
    }
  }

  removePiece(plastic: V3[], sweep: V3[]) {
    for (const c of plastic) this.plastic.delete(cellKey(c));
    for (const c of sweep) {
      const k = cellKey(c);
      const n = (this.sweep.get(k) ?? 1) - 1;
      if (n <= 0) this.sweep.delete(k);
      else this.sweep.set(k, n);
    }
  }
}

/** Replay a finished track to get every cube it uses, for rendering and stats. */
export function expand(steps: Step[]) {
  const plastic: { cell: V3; piece: PieceId }[] = [];
  const sweep: V3[] = [];
  for (const s of steps) {
    if (s.reuse) continue;
    const def = PIECES[s.piece];
    for (const c of worldCells(def.plastic, s.rot, s.origin)) plastic.push({ cell: c, piece: s.piece });
    for (const c of worldCells(def.sweep, s.rot, s.origin)) sweep.push(c);
  }
  return { plastic, sweep };
}

/** The rail centreline of the whole loop, as world-space points plus train up. */
export function railPath(steps: Step[], samplesPerPiece = 12) {
  const pts: { p: V3; up: V3 }[] = [];
  for (const s of steps) {
    const def = PIECES[s.piece];
    const lane = def.lanes[s.lane];
    const m = ROTS[s.rot];
    for (let i = 0; i < samplesPerPiece; i++) {
      const t = i / samplesPerPiece;
      const local = lane.rail(t);
      const lup = lane.railUp(t);
      pts.push({ p: add(s.origin, applyM(m, local)), up: applyM(m, lup) });
    }
  }
  return pts;
}

export function bbox(cells: V3[]) {
  const lo: [number, number, number] = [Infinity, Infinity, Infinity];
  const hi: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const c of cells) {
    for (let i = 0; i < 3; i++) {
      lo[i] = Math.min(lo[i], c[i]);
      hi[i] = Math.max(hi[i], c[i]);
    }
  }
  return { lo, hi, size: [hi[0] - lo[0] + 1, hi[1] - lo[1] + 1, hi[2] - lo[2] + 1] as [number, number, number] };
}

/**
 * Independent replay of a finished track using the plain vector maths, used to
 * verify what the table-driven search produced: every piece must attach where
 * the search said it did, nothing may collide, and the loop must close.
 */
export function validate(steps: Step[]): string[] {
  const errs: string[] = [];
  const occ = new Occupancy();
  let cur: Cursor = START;
  const seenF = new Map<string, number>();

  steps.forEach((s, i) => {
    const def = PIECES[s.piece];
    const rot = placementRot(def, s.lane, cur);
    if (!s.reuse && rot !== s.rot) errs.push(`step ${i} (${s.piece}): rotation ${s.rot} but replay says ${rot}`);
    if (!eqV(s.origin, cur.cell)) errs.push(`step ${i} (${s.piece}): origin ${s.origin} but cursor is at ${cur.cell}`);

    if (s.reuse) {
      const k = `${s.origin.join(',')}`;
      if (!seenF.has(k)) errs.push(`step ${i}: second pass through an F that was never placed`);
      cur = cursorAfter(def, s.lane, s.rot, s.origin);
      return;
    }

    const plastic = worldCells(def.plastic, rot, s.origin);
    const sweep = worldCells(def.sweep, rot, s.origin);
    if (!occ.canPlace(plastic, sweep)) errs.push(`step ${i} (${s.piece}) collides with the track already laid`);
    occ.addPiece(plastic, sweep);
    if (s.piece === 'F') seenF.set(s.origin.join(','), i);
    cur = cursorAfter(def, s.lane, rot, s.origin);
  });

  if (!sameCursor(cur, START)) {
    errs.push(`loop does not close: ends at ${cur.cell} heading ${cur.dir} up ${cur.up}`);
  }
  return errs;
}
