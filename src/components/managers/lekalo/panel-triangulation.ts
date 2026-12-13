import cdt2d, { type Cdt2dEdge, type Cdt2dPoint, type Cdt2dTriangle } from 'cdt2d';
import makeIndex from 'cdt2d/lib/triangulation.js';
import interior from 'cdt2d/lib/filter.js';
import inSphere from 'robust-in-sphere';

const originalCdt = new URLSearchParams(globalThis.location?.search).get('cdt') === 'exact';

// cdt2d cares about the sign only. Use its exact expansion for near ties,
// especially the many cocircular points on a subdivided straight fold.
export function shouldFlip(a: Cdt2dPoint, b: Cdt2dPoint, c: Cdt2dPoint, d: Cdt2dPoint) {
  const ax = a[0] - d[0],
    ay = a[1] - d[1];
  const bx = b[0] - d[0],
    by = b[1] - d[1];
  const cx = c[0] - d[0],
    cy = c[1] - d[1];
  const m = Math.max(
    Math.abs(ax),
    Math.abs(ay),
    Math.abs(bx),
    Math.abs(by),
    Math.abs(cx),
    Math.abs(cy),
  );
  if (m >= 1e-40 && m <= 1e40) {
    const det =
      (ax * ax + ay * ay) * (bx * cy - cx * by) +
      (bx * bx + by * by) * (cx * ay - ax * cy) +
      (cx * cx + cy * cy) * (ax * by - bx * ay);
    // Each of the 12 monomials has magnitude at most m^4. Allow for
    // rounding of the differences, products and sums before testing its sign.
    const m2 = m * m;
    if (Math.abs(det) > 256 * Number.EPSILON * m2 * m2) return det < 0;
  }
  return inSphere[4](a, b, c, d) < 0;
}

/*
 * Edge traversal adapted from cdt2d/lib/delaunay.js.
 * The MIT License (MIT)
 *
 * Copyright (c) 2015 Mikola Lysenko
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 */

/** Same constraints, parity rules, flip order and triangle numbering as cdt2d.
 * Use its monotone mesh, adjacency index and face filter. Only the in-circle
 * test on an unambiguous edge takes a faster path. */
export function triangulatePanel(
  points: Cdt2dPoint[],
  edges: Cdt2dEdge[],
  options: { exterior: boolean },
): Cdt2dTriangle[] {
  if (originalCdt) return cdt2d(points, edges, { delaunay: true, interior: true, ...options });
  if (!points.length) return [];
  const cells = cdt2d(points, edges, { delaunay: false });
  const constraints = edges
    .map(([a, b]): Cdt2dEdge => (a < b ? [a, b] : [b, a]))
    .sort(([a, b], [c, d]) => a - c || b - d);
  const index = makeIndex(points.length, constraints);
  for (const [a, b, c] of cells) index.addTriangle(a, b, c);

  const stack: number[] = [];
  const flipNeeded = (a: number, b: number, x: number, y: number) =>
    shouldFlip(points[a]!, points[b]!, points[x]!, points[y]!);
  const consider = (a: number, b: number, x: number) => {
    const y = index.opposite(a, b);
    if (y < 0 || index.isConstraint(a, b)) return;
    if (a < b) {
      if (flipNeeded(a, b, x, y)) stack.push(a, b);
    } else if (flipNeeded(b, a, y, x)) stack.push(b, a);
  };
  for (let a = 0; a < points.length; a++) {
    const star = index.stars[a]!;
    for (let j = 1; j < star.length; j += 2) {
      const b = star[j]!;
      if (b >= a) consider(a, b, star[j - 1]!);
    }
  }
  while (stack.length) {
    const b = stack.pop()!,
      a = stack.pop()!;
    const x = index.opposite(b, a),
      y = index.opposite(a, b);
    if (x < 0 || y < 0 || !flipNeeded(a, b, x, y)) continue;
    index.flip(a, b);
    consider(x, a, y);
    consider(a, y, x);
    consider(y, b, x);
    consider(b, x, y);
  }
  return options.exterior ? index.cells() : interior(index, -1);
}
