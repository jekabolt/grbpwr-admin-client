import type { PtMm } from '../../types';
import { fitLine, samples } from '../guard/geometry';
import { cross, dist, dot, sub } from '../grade/vec';

const angle = (a: PtMm, b: PtMm) => Math.atan2(b.y - a.y, b.x - a.x);
const turn = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
const atRing = (r: PtMm[]) => (i: number) => r[((i % r.length) + r.length) % r.length];

function fitted(points: PtMm[]) {
  const { o, d } = fitLine(points);
  return { o, d, residual: Math.max(...points.map((p) => Math.abs(cross(d, sub(p, o))))) };
}

/** Fit the lateral coordinate along the local tangent using quadratic least squares. */
function smooth(ring: PtMm[]) {
  const points = samples(ring, 0.5, true),
    at = atRing(points);
  return points.map((p, i) => {
    const window = Array.from({ length: 25 }, (_, j) => at(i + j - 12));
    if (turn(angle(window[0], window[4]), angle(window[20], window[24])) > (25 * Math.PI) / 180)
      return p;
    const { o, d, residual } = fitted(window);
    if (residual > 1.2) return p;
    const moments = [0, 0, 0, 0, 0],
      rhs = [0, 0, 0];
    for (const q of window) {
      const offset = sub(q, o),
        u = dot(offset, d),
        v = cross(d, offset);
      let power = 1;
      for (let j = 0; j < 5; j++) {
        moments[j] += power;
        if (j < 3) rhs[j] += power * v;
        power *= u;
      }
    }
    const matrix = rhs.map((b, j) => [...moments.slice(j, j + 3), b]);
    for (let j = 0; j < 3; j++) {
      let pivot = j;
      for (let k = j + 1; k < 3; k++)
        if (Math.abs(matrix[k][j]) > Math.abs(matrix[pivot][j])) pivot = k;
      [matrix[j], matrix[pivot]] = [matrix[pivot], matrix[j]];
      if (Math.abs(matrix[j][j]) < 1e-12) return p;
      for (let k = 0; k < 3; k++)
        if (k !== j) {
          const f = matrix[k][j] / matrix[j][j];
          for (let l = 0; l < 4; l++) matrix[k][l] -= f * matrix[j][l];
        }
    }
    const u = dot(sub(p, o), d);
    const v = matrix.reduce((sum, row, k) => sum + (row[3] / row[k]) * u ** k, 0);
    return Math.abs(v - cross(d, sub(p, o))) < 0.35
      ? { x: o.x + u * d.x - v * d.y, y: o.y + u * d.y + v * d.x }
      : p;
  });
}

/** Replace a short, sharp turn by the intersection of its two straight sides. */
export function finishRing(raw: PtMm[]) {
  const ring = smooth(raw),
    points = samples(ring, 0.5, true),
    at = atRing(points),
    n = points.length;
  const heading = (i: number, j: number) => angle(at(i), at(j));
  const hot = points.map(
    (_, i) => turn(heading(i - 4, i), heading(i, i + 4)) > (15 * Math.PI) / 180,
  );
  const start = hot.findIndex((v, i) => !v && hot[(i + 1) % n]);
  if (start < 0) return ring;
  const runs: { a: number; b: number }[] = [];
  for (let k = 1; k <= n; ) {
    if (!hot[(start + k) % n]) {
      k++;
      continue;
    }
    const a = k;
    while (k <= n && hot[(start + k) % n]) k++;
    const prev = runs.at(-1);
    if (prev && a - prev.b < 6) prev.b = k - 1;
    else runs.push({ a, b: k - 1 });
  }
  const edits: { from: number; to: number; vertex: PtMm }[] = [];
  for (const { a, b } of runs) {
    if (
      b - a > 12 ||
      turn(heading(start + a - 10, start + a - 4), heading(start + b + 4, start + b + 10)) <
        Math.PI / 6
    )
      continue;
    for (const span of [12, 20, 28]) {
      const left = fitted(Array.from({ length: span }, (_, j) => at(start + a - 4 - j)));
      const right = fitted(Array.from({ length: span }, (_, j) => at(start + b + 4 + j)));
      const residual = Math.max(left.residual, right.residual);
      if (residual >= 0.2 && span < 28) continue;
      const den = cross(left.d, right.d);
      if (Math.abs(den) >= 0.3 && residual <= 0.25) {
        const u = cross(sub(right.o, left.o), right.d) / den;
        const vertex = { x: left.o.x + u * left.d.x, y: left.o.y + u * left.d.y };
        if (
          Array.from({ length: b - a + 9 }, (_, j) => at(start + a - 4 + j)).some(
            (p) => dist(p, vertex) <= 8,
          )
        )
          edits.push({ from: a - 4, to: b + 4, vertex });
      }
      break;
    }
  }
  if (!edits.length) return ring;
  const out: PtMm[] = [];
  let e = 0;
  for (let k = 1; k <= n; ) {
    const edit = edits[e];
    if (edit && k >= edit.from) {
      out.push(edit.vertex);
      k = edit.to + 1;
      e++;
    } else {
      out.push(at(start + k));
      k++;
    }
  }
  return out;
}
