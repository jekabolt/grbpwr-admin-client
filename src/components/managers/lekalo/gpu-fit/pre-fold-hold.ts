import { Box3, Vector3, Triangle } from 'three';
import { turnPoint } from './pre-fold-start';
import { panelBands, type Band } from './stack-bands';
import type { SceneFoldLine } from './fold-terms';
import { foldPathForPanel, sideDistance } from './fold-terms';
import { withLayerPairs } from './vendor/cloth-gpu/src/package.js';

type Panel = { id: string; vertexStart: number; vertexCount: number };
type Mesh = { positions: Float32Array; indices: Uint32Array | number[]; uv: Float32Array };
type Grip = {
  outerVertex: number;
  lowerTriangle: [number, number, number];
  height: number;
  anchor?: Vector3;
};

// Only interiors of edges across a laid fold need a separate contact.
// A closest point at either end belongs to the vertex-face search.
export function returnSpans(
  mesh: Mesh,
  panels: readonly Panel[],
  lines: readonly SceneFoldLine[],
  pitch: number,
) {
  type Edge = { i: number; j: number; side: number; p: Vector3; d: Vector3; box: Box3 };
  const pairs = new Map<string, [number, number, number, number]>();
  const { indices, uv } = mesh;
  for (const line of lines) {
    if (!line.preFold || line.panels.length !== 1 || line.angle !== 180) continue;
    const panel = panels.find((p) => p.id === line.panels[0]);
    if (!panel) throw Error('missing fold layer');
    const start = panel.vertexStart,
      end = start + panel.vertexCount;
    const half = (Math.PI * pitch) / 4;
    const side = new Int8Array(panel.vertexCount);
    const points: Vector3[] = [];
    const bounds = new Box3(),
      roundoff = new Vector3();
    for (let i = start; i < end; i++) {
      const d = sideDistance([uv[2 * i]!, uv[2 * i + 1]!], line.path, line.side);
      side[i - start] = Math.abs(d) > half ? Math.sign(d) : 0;
      const p = new Vector3().fromArray(mesh.positions, 4 * i);
      bounds.expandByPoint(p);
      roundoff.max(p).max(p.clone().negate());
      points.push(p);
    }
    const reach = pitch + roundoff.length() * 2 ** -23;
    const edges = new Map<string, Edge>();
    for (let k = 0; k < indices.length; k += 3) {
      if (indices[k]! < start || indices[k]! >= end) continue;
      for (let l = 0; l < 3; l++) {
        const a = indices[k + l]!,
          b = indices[k + ((l + 1) % 3)]!;
        const i = Math.min(a, b),
          j = Math.max(a, b),
          key = i + '/' + j;
        const sign = side[i - start];
        if (!sign || sign !== side[j - start] || edges.has(key)) continue;
        const p = points[i - start]!,
          q = points[j - start]!;
        const box = new Box3().expandByPoint(p).expandByPoint(q);
        edges.set(key, { i, j, side: sign, p, d: q.clone().sub(p), box });
      }
    }
    const size = bounds.getSize(new Vector3()).toArray();
    const axis = size.indexOf(Math.max(...size));
    const at = (e: Edge) => e.box.min.getComponent(axis);
    const list = [...edges.values()].sort((a, b) => at(a) - at(b));
    const axisNormal = new Vector3(),
      offset = new Vector3(),
      cross = new Vector3();
    const near = new Box3();
    for (const [k, a] of list.entries()) {
      near.copy(a.box).expandByScalar(reach);
      for (let l = k + 1; l < list.length; l++) {
        const b = list[l]!;
        if (at(b) > near.max.getComponent(axis)) break;
        if (a.side === b.side || !near.intersectsBox(b.box)) continue;
        axisNormal.crossVectors(a.d, b.d);
        const den = axisNormal.lengthSq();
        if (!den) continue;
        offset.subVectors(b.p, a.p);
        const x = axisNormal.dot(cross.crossVectors(offset, b.d)) / den;
        const y = axisNormal.dot(cross.crossVectors(offset, a.d)) / den;
        if (x <= 0 || x >= 1 || y <= 0 || y >= 1) continue;
        if (Math.abs(offset.dot(axisNormal)) > reach * Math.sqrt(den)) continue;
        const ids: [number, number, number, number] =
          a.i < b.i ? [a.i, a.j, b.i, b.j] : [b.i, b.j, a.i, a.j];
        pairs.set(ids.join('/'), ids);
      }
    }
  }
  return [...pairs.values()];
}

