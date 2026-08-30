import * as THREE from 'three';
import { PIECES, type PieceId } from '../core/pieces';
import type { V3 } from '../core/math';

/**
 * Real piece shapes, built by sweeping a cross-section along each piece's rail.
 *
 * The shapes all follow one rule: the plastic is a 1x1 cross-section hanging one
 * cube BELOW the rail surface, i.e. on the opposite side from the train. Sweep
 * that along the rail centreline and every piece falls out correctly:
 *
 *   D      straight sweep            -> a cube with a groove
 *   A / B  rail radius 1.5, flat     -> a crescent spanning radius 1.0 to 2.0,
 *                                       whose ends land exactly on the midpoints
 *                                       of its 2x2 box's edges
 *   C      rail radius 1, up inward  -> plastic outward, radius 1 to 2: the wedge
 *   E      rail radius 1, up outward -> plastic inward, radius 0 to 1: the
 *                                       quarter-round
 *
 * Everything is built in the piece's own local frame (first plastic cube at the
 * origin, entering +X with up +Z) using OUR axes, Z up. The viewer applies the
 * placement rotation and the axis swap to three.js space.
 */

/**
 * How far the plastic extends from the rail surface, per piece, in cubes.
 *
 * For the straights this is the cube's height; for the curves it is the RADIAL
 * thickness of the arc. Everything is 1 because that makes each piece exactly
 * fill its cube footprint - notably it puts A and B's ends precisely on the
 * midpoints of their 2x2 box edges, which is where the measured ports are. If a
 * real part turns out slimmer than that, change its number here and nothing else.
 */
export const THICKNESS: Record<PieceId, number> = { A: 1, B: 1, C: 1, D: 1, E: 1, F: 1 };

const GROOVE_HALF_WIDTH = 0.17;
const GROOVE_DEPTH = 0.14;

/**
 * Cross-section in (lateral, up), traced anticlockwise. The top edge sits on the
 * rail surface at up = 0 and carries the groove; the body hangs below it.
 */
const profile = (thickness: number): [number, number][] => [
  [-0.5, 0],
  [-GROOVE_HALF_WIDTH, 0],
  [-GROOVE_HALF_WIDTH, -GROOVE_DEPTH],
  [GROOVE_HALF_WIDTH, -GROOVE_DEPTH],
  [GROOVE_HALF_WIDTH, 0],
  [0.5, 0],
  [0.5, -thickness],
  [-0.5, -thickness],
];

const v = (a: V3) => new THREE.Vector3(a[0], a[1], a[2]);

/** Sweep the cross-section along a piece's rail centreline. */
function sweptGeometry(id: PieceId, segments: number): THREE.BufferGeometry {
  const lane = PIECES[id].lanes[0];
  const shape = profile(THICKNESS[id]);
  const n = shape.length;

  const positions: number[] = [];
  const indices: number[] = [];
  const rings: THREE.Vector3[][] = [];

  const eps = 1e-3;
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const p = v(lane.rail(t));
    const up = v(lane.railUp(t)).normalize();
    // tangent by central difference, clamped at the ends
    const a = v(lane.rail(Math.max(0, t - eps)));
    const b = v(lane.rail(Math.min(1, t + eps)));
    const tangent = b.clone().sub(a).normalize();
    const lateral = up.clone().cross(tangent).normalize();

    rings.push(
      shape.map(([s, h]) =>
        p.clone().addScaledVector(lateral, s).addScaledVector(up, h),
      ),
    );
  }

  for (const ring of rings) for (const q of ring) positions.push(q.x, q.y, q.z);

  // side walls
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < n; j++) {
      const j2 = (j + 1) % n;
      const a = i * n + j;
      const b = i * n + j2;
      const c = (i + 1) * n + j2;
      const d = (i + 1) * n + j;
      indices.push(a, b, c, a, c, d);
    }
  }

  // end caps
  const contour = shape.map(([s, h]) => new THREE.Vector2(s, h));
  const faces = THREE.ShapeUtils.triangulateShape(contour, []);
  const last = segments * n;
  for (const [x, y, z] of faces) {
    indices.push(x, z, y); // start cap, wound outward
    indices.push(last + x, last + y, last + z);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/** The crossing is a plain cube - both of its rails are on the top face. */
function crossingGeometry(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 1, 1);
  g.translate(0, 0, 0);
  return g;
}

let cache: Record<PieceId, THREE.BufferGeometry> | null = null;

export function pieceGeometries(): Record<PieceId, THREE.BufferGeometry> {
  if (cache) return cache;
  cache = {
    D: sweptGeometry('D', 1),
    A: sweptGeometry('A', 20),
    B: sweptGeometry('B', 20),
    C: sweptGeometry('C', 16),
    E: sweptGeometry('E', 16),
    F: crossingGeometry(),
  };
  return cache;
}
