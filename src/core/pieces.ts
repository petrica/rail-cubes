/**
 * The piece catalogue.
 *
 * LOCAL FRAME: every piece is described relative to its own FIRST PLASTIC CUBE,
 * which sits at (0,0,0). The train enters travelling +X with its "up" (the rail
 * surface normal) pointing +Z. `exit.next` is the cell where the NEXT piece's
 * first plastic cube goes.
 *
 * `plastic` are the cubes the part physically fills.
 * `sweep`   are the cubes the 1-cube train body passes through, always on the
 *           rail side of the arc.
 *
 * Arc radii that fall out of the measured geometry:
 *   A / B  radius 1.5, centred on the outer corner of the empty cell of the 2x2
 *   C      radius 1.0, plastic OUTSIDE the curve, train rides the inner corner
 *   E      radius 1.0, plastic INSIDE the curve, train swings round the outside
 */

import type { V3 } from './math';

export type PieceId = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';

export interface Lane {
  /** local entry, always at local cell (0,0,0) */
  entry: { dir: V3; up: V3 };
  /** local exit: `next` is the next piece's first plastic cube */
  exit: { next: V3; dir: V3; up: V3 };
  /** rail centreline in local continuous coordinates, t in [0,1] */
  rail: (t: number) => V3;
  /** train "up" along that centreline */
  railUp: (t: number) => V3;
}

export interface PieceDef {
  id: PieceId;
  name: string;
  color: string;
  plastic: V3[];
  sweep: V3[];
  lanes: Lane[];
  /** does it change the train's orientation? */
  isTurn: boolean;
  /** L1 distance the cursor advances - used as an admissible search bound */
  reach: number;
}

const HALF = 0.5;
const lerp = (a: V3, b: V3, t: number): V3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const quarter = (t: number) => (t * Math.PI) / 2;

const straightLane = (dir: V3, next: V3): Lane => {
  const from: V3 = [-dir[0] * HALF, -dir[1] * HALF, HALF];
  const to: V3 = [dir[0] * HALF, dir[1] * HALF, HALF];
  return {
    entry: { dir, up: [0, 0, 1] },
    exit: { next, dir, up: [0, 0, 1] },
    rail: (t) => lerp(from, to, t),
    railUp: () => [0, 0, 1],
  };
};

export const PIECES: Record<PieceId, PieceDef> = {
  D: {
    id: 'D',
    name: 'straight',
    color: '#e0a458',
    plastic: [[0, 0, 0]],
    sweep: [[0, 0, 1]],
    isTurn: false,
    reach: 1,
    lanes: [straightLane([1, 0, 0], [1, 0, 0])],
  },

  A: {
    id: 'A',
    name: 'curve left',
    color: '#e8c33a',
    plastic: [
      [0, 0, 0],
      [1, 0, 0],
      [1, 1, 0],
    ],
    // empty corner of the 2x2 is (0,1,0) and it stays genuinely free
    sweep: [
      [0, 0, 1],
      [1, 0, 1],
      [1, 1, 1],
    ],
    isTurn: true,
    reach: 3,
    lanes: [
      {
        entry: { dir: [1, 0, 0], up: [0, 0, 1] },
        exit: { next: [1, 2, 0], dir: [0, 1, 0], up: [0, 0, 1] },
        rail: (t) => {
          const a = quarter(t);
          return [-HALF + 1.5 * Math.sin(a), 1.5 - 1.5 * Math.cos(a), HALF];
        },
        railUp: () => [0, 0, 1],
      },
    ],
  },

  B: {
    id: 'B',
    name: 'curve right',
    color: '#c2453f',
    plastic: [
      [0, 0, 0],
      [1, 0, 0],
      [1, -1, 0],
    ],
    sweep: [
      [0, 0, 1],
      [1, 0, 1],
      [1, -1, 1],
    ],
    isTurn: true,
    reach: 3,
    lanes: [
      {
        entry: { dir: [1, 0, 0], up: [0, 0, 1] },
        exit: { next: [1, -2, 0], dir: [0, -1, 0], up: [0, 0, 1] },
        rail: (t) => {
          const a = quarter(t);
          return [-HALF + 1.5 * Math.sin(a), -1.5 + 1.5 * Math.cos(a), HALF];
        },
        railUp: () => [0, 0, 1],
      },
    ],
  },

  C: {
    id: 'C',
    name: 'climb',
    color: '#3f7fc2',
    plastic: [
      [0, 0, 0],
      [1, 0, 0],
      [1, 0, 1],
    ],
    // the empty corner of C's 2x2 is NOT free - it is where the train rides
    sweep: [[0, 0, 1]],
    isTurn: true,
    reach: 3,
    lanes: [
      {
        entry: { dir: [1, 0, 0], up: [0, 0, 1] },
        exit: { next: [1, 0, 2], dir: [0, 0, 1], up: [-1, 0, 0] },
        rail: (t) => {
          const a = quarter(t);
          return [-HALF + Math.sin(a), 0, 1.5 - Math.cos(a)];
        },
        railUp: (t) => {
          const a = quarter(t);
          return [-Math.sin(a), 0, Math.cos(a)];
        },
      },
    ],
  },

  E: {
    id: 'E',
    name: 'drop',
    color: '#4fa25c',
    plastic: [[0, 0, 0]],
    sweep: [
      [0, 0, 1],
      [1, 0, 1],
      [1, 0, 0],
    ],
    isTurn: true,
    reach: 1,
    lanes: [
      {
        entry: { dir: [1, 0, 0], up: [0, 0, 1] },
        exit: { next: [0, 0, -1], dir: [0, 0, -1], up: [1, 0, 0] },
        rail: (t) => {
          const a = quarter(t);
          return [-HALF + Math.sin(a), 0, -HALF + Math.cos(a)];
        },
        railUp: (t) => {
          const a = quarter(t);
          return [Math.sin(a), 0, Math.cos(a)];
        },
      },
    ],
  },

  F: {
    id: 'F',
    name: 'crossing',
    color: '#a8443f',
    plastic: [[0, 0, 0]],
    sweep: [[0, 0, 1]],
    isTurn: false,
    reach: 1,
    // Two lanes on one cube, both rails on the +Z face. Connectors are gendered
    // per lane, so each lane can only ever be driven one way.
    lanes: [straightLane([1, 0, 0], [1, 0, 0]), straightLane([0, 1, 0], [0, 1, 0])],
  },
};

export const PIECE_IDS: PieceId[] = ['A', 'B', 'C', 'D', 'E', 'F'];

/** What comes in the box. */
export const BOX_INVENTORY: Record<PieceId, number> = { A: 9, B: 8, C: 10, D: 34, E: 3, F: 2 };