// During sewing the free wing can pass through its support before self contact
// starts. Limit opening across each crease until contact takes over.
export function preFoldGrips(
  mesh: Mesh,
  panels: readonly Panel[],
  lines: readonly SceneFoldLine[],
  pitch: number,
  bounded = false,
) {
  const grips: Grip[] = [];
  const { uv, indices } = mesh;
  const placed = (i: number) => new Vector3().fromArray(mesh.positions, 4 * i);
  const charts = new Map<string, Vector3[]>();
  const supported = new Set<string>();
  const bands = new Map<SceneFoldLine, Band>();
  for (const line of lines) {
    if (!line.preFold || line.angle !== 180) continue;
    for (const id of line.panels) {
      const panel = panels.find((p) => p.id === id);
      if (!panel) throw Error('missing fold layer');
      const path = foldPathForPanel(line, panel, panels, uv);
      const start = panel.vertexStart,
        end = start + panel.vertexCount;
      const distance = (i: number) => sideDistance([uv[2 * i]!, uv[2 * i + 1]!], path, line.side);
      const half = (Math.PI * line.panels.length * pitch) / 4;
      // Measure a return's overlap on the laid pattern before carrying it
      // onto the curved arrangement. A curved support's chord can sit
      // farther than the nominal layer pitch even for two touching sheets.
      const turns = lines.filter(
        (l) => l.preFold && l.panels.length === 1 && l.panels[0] === id && l.angle === 180,
      );
      const pair = turns.length === 2 && turns[0]!.toward !== turns[1]!.toward;
      if ((pair || turns.length >= 3) && !charts.has(id)) {
        const profile = turns.map((t) => ({ ...t, widthM: (Math.PI * pitch) / 2 }));
        const stack = panelBands(profile, uv, panel);
        stack?.forEach((band, i) => bands.set(turns[i]!, band));
        if (pair || stack)
          charts.set(
            id,
            Array.from({ length: panel.vertexCount }, (_, i) =>
              turnPoint(
                [uv[2 * (start + i)]!, uv[2 * (start + i) + 1]!],
                profile,
                0,
                undefined,
                stack ?? [],
              ),
            ),
          );
      }
      // The same material point sits three pitches from its return on the
      // outer ply, but only one on the inner ply. Use both faces as supports
      // even where the curved layout separates one from the opposing chord.
      const paired = line.panels.length === 2;
      const offsetM =
        (line.toward === 'outside' ? 1 : -1) * (id === line.panels[0] ? pitch / 2 : -pitch / 2);
      const chart = paired
        ? Array.from({ length: panel.vertexCount }, (_, i) =>
            turnPoint(
              [uv[2 * (start + i)]!, uv[2 * (start + i) + 1]!],
              [{ ...line, path, widthM: 2 * half }],
              offsetM,
            ),
          )
        : charts.get(id);
      const at = (i: number) => chart?.[i - start] ?? placed(i);
      for (const side of chart ? [1, -1] : [1]) {
        const points: Vector3[] = [],
          ids: number[] = [];
        const fixed = new Set<number>();
        for (let i = start; i < end; i++) {
          const bend = bands.get(line);
          const d = side * (distance(i) - (bend?.shiftM ?? 0));
          const edge = bend ? bend.widthM / 2 : half;
          if (d > edge) {
            points.push(at(i));
            ids.push(i);
          }
          if (d < -edge) fixed.add(i);
        }
        const nearest = new Map<number, Grip>();
        const normal = new Vector3(),
          projected = new Vector3(),
          offset = new Vector3();
        // The laid separation is exactly one pitch on a single ply. Both
        // coordinates have been rounded to f32, including the origin offset.
        const roundoff = new Vector3();
        for (let i = start; i < end; i++) {
          const p = at(i);
          roundoff.max(p).max(p.clone().negate());
        }
        const count = paired && id === line.panels[0] ? 2 * line.panels.length - 1 : 1;
        const reach = count * pitch + roundoff.length() * 2 ** -23;
        const margin = reach + (1 + roundoff.length()) * 2 ** -23;
        for (let k = 0; k < indices.length; k += 3) {
          const a = indices[k]!,
            b = indices[k + 1]!,
            c = indices[k + 2]!;
          if (!fixed.has(a) || !fixed.has(b) || !fixed.has(c)) continue;
          const tri = new Triangle(at(a), at(b), at(c));
          tri.getNormal(normal);
          if (!normal.lengthSq()) continue;
          // A point whose projection is in the triangle must be within
          // reach of its box on every axis. Keep the full test on slivers
          // where the barycentric calculation can be ill-conditioned.
          const spanSq = Math.max(
            tri.a.distanceToSquared(tri.b),
            tri.b.distanceToSquared(tri.c),
            tri.c.distanceToSquared(tri.a),
          );
          const pad = bounded && tri.getArea() > 0.001 * spanSq ? margin : Infinity;
          const lowX = Math.min(tri.a.x, tri.b.x, tri.c.x) - pad;
          const highX = Math.max(tri.a.x, tri.b.x, tri.c.x) + pad;
          const lowY = Math.min(tri.a.y, tri.b.y, tri.c.y) - pad;
          const highY = Math.max(tri.a.y, tri.b.y, tri.c.y) + pad;
          for (let j = 0; j < points.length; j++) {
            const p = points[j]!;
            if (p.x < lowX || p.x > highX || p.y < lowY || p.y > highY) continue;
            const i = ids[j]!;
            const height = offset.subVectors(p, tri.a).dot(normal);
            if (
              !height ||
              Math.abs(height) > reach ||
              Math.abs(height) >= Math.abs(nearest.get(i)?.height ?? Infinity)
            )
              continue;
            projected.copy(p).addScaledVector(normal, -height);
            if (tri.containsPoint(projected)) {
              // Hold the bundle by its outer faces. The inside of the
              // bend takes the shorter path and must slide as it closes.
              const anchor =
                count > 1 ? tri.getBarycoord(projected, new Vector3()) ?? undefined : undefined;
              nearest.set(i, { outerVertex: i, lowerTriangle: [a, b, c], height, anchor });
            }
          }
        }
        // The same contact may straddle multiple creases in a stack.
        for (const grip of nearest.values()) {
          if (bands.has(line)) {
            const key = [grip.outerVertex, ...grip.lowerTriangle].join(',');
            if (supported.has(key)) continue;
            supported.add(key);
          }
          grips.push(grip);
        }
      }
    }
  }
  return grips;
}

