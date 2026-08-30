import * as THREE from 'three';

/**
 * The train: a parametric loft, roughly one cube long, sitting on the rail.
 *
 * The body is one surface P(u, t) - u runs tail (0) to nose (1), t goes around
 * the cross-section - and the livery (windscreen, side windows, red and blue
 * flank stripes) is painted into that surface with per-face colours rather than
 * floated on top as separate meshes. Offset decals fight with the bodywork and
 * disappear wherever the surface normal misbehaves; painting the same grid the
 * body is built from cannot, and every boundary lands exactly on a grid line,
 * so the edges come out clean.
 *
 * Local frame: +X is the direction of travel, +Z is up, and the underside sits
 * at z = 0 so the train can be dropped straight onto a rail point.
 */

const LENGTH = 0.98;
const HALF_WIDTH = 0.30;
/** height of the roof above the underside */
const BODY_TOP = 0.62;
const GROUND = 0.04;
/** cross-section roundness: 2 is an ellipse, higher is more of a rounded box */
const ROUNDNESS = 2.6;
/** the nose starts drawing in here; the tail is square right to the end */
const NOSE_FROM = 0.52;
const TAIL_TO = 0.035;

const U_SEGMENTS = 96;
const T_SEGMENTS = 128;

const WHITE = new THREE.Color(0xf3f5f8);
const GLASS = new THREE.Color(0x171c24);
const RED = new THREE.Color(0x9d2b26);
const BLUE = new THREE.Color(0x2f57bd);

const superellipse = (a: number) => Math.sign(a) * Math.pow(Math.abs(a), 2 / ROUNDNESS);

/** blunt, rounded taper - a superellipse rather than a circle keeps the ends full */
const taper = (x: number, p: number) => {
  const c = Math.min(1, Math.max(0, x));
  return Math.pow(Math.max(0, 1 - Math.pow(c, p)), 1 / p);
};

/**
 * The cross-section at station u: half-width, centre height and half-height.
 *
 * The body is one constant section that shrinks to a point at each end -
 * towards a nose point set below mid height, so the front droops the way the
 * real cab does. Shaping roof and underside independently looks tempting but
 * makes the surface fold back on itself around the nose.
 */
function sectionAt(u: number) {
  const cz0 = GROUND + BODY_TOP / 2;
  const nose = u > NOSE_FROM ? taper((u - NOSE_FROM) / (1 - NOSE_FROM), 2.4) : 1;
  const tail = u < TAIL_TO ? taper((TAIL_TO - u) / TAIL_TO, 6) : 1;
  const k = nose * tail;
  return {
    hw: HALF_WIDTH * k,
    hh: (BODY_TOP / 2) * k,
    cz: cz0 + (GROUND + BODY_TOP * 0.36 - cz0) * (1 - nose),
  };
}

function bodyPoint(u: number, t: number, out = new THREE.Vector3()): THREE.Vector3 {
  const { hw, cz, hh } = sectionAt(u);
  return out.set(
    -LENGTH / 2 + u * LENGTH,
    hw * superellipse(Math.cos(t)),
    cz + hh * superellipse(Math.sin(t)),
  );
}

function normalAt(u: number, t: number): THREE.Vector3 {
  const e = 1e-3;
  const p = bodyPoint(u, t);
  const du = bodyPoint(Math.min(1, u + e), t).sub(p);
  const dt = bodyPoint(u, t + e).sub(p);
  const n = dt.cross(du);
  if (n.lengthSq() < 1e-12) return new THREE.Vector3(0, 0, 1);
  n.normalize();
  // The superellipse's sign() flips the tangent below the waistline, and with it
  // the cross product. Point the normal away from the section's own axis instead
  // of trusting that sign.
  const { cz } = sectionAt(u);
  if (n.y * p.y + n.z * (p.z - cz) < 0) n.negate();
  return n;
}

/**
 * Angle above the flank's waistline: +pi/2 is the roof, -pi/2 the underside, and
 * 0 the widest point of either side. Collapsing left and right onto one number
 * lets the livery be described once and come out symmetrical.
 */
function elevation(t: number): number {
  const a = Math.atan2(Math.sin(t), Math.cos(t)); // wrap to [-pi, pi]
  if (a > Math.PI / 2) return Math.PI - a;
  if (a < -Math.PI / 2) return -Math.PI - a;
  return a;
}

const SIDE_WINDOWS: [number, number][] = [[0.30, 0.40], [0.425, 0.525], [0.55, 0.65]];

function colorAt(u: number, t: number): THREE.Color {
  const a = elevation(t);

  // wraparound windscreen over the nose
  if (u > 0.68 && u < 0.965 && a > 0.5) return GLASS;

  // three side windows per flank, under the roof shoulder
  if (a > 0.46 && a < Math.PI / 2 - 0.42) {
    for (const [from, to] of SIDE_WINDOWS) if (u > from && u < to) return GLASS;
  }

  // red over blue, running the flanks and sweeping down round the nose.
  // t is not linear in height on a superellipse - the section barely drops near
  // the waistline - so the lower band needs a wider span to look the same width.
  if (u > 0.03 && u < 0.9) {
    if (a < -0.02 && a > -0.28) return RED;
    if (a < -0.32 && a > -0.66) return BLUE;
  }

  return WHITE;
}

/** The body, as unindexed triangles so each face can carry its own flat colour. */
function bodyGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];

  const P: THREE.Vector3[][] = [];
  const N: THREE.Vector3[][] = [];
  for (let i = 0; i <= U_SEGMENTS; i++) {
    const u = i / U_SEGMENTS;
    P[i] = [];
    N[i] = [];
    for (let j = 0; j <= T_SEGMENTS; j++) {
      const t = (j / T_SEGMENTS) * Math.PI * 2;
      P[i][j] = bodyPoint(u, t);
      N[i][j] = normalAt(u, t);
    }
  }

  const push = (p: THREE.Vector3, n: THREE.Vector3, c: THREE.Color) => {
    positions.push(p.x, p.y, p.z);
    normals.push(n.x, n.y, n.z);
    colors.push(c.r, c.g, c.b);
  };

  for (let i = 0; i < U_SEGMENTS; i++) {
    for (let j = 0; j < T_SEGMENTS; j++) {
      const c = colorAt((i + 0.5) / U_SEGMENTS, ((j + 0.5) / T_SEGMENTS) * Math.PI * 2);
      push(P[i][j], N[i][j], c);
      push(P[i][j + 1], N[i][j + 1], c);
      push(P[i + 1][j + 1], N[i + 1][j + 1], c);
      push(P[i][j], N[i][j], c);
      push(P[i + 1][j + 1], N[i + 1][j + 1], c);
      push(P[i + 1][j], N[i + 1][j], c);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return g;
}

export function buildTrain(): THREE.Group {
  const train = new THREE.Group();

  train.add(
    new THREE.Mesh(
      bodyGeometry(),
      new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 60, side: THREE.DoubleSide }),
    ),
  );

  // skirt under the nose, where the toy has its coupling
  const skirt = new THREE.Mesh(
    new THREE.BoxGeometry(0.3, 0.17, 0.06),
    new THREE.MeshPhongMaterial({ color: 0x9aa3ad, shininess: 30 }),
  );
  skirt.position.set(0.2, 0, GROUND + 0.01);
  train.add(skirt);

  return train;
}
