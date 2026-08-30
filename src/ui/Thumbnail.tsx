import { useMemo } from 'react';
import { railPath, type Step } from '../core/track';

/** Tiny isometric line drawing of a loop, for the library cards. */
export function Thumbnail({ steps, size = 132 }: { steps: Step[]; size?: number }) {
  const d = useMemo(() => {
    const pts = railPath(steps, 8);
    if (!pts.length) return '';
    // isometric: x right-down, y left-down, z up
    const proj = pts.map(({ p }) => ({
      x: (p[0] - p[1]) * 0.866,
      y: (p[0] + p[1]) * 0.5 - p[2],
    }));
    const xs = proj.map((p) => p.x);
    const ys = proj.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const w = Math.max(1e-6, maxX - minX);
    const h = Math.max(1e-6, maxY - minY);
    const k = Math.min((size - 16) / w, (size - 16) / h);
    const ox = (size - w * k) / 2 - minX * k;
    const oy = (size - h * k) / 2 - minY * k;
    return (
      proj.map((p, i) => `${i ? 'L' : 'M'}${(p.x * k + ox).toFixed(1)},${(p.y * k + oy).toFixed(1)}`).join('') + 'Z'
    );
  }, [steps, size]);

  return (
    <svg className="thumb" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
      <path d={d} fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