type Pack = Mesh & { termCount: number; terms: ArrayBuffer; layerPairs?: unknown[] };
export function holdPreFolds<T extends Pack>(
  pack: T,
  grips: Grip[],
  pressure: { stiffness: number; massRef: number },
) {
  if (!grips.length) return pack;
  // Two opposite unilateral constraints with identical equilibrium height.
  // Append only, preserving existing terms, hinge indices and layer metadata.
  const next: T = withLayerPairs(pack, [...grips, ...grips], pressure);
  next.layerPairs = pack.layerPairs;
  const values = new Float32Array(next.terms);
  for (let i = 0; i < grips.length; i++) {
    const o = 20 * (pack.termCount + i),
      back = o + 20 * grips.length;
    const h = grips[i]!.height;
    values[o + 8] = Math.abs(h);
    values[o + 15] = Math.sign(h);
    values[back + 8] = -Math.abs(h);
    values[back + 15] = -Math.sign(h);
    const anchor = grips[i]!.anchor;
    if (anchor) values.set([-1, anchor.y, anchor.z], back + 12);
  }
  return next;
}

export function releasePreFolds(terms: ArrayBuffer, start: number, gap: number) {
  const words = new Uint32Array(terms);
  const values = new Float32Array(terms);
  // Release the closing force. The opposite term only prevents crossing
  // the original face while the two patches still overlap (kind 14, b.x).
  const mid = (start * 20 + words.length) / 2;
  for (let o = start * 20; o < mid; o += 20) {
    values[o + 8] = Math.min(gap, values[o + 8]!);
    values[o + 12] = 1;
  }
  for (let o = mid; o < words.length; o += 20) words[o + 5] = 0;
  return words.subarray(start * 20);
}
