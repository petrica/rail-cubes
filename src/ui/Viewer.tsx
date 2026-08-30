import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { PIECES } from '../core/pieces';
import { bbox, expand, railPath, type Step } from '../core/track';
import { ROTS, type V3 } from '../core/math';
import { pieceGeometries } from './pieceGeometry';
import { buildTrain } from './trainGeometry';

/**
 * Our world is Z-up; three.js is Y-up. (x,y,z) -> (x, z, -y) is a proper
 * rotation, so the model is re-oriented without being mirrored - which matters,
 * because a mirrored render would turn every left curve into a right one.
 */
const toThree = (v: V3) => new THREE.Vector3(v[0], v[2], -v[1]);

/** Height of the centre of the train's body above the rail surface. */
const RIDE_HEIGHT = 0.35;

/** The same map as a matrix, for transforming whole meshes. */
const AXIS = new THREE.Matrix4().set(
  1, 0, 0, 0,
  0, 0, 1, 0,
  0, -1, 0, 0,
  0, 0, 0, 1,
);

/** Where a placed piece sits: its lattice rotation and origin, then the axis map. */
function stepMatrix(step: Step): THREE.Matrix4 {
  const m = ROTS[step.rot];
  const local = new THREE.Matrix4().set(
    m[0][0], m[1][0], m[2][0], step.origin[0],
    m[0][1], m[1][1], m[2][1], step.origin[1],
    m[0][2], m[1][2], m[2][2], step.origin[2],
    0, 0, 0, 1,
  );
  return new THREE.Matrix4().multiplyMatrices(AXIS, local);
}

interface Props {
  steps: Step[];
  showSweep: boolean;
  showPlastic: boolean;
  running: boolean;
  speed: number;
}

