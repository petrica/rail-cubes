/**
 * Lattice + rotation maths for the track builder.
 *
 * World frame: right-handed, +Z is up. Cells are unit cubes centred on
 * integer coordinates, so cell (x,y,z) spans [x-0.5, x+0.5] etc.
 *
 * A rotation is stored as a 3x3 integer matrix held as its three COLUMNS.
 * There are exactly 24 of them (the proper rotations of a cube) and every
 * piece placement in the app is one of those 24 plus a translation.
 */

export type V3 = readonly [number, number, number];
export type Mat = readonly [V3, V3, V3]; // columns

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const neg = (a: V3): V3 => [-a[0], -a[1], -a[2]];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const eqV = (a: V3, b: V3) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
export const l1 = (a: V3) => Math.abs(a[0]) + Math.abs(a[1]) + Math.abs(a[2]);

export const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** M . v, where M is held as columns. */
export const applyM = (m: Mat, v: V3): V3 => [
  m[0][0] * v[0] + m[1][0] * v[1] + m[2][0] * v[2],
  m[0][1] * v[0] + m[1][1] * v[1] + m[2][1] * v[2],
  m[0][2] * v[0] + m[1][2] * v[1] + m[2][2] * v[2],
];

export const mulM = (a: Mat, b: Mat): Mat => [applyM(a, b[0]), applyM(a, b[1]), applyM(a, b[2])];

export const transM = (m: Mat): Mat => [
  [m[0][0], m[1][0], m[2][0]],
  [m[0][1], m[1][1], m[2][1]],
  [m[0][2], m[1][2], m[2][2]],
];

/**
 * The orientation frame of a train travelling `dir` with the rail's surface
 * normal (its "up") pointing `up`. Columns are [dir, left, up] and the result
 * is always a proper rotation, which is what makes the placement unique:
 * the connectors are keyed, so matching dir and up leaves no freedom.
 */
export const frame = (dir: V3, up: V3): Mat => [dir, cross(up, dir), up];

export const AXES: V3[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

export const axisIndex = (v: V3): number => AXES.findIndex((a) => eqV(a, v));

const rotKey = (m: Mat) => axisIndex(applyM(m, [1, 0, 0])) * 6 + axisIndex(applyM(m, [0, 0, 1]));

/** All 24 orientations, and a lookup from (dir,up) to an index into it. */
export const ROTS: Mat[] = [];
const ROT_BY_KEY = new Map<number, number>();
for (const d of AXES) {
  for (const u of AXES) {
    if (dot(d, u) !== 0) continue;
    const m = frame(d, u);
    ROT_BY_KEY.set(rotKey(m), ROTS.length);
    ROTS.push(m);
  }
}

export const rotIndexOf = (m: Mat): number => {
  const i = ROT_BY_KEY.get(rotKey(m));
  if (i === undefined) throw new Error('not one of the 24 lattice rotations');
  return i;
};

export const rotIndexFor = (dir: V3, up: V3): number => rotIndexOf(frame(dir, up));

/** compose[a][b] = index of ROTS[a] . ROTS[b] */
export const COMPOSE: number[][] = ROTS.map((a) => ROTS.map((b) => rotIndexOf(mulM(a, b))));
export const INVERSE: number[] = ROTS.map((a) => rotIndexOf(transM(a)));

// ---- cell keys -------------------------------------------------------------
// Cells are packed into a single integer so occupancy lives in a plain Set.
const OFF = 256;
const SPAN = 512;
export const cellKey = (c: V3): number =>
  (c[0] + OFF) + (c[1] + OFF) * SPAN + (c[2] + OFF) * SPAN * SPAN;
export const inRange = (c: V3): boolean =>
  Math.abs(c[0]) < OFF && Math.abs(c[1]) < OFF && Math.abs(c[2]) < OFF;