export function Viewer({ steps, showSweep, showPlastic, running, speed }: Props) {
  const host = useRef<HTMLDivElement>(null);
  /** set by the scene effect so the on-screen buttons can drive the camera */
  const zoomBy = useRef<(factor: number) => void>(() => {});
  const fit = useRef<() => void>(() => {});
  const state = useRef({ running, speed, showSweep, showPlastic });
  state.current = { running, speed, showSweep, showPlastic };

  useEffect(() => {
    const el = host.current;
    if (!el) return;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 500);

    scene.add(new THREE.AmbientLight(0xffffff, 0.62));
    const key = new THREE.DirectionalLight(0xffffff, 1.15);
    key.position.set(6, 12, 8);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0x99bbff, 0.45);
    fill.position.set(-8, 4, -6);
    scene.add(fill);

    const root = new THREE.Group();
    scene.add(root);

    // ---- geometry ----------------------------------------------------------
    const { plastic, sweep } = expand(steps);
    const box = bbox(plastic.length ? plastic.map((p) => p.cell) : [[0, 0, 0] as V3]);
    const centre = toThree([
      (box.lo[0] + box.hi[0]) / 2,
      (box.lo[1] + box.hi[1]) / 2,
      (box.lo[2] + box.hi[2]) / 2,
    ]);
    root.position.sub(centre);

    // one instanced mesh per piece type, using the real swept shapes
    const plasticGroup = new THREE.Group();
    const geoms = pieceGeometries();
    const byPiece = new Map<string, Step[]>();
    for (const step of steps) {
      if (step.reuse) continue; // a crossing's second pass is the same cube
      const list = byPiece.get(step.piece);
      if (list) list.push(step);
      else byPiece.set(step.piece, [step]);
    }
    for (const [id, list] of byPiece) {
      const def = PIECES[id as keyof typeof PIECES];
      const mat = new THREE.MeshLambertMaterial({
        color: new THREE.Color(def.color),
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.InstancedMesh(geoms[def.id], mat, list.length);
      list.forEach((step, i) => mesh.setMatrixAt(i, stepMatrix(step)));
      mesh.instanceMatrix.needsUpdate = true;
      plasticGroup.add(mesh);
    }
    root.add(plasticGroup);

    const sweepGroup = new THREE.Group();
    if (sweep.length) {
      const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(0.98, 0.98, 0.98));
      const mat = new THREE.LineBasicMaterial({ color: 0x6f8fb5, transparent: true, opacity: 0.45 });
      for (const cell of sweep) {
        const line = new THREE.LineSegments(edges, mat);
        line.position.copy(toThree(cell));
        sweepGroup.add(line);
      }
    }
    root.add(sweepGroup);

    // rail centreline
    const path = railPath(steps, 14);
    const points = path.map((s) => toThree(s.p).addScaledVector(toThree(s.up), -0.05));

    // Arc-length table for the train's motion.
    //
    // Two separate corrections live here. First, every piece is sampled the same
    // number of times but they are NOT the same length - a big curve is 2.36
    // cubes against a straight's 1.0 - so stepping sample-by-sample makes the
    // train sprint through curves.
    //
    // Second, the distances are measured along the path the train's BODY
    // travels, not the rail. On a pitch curve the body is offset from the rail
    // along the rotation axis' perpendicular, so it sweeps a different radius:
    // on an E drop it rides the outside and covers 1.35x the rail's arc, on a C
    // climb it rides the inside and covers 0.65x. Pacing off the rail leaves the
    // train visibly quick through drops and sluggish through climbs. (Yaw curves
    // are unaffected - their axis is vertical, so the body stays at the rail's
    // own radius.)
    const ride = path.map((s) => {
      const p = toThree(s.p);
      const up = toThree(s.up).normalize();
      return { p, up, body: p.clone().addScaledVector(up, RIDE_HEIGHT) };
    });
    const cumulative: number[] = [0];
    for (let i = 1; i <= ride.length; i++) {
      cumulative[i] = cumulative[i - 1] + ride[i - 1].body.distanceTo(ride[i % ride.length].body);
    }
    const loopLength = cumulative[ride.length] || 1;
    let curve: THREE.CatmullRomCurve3 | null = null;
    if (points.length > 3) {
      curve = new THREE.CatmullRomCurve3(points, true, 'catmullrom', 0.02);
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, points.length * 2, 0.075, 10, true),
        new THREE.MeshBasicMaterial({ color: 0xf4f7fb }),
      );
      root.add(tube);
    }

    const train = buildTrain();
    train.matrixAutoUpdate = false;
    root.add(train);

    // ground grid, just under the lowest cube
    const span = Math.max(box.size[0], box.size[1]) + 6;
    const grid = new THREE.GridHelper(span, span, 0x334155, 0x1e293b);
    grid.position.copy(toThree([(box.lo[0] + box.hi[0]) / 2, (box.lo[1] + box.hi[1]) / 2, box.lo[2] - 0.5]));
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.5;
    root.add(grid);

    // ---- camera: orbit by drag, zoom by wheel or buttons -------------------
    const fitRadius = Math.max(6, Math.hypot(box.size[0], box.size[1], box.size[2]) * 1.9);
    const minRadius = 2;
    const maxRadius = fitRadius * 3;
    let radius = fitRadius;
    let yaw = 0.85;
    let pitch = 0.62;
    const place = () => {
      camera.position.set(
        radius * Math.cos(pitch) * Math.sin(yaw),
        radius * Math.sin(pitch),
        radius * Math.cos(pitch) * Math.cos(yaw),
      );
      camera.lookAt(0, 0, 0);
    };
    place();

    const setRadius = (r: number) => {
      radius = Math.min(maxRadius, Math.max(minRadius, r));
      place();
    };
    zoomBy.current = (factor) => setRadius(radius * factor);
    fit.current = () => setRadius(fitRadius);

    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      // exponential so each notch is the same proportional step, and trackpad
      // pinch (which arrives as a ctrl-wheel) gets a gentler multiplier
      setRadius(radius * Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)));
    };
    renderer.domElement.addEventListener('wheel', wheel, { passive: false });

    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    const down = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      renderer.domElement.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (!dragging) return;
      yaw -= (e.clientX - lastX) * 0.008;
      pitch = Math.max(-1.45, Math.min(1.45, pitch + (e.clientY - lastY) * 0.008));
      lastX = e.clientX;
      lastY = e.clientY;
      place();
    };
    const up = (e: PointerEvent) => {
      dragging = false;
      try { renderer.domElement.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    };
    renderer.domElement.addEventListener('pointerdown', down);
    renderer.domElement.addEventListener('pointermove', move);
    renderer.domElement.addEventListener('pointerup', up);
    renderer.domElement.addEventListener('pointercancel', up);

    const resize = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    // ---- loop --------------------------------------------------------------
    /** cubes per second at speed 1 */
    const CRUISE = 2.2;
    let travelled = 0;
    let raf = 0;
    let prev = performance.now();
    // scratch vectors, reused every frame
    const spot = new THREE.Vector3();
    const railUp = new THREE.Vector3();
    const nose = new THREE.Vector3();
    const side = new THREE.Vector3();

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - prev) / 1000);
      prev = now;
      const s = state.current;
      if (s.running && ride.length) {
        travelled = (travelled + dt * s.speed * CRUISE) % loopLength;
      }
      if (ride.length > 1) {
        // find the segment holding this distance, then interpolate within it
        let lo = 0;
        let hi = ride.length;
        while (lo + 1 < hi) {
          const mid = (lo + hi) >> 1;
          if (cumulative[mid] <= travelled) lo = mid;
          else hi = mid;
        }
        const a = ride[lo];
        const b = ride[(lo + 1) % ride.length];
        const span = cumulative[lo + 1] - cumulative[lo];
        const f = span > 1e-9 ? (travelled - cumulative[lo]) / span : 0;

        spot.lerpVectors(a.p, b.p, f);
        railUp.lerpVectors(a.up, b.up, f).normalize();
        nose.subVectors(b.p, a.p);
        if (nose.lengthSq() > 1e-9) {
          // square the heading against the rail normal, then build the basis:
          // local +X is the nose, +Y is the train's left, +Z is up
          nose.addScaledVector(railUp, -nose.dot(railUp)).normalize();
          side.crossVectors(railUp, nose).normalize();
          train.matrix.makeBasis(nose, side, railUp).setPosition(spot);
        }
      }
      plasticGroup.visible = s.showPlastic;
      sweepGroup.visible = s.showSweep;
      renderer.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', down);
      renderer.domElement.removeEventListener('pointermove', move);
      renderer.domElement.removeEventListener('pointerup', up);
      renderer.domElement.removeEventListener('pointercancel', up);
      renderer.domElement.removeEventListener('wheel', wheel);
      renderer.dispose();
      el.removeChild(renderer.domElement);
      scene.traverse((o) => {
        const any = o as THREE.Mesh;
        if (any.geometry) any.geometry.dispose();
        const m = any.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else m?.dispose();
      });
    };
  }, [steps]);

  return (
    <div className="viewer">
      <div className="canvas-host" ref={host} />
      <div className="zoom-controls">
        <button onClick={() => zoomBy.current(1 / 1.3)} title="Zoom in" aria-label="Zoom in">+</button>
        <button onClick={() => zoomBy.current(1.3)} title="Zoom out" aria-label="Zoom out">−</button>
        <button onClick={() => fit.current()} title="Fit to track" aria-label="Fit to track">⤢</button>
      </div>
    </div>
  );
}
