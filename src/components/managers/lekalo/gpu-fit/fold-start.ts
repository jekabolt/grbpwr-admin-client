/**
 * A collar that starts already turned down (`?collarstart=folded`), as a folded arrangement: instead of
 * asking the solver to raise a flat ring and break it over its fold line, the collar is laid before the
 * first step already standing and folded. The stand rises straight up from where its neck seam's partners
 * lie (the body panels' neck edge) to the fold line; there the collar turns over a half circle as small as
 * the layers allow and the fall hangs down outside the stand, the pairs' `gap` between the facing layers.
 * The second ply (under collar) keeps the side of the first it had in the start lay. No angle of its own:
 * folded is folded; the solver relaxes it from there. Probe behind a flag.
 */
import { pathFraction, sideDistance, type FoldVec2, type SceneFoldLine } from './fold-terms';

type V3 = [number, number, number];
type Panel = Readonly<{ id: string; vertexStart: number; vertexCount: number }>;
type Pack = { positions: Float32Array; uv: Float32Array; indices: Uint32Array | number[] };
type Seam = { pairs: readonly (readonly [number, number])[] };

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: V3): V3 => mul(a, 1 / (Math.hypot(...a) || 1));
const UP: V3 = [0, 1, 0];

export function foldStart(
  pack: Pack,
  panels: readonly Panel[],
  seams: readonly Seam[],
  line: SceneFoldLine,
  gap: number,
  /** on a seated shirt: the fall is kept this far outside the shirt's own surface (cloth against cloth) */
  outside?: number,
) {
  const { uv, positions: p } = pack;
  const X = (v: number): V3 => [p[4 * v]!, p[4 * v + 1]!, p[4 * v + 2]!];
  const plies = line.panels
    .map((id) => panels.find((q) => q.id === id))
    .filter((q): q is Panel => !!q);
  const first = plies[0];
  if (!first) return { turned: 0, side: 0, reach: 0, cleared: 0 };
  const of = (q: Panel, v: number) => v >= q.vertexStart && v < q.vertexStart + q.vertexCount;
  const low = (q: Panel) => {
    let x = Infinity,
      y = Infinity;
    for (let v = q.vertexStart; v < q.vertexStart + q.vertexCount; v++) {
      x = Math.min(x, uv[2 * v]!);
      y = Math.min(y, uv[2 * v + 1]!);
    }
    return [x, y] as const;
  };
  const home = low(first);
  // every ply's chart is the first one's, shifted
  const shift = plies.map((q) => {
    const b = low(q);
    return [b[0] - home[0], b[1] - home[1]] as const;
  });
  const chart = (k: number, v: number): FoldVec2 => [
    uv[2 * v]! - shift[k]![0],
    uv[2 * v + 1]! - shift[k]![1],
  ];

  // the neck seam: the first ply's vertices sewn to other panels, and where their partners lie
  const neck: { u: number; h: number; at: V3; c: FoldVec2 }[] = [];
  for (const seam of seams)
    for (const [a, b] of seam.pairs) {
      const [mine, other] = of(first, a) ? [a, b] : of(first, b) ? [b, a] : [-1, -1];
      if (mine < 0 || plies.some((q) => of(q, other))) continue;
      const c = chart(0, mine);
      neck.push({
        u: pathFraction(c, line.path),
        h: -sideDistance(c, line.path, line.side),
        at: X(other),
        c,
      });
    }
  if (neck.length < 2) return { turned: 0, side: 0, reach: 0, cleared: 0 };
  neck.sort((a, b) => a.u - b.u);
  let cx = 0,
    cz = 0;
  for (const n of neck) {
    cx += n.at[0];
    cz += n.at[2];
  }
  cx /= neck.length;
  cz /= neck.length;
  const along = (u: number) => {
    let i = 0;
    while (i + 2 < neck.length && neck[i + 1]!.u < u) i++;
    const a = neck[i]!,
      b = neck[i + 1]!;
    const t = Math.max(0, Math.min(1, (u - a.u) / (b.u - a.u || 1)));
    return { at: add(mul(a.at, 1 - t), mul(b.at, t)), h: a.h * (1 - t) + b.h * t };
  };

  // which side of the first ply the second lies on in the start lay, by the chart's own orientation
  const firstTris: [number, number, number][] = [];
  for (let i = 0; i < pack.indices.length; i += 3) {
    const a = Number(pack.indices[i]);
    if (of(first, a)) firstTris.push([a, Number(pack.indices[i + 1]), Number(pack.indices[i + 2])]);
  }
  let vote = 0;
  plies.slice(1).forEach((q, j) => {
    for (let v = q.vertexStart; v < q.vertexStart + q.vertexCount; v += 7) {
      const c = chart(j + 1, v);
      for (const [a, b, d] of firstTris) {
        const det =
          (uv[2 * b]! - uv[2 * a]!) * (uv[2 * d + 1]! - uv[2 * a + 1]!) -
          (uv[2 * d]! - uv[2 * a]!) * (uv[2 * b + 1]! - uv[2 * a + 1]!);
        if (Math.abs(det) < 1e-18) continue;
        const s =
          ((c[0] - uv[2 * a]!) * (uv[2 * d + 1]! - uv[2 * a + 1]!) -
            (uv[2 * d]! - uv[2 * a]!) * (c[1] - uv[2 * a + 1]!)) /
          det;
        const r =
          ((uv[2 * b]! - uv[2 * a]!) * (c[1] - uv[2 * a + 1]!) -
            (c[0] - uv[2 * a]!) * (uv[2 * b + 1]! - uv[2 * a + 1]!)) /
          det;
        if (s < -1e-6 || r < -1e-6 || s + r > 1 + 1e-6) continue;
        const there = add(add(mul(X(a), 1 - s - r), mul(X(b), s)), mul(X(d), r));
        const n = mul(cross(sub(X(b), X(a)), sub(X(d), X(a))), Math.sign(det));
        vote += Math.sign(dot(sub(X(v), there), n));
        break;
      }
    }
  });
  const side = vote >= 0 ? 1 : -1;

  // The first ply's place for a point of its chart; the fall's first ply sits `reach` outside the stand's.
  const ply = (c: FoldVec2, reach: number): V3 => {
    const u = pathFraction(c, line.path),
      d = sideDistance(c, line.path, line.side);
    const { at, h } = along(u);
    const out = unit([at[0] - cx, 0, at[2] - cz]);
    const fold = add(at, mul(UP, h));
    if (d <= 0) return add(fold, mul(UP, d));
    const rho = reach / 2,
      arc = Math.PI * rho;
    if (d < arc) {
      const th = d / rho;
      return add(fold, add(mul(out, rho - rho * Math.cos(th)), mul(UP, rho * Math.sin(th))));
    }
    return add(fold, add(mul(out, reach), mul(UP, -(d - arc))));
  };
  // the chart-oriented normal of that surface, by small steps in the chart
  const normal = (c: FoldVec2, reach: number) => {
    const e = 0.001;
    const dx = sub(ply([c[0] + e, c[1]], reach), ply([c[0] - e, c[1]], reach));
    const dy = sub(ply([c[0], c[1] + e], reach), ply([c[0], c[1] - e], reach));
    return unit(cross(dx, dy));
  };
  // The second ply on the stand faces outward or inward; on the fall it then faces the other way. Facing
  // outward on the stand it sits between the two first-ply faces: the fall's first ply goes 3 gaps out.
  const mid = neck[Math.floor(neck.length / 2)]!;
  const inStand = mid.c;
  const standPoint = ply(inStand, gap);
  const standOut = unit([standPoint[0] - cx, 0, standPoint[2] - cz]);
  const outward = side * dot(normal(inStand, gap), standOut) > 0;
  const reach = plies.length > 1 && outward ? 3 * gap : gap;

  const placed: { v: number; to: V3 }[] = [];
  plies.forEach((q, k) => {
    for (let v = q.vertexStart; v < q.vertexStart + q.vertexCount; v++) {
      const c = chart(k, v);
      const base = ply(c, reach);
      placed.push({ v, to: k === 0 ? base : add(base, mul(normal(c, reach), side * gap)) });
    }
  });
  // On a seated shirt the body panels below the neckline slope outward: a fall hung straight down from
  // the fold lies inside them. Each fall point keeps its distance down the fall and swings out about the
  // fold's outer edge by the least angle that puts it outside the outermost shirt layer.
  let cleared = 0;
  if (outside !== undefined) {
    const shirt: [V3, V3, V3][] = [];
    const ny = neck.reduce((t, n) => t + n.at[1], 0) / neck.length;
    for (let i = 0; i < pack.indices.length; i += 3) {
      const t = [0, 1, 2].map((k) => Number(pack.indices[i + k]));
      if (t.some((v) => plies.some((q) => of(q, v)))) continue;
      const c = t.map(X) as [V3, V3, V3];
      if (c.every(([x, y, z]) => ny - y > 0.15 || Math.hypot(x - cx, z - cz) > 0.2)) continue;
      shirt.push(c);
    }
    // the outermost shirt layer's distance from the neck axis, level with a point, toward it
    const shell = (at: V3) => {
      const o: V3 = [cx, at[1], cz];
      const dir = unit([at[0] - cx, 0, at[2] - cz]);
      let far = -Infinity;
      for (const [a, b, c] of shirt) {
        const e1 = sub(b, a),
          e2 = sub(c, a),
          h = cross(dir, e2),
          det = dot(e1, h);
        if (Math.abs(det) < 1e-12) continue;
        const s0 = sub(o, a),
          u = dot(s0, h) / det;
        if (u < 0 || u > 1) continue;
        const qv = cross(s0, e1),
          w = dot(dir, qv) / det;
        if (w < 0 || u + w > 1) continue;
        far = Math.max(far, dot(e2, qv) / det);
      }
      return far;
    };
    const clear = (at: V3) => {
      const far = shell(at);
      return !(far > 0) || Math.hypot(at[0] - cx, at[2] - cz) >= far + outside;
    };
    const rho = reach / 2,
      arc = Math.PI * rho;
    const byVertex = new Map(placed.map((x) => [x.v, x]));
    plies.forEach((q, k) => {
      for (let v = q.vertexStart; v < q.vertexStart + q.vertexCount; v++) {
        const c = chart(k, v);
        const d = sideDistance(c, line.path, line.side);
        if (d <= arc) continue;
        const at = byVertex.get(v)!;
        if (clear(at.to)) continue;
        // the hinge: where the straight fall leaves the turn, on this point's column
        const hinge = add(at.to, mul(UP, d - arc));
        const out = unit([hinge[0] - cx, 0, hinge[2] - cz]);
        const lay = (phi: number) =>
          add(hinge, add(mul(UP, -(d - arc) * Math.cos(phi)), mul(out, (d - arc) * Math.sin(phi))));
        let lo = 0,
          hi = Math.PI / 2;
        if (!clear(lay(hi))) continue;
        for (let it = 0; it < 16; it++) {
          const mid = (lo + hi) / 2;
          if (clear(lay(mid))) hi = mid;
          else lo = mid;
        }
        at.to = lay(hi);
        cleared++;
      }
    });

    // The fall's edge is longer than the neck seam but shorter than the shirt where it lies: the collar is
    // open in front, so the fall does not keep its stand's angle about the neck. Each row of the fall, laid
    // on the shirt as above, is walked from the back centre both ways: a point the chart puts s along its
    // row from the back centre goes where the laid row is s long. Toward the ends the fall lags the stand,
    // and the front edges spread apart on their own.
    {
      const middle = (neck[0]!.u + neck[neck.length - 1]!.u) / 2;
      let foldLength = 0;
      for (let i = 1; i < line.path.length; i++)
        foldLength += Math.hypot(
          line.path[i]![0] - line.path[i - 1]![0],
          line.path[i]![1] - line.path[i - 1]![1],
        );
      // the fall's own edge: its chart length along the boundary past the turn
      let edgeLength = 0,
        edgeDepth = 0;
      {
        const count = new Map<string, number>();
        for (const [a, b, c] of firstTris)
          for (const [i, j] of [
            [a, b],
            [b, c],
            [c, a],
          ] as const) {
            const key = i < j ? `${i},${j}` : `${j},${i}`;
            count.set(key, (count.get(key) ?? 0) + 1);
          }
        let deepest = 0;
        for (let v = first.vertexStart; v < first.vertexStart + first.vertexCount; v++)
          deepest = Math.max(deepest, sideDistance(chart(0, v), line.path, line.side));
        for (const [key, n] of count) {
          if (n !== 1) continue;
          const [i, j] = key.split(',').map(Number) as [number, number];
          const di = sideDistance(chart(0, i), line.path, line.side),
            dj = sideDistance(chart(0, j), line.path, line.side);
          // the outer edge: both ends at the fall's far side, not up a front edge
          if (Math.min(di, dj) < deepest - Math.abs(di - dj) - 0.002) continue;
          edgeLength += Math.hypot(uv[2 * i]! - uv[2 * j]!, uv[2 * i + 1]! - uv[2 * j + 1]!);
        }
        edgeDepth = deepest;
      }
      const rowLength = (d: number) =>
        foldLength + ((edgeLength - foldLength) * Math.max(0, d)) / (edgeDepth || 1);
      // the lay above for any (u, d) of the fall: hung from the fold, swung out of the shirt
      const hang = (u: number, d: number): V3 => {
        const { at, h } = along(u);
        const out = unit([at[0] - cx, 0, at[2] - cz]);
        const hinge = add(add(at, mul(UP, h)), mul(out, reach));
        const lay = (phi: number) =>
          add(hinge, add(mul(UP, -(d - arc) * Math.cos(phi)), mul(out, (d - arc) * Math.sin(phi))));
        if (clear(lay(0)) || !clear(lay(Math.PI / 2))) return lay(0);
        let lo = 0,
          hi = Math.PI / 2;
        for (let it = 0; it < 16; it++) {
          const mid = (lo + hi) / 2;
          if (clear(lay(mid))) hi = mid;
          else lo = mid;
        }
        return lay(hi);
      };
      // rows every few millimetres down the fall, each sampled across u and measured from the back centre
      const SAMPLES = 120;
      const ROWS = 8;
      const depths = Array.from(
        { length: ROWS + 1 },
        (_, i) => arc + ((edgeDepth - arc) * i) / ROWS,
      );
      const laid = depths.map((d) => {
        const at = Array.from({ length: SAMPLES + 1 }, (_, i) => hang(i / SAMPLES, d));
        // signed length from the back centre along the row
        const s = new Array<number>(SAMPLES + 1).fill(0);
        const c = middle * SAMPLES,
          c0 = Math.floor(c);
        const centre = add(mul(at[c0]!, 1 - (c - c0)), mul(at[Math.min(SAMPLES, c0 + 1)]!, c - c0));
        s[c0] = -Math.hypot(...sub(at[c0]!, centre));
        if (c0 + 1 <= SAMPLES) s[c0 + 1] = Math.hypot(...sub(at[c0 + 1]!, centre));
        for (let i = c0 + 2; i <= SAMPLES; i++)
          s[i] = s[i - 1]! + Math.hypot(...sub(at[i]!, at[i - 1]!));
        for (let i = c0 - 1; i >= 0; i--) s[i] = s[i + 1]! - Math.hypot(...sub(at[i]!, at[i + 1]!));
        return { at, s };
      });
      // a row's point that far along it; past the row's end it goes on straight
      const walk = (row: { at: V3[]; s: number[] }, want: number): V3 => {
        let i = 1;
        while (i < SAMPLES && row.s[i]! < want) i++;
        const f = (want - row.s[i - 1]!) / (row.s[i]! - row.s[i - 1]! || 1e-12);
        return add(mul(row.at[i - 1]!, 1 - f), mul(row.at[i]!, f));
      };
      for (let v = first.vertexStart; v < first.vertexStart + first.vertexCount; v++) {
        const c = chart(0, v);
        const d = sideDistance(c, line.path, line.side);
        if (d <= arc) continue;
        const want = (pathFraction(c, line.path) - middle) * rowLength(d);
        const x = Math.min(ROWS - 1e-9, Math.max(0, ((d - arc) / (edgeDepth - arc || 1)) * ROWS));
        const r0 = Math.floor(x);
        byVertex.get(v)!.to = add(
          mul(walk(laid[r0]!, want), 1 - (x - r0)),
          mul(walk(laid[r0 + 1]!, want), x - r0),
        );
      }
    }

    // The lay above bends the chart onto the seated neck by columns, so the first ply's edges are off the
    // pattern's lengths (a cylinder where the stand is a cone, a fall hung straight where it flares). Relax
    // it to the chart: every edge back to its chart length, the neck seam held on its partners, each bend
    // across an edge kept as laid, the fall kept outside the shirt. Then the other plies follow it.
    const own = (v: number) => of(first, v);
    const pinned = new Set<number>();
    for (const seam of seams)
      for (const [a, b] of seam.pairs) {
        const [mine, other] = own(a) ? [a, b] : own(b) ? [b, a] : [-1, -1];
        if (mine >= 0 && !plies.some((q) => of(q, other))) pinned.add(mine);
      }
    const pos = new Map<number, V3>();
    for (let v = first.vertexStart; v < first.vertexStart + first.vertexCount; v++)
      pos.set(v, [...byVertex.get(v)!.to] as V3);
    const links: [number, number, number][] = [];
    const seen = new Map<string, number>();
    const opposite = new Map<string, number[]>();
    for (const [a, b, c] of firstTris)
      for (const [i, j, k] of [
        [a, b, c],
        [b, c, a],
        [c, a, b],
      ] as const) {
        const key = i < j ? `${i},${j}` : `${j},${i}`;
        if (!seen.has(key)) {
          seen.set(key, links.length);
          links.push([i, j, Math.hypot(uv[2 * i]! - uv[2 * j]!, uv[2 * i + 1]! - uv[2 * j + 1]!)]);
        }
        (opposite.get(key) ?? opposite.set(key, []).get(key)!).push(k);
      }
    const edges = links.length;
    for (const tips of opposite.values())
      if (tips.length === 2) {
        const [i, j] = tips as [number, number];
        links.push([i, j, Math.hypot(...sub(pos.get(i)!, pos.get(j)!))]);
      }
    const fallStart = arc;
    const onFall = [...pos.keys()].filter(
      (v) => sideDistance(chart(0, v), line.path, line.side) > fallStart,
    );
    for (let sweep = 0; sweep < 1500; sweep++) {
      for (let e = 0; e < links.length; e++) {
        const [i, j, rest] = links[e]!;
        const pi = pos.get(i)!,
          pj = pos.get(j)!;
        const fi = pinned.has(i) ? 0 : 1,
          fj = pinned.has(j) ? 0 : 1;
        if (fi + fj === 0) continue;
        const dv = sub(pj, pi),
          len = Math.hypot(...dv) || 1e-12;
        // lengths fully, bends gently: the bends are only to keep the lay's shape while lengths settle
        const k = ((e < edges ? 1 : sweep < 1000 ? 0.1 : 0) * (len - rest)) / len / (fi + fj);
        for (let a = 0; a < 3; a++) {
          pi[a] += fi * k * dv[a]!;
          pj[a] -= fj * k * dv[a]!;
        }
      }
      // out of the shirt now and then; the last sweeps only settle lengths
      if (sweep % 20 === 19)
        for (const v of onFall) {
          const at = pos.get(v)!;
          if (clear(at)) continue;
          const far = shell(at);
          const r = Math.hypot(at[0] - cx, at[2] - cz) || 1e-9;
          const grow = (far + outside) / r;
          at[0] = cx + (at[0] - cx) * grow;
          at[2] = cz + (at[2] - cz) * grow;
        }
    }
    for (const [v, at] of pos) byVertex.get(v)!.to = at;
    // the other plies: on the relaxed first ply at their chart point, `gap` to the side they lie on
    plies.slice(1).forEach((q, j) => {
      for (let v = q.vertexStart; v < q.vertexStart + q.vertexCount; v++) {
        const c = chart(j + 1, v);
        let best: { there: V3; n: V3 } | undefined;
        let miss = Infinity;
        for (const [a, b, d] of firstTris) {
          const det =
            (uv[2 * b]! - uv[2 * a]!) * (uv[2 * d + 1]! - uv[2 * a + 1]!) -
            (uv[2 * d]! - uv[2 * a]!) * (uv[2 * b + 1]! - uv[2 * a + 1]!);
          if (Math.abs(det) < 1e-18) continue;
          const s1 =
            ((c[0] - uv[2 * a]!) * (uv[2 * d + 1]! - uv[2 * a + 1]!) -
              (uv[2 * d]! - uv[2 * a]!) * (c[1] - uv[2 * a + 1]!)) /
            det;
          const r1 =
            ((uv[2 * b]! - uv[2 * a]!) * (c[1] - uv[2 * a + 1]!) -
              (c[0] - uv[2 * a]!) * (uv[2 * b + 1]! - uv[2 * a + 1]!)) /
            det;
          // the nearest triangle when the point is just off the first ply's chart
          const off = Math.max(0, -s1) + Math.max(0, -r1) + Math.max(0, s1 + r1 - 1);
          if (off >= miss) continue;
          miss = off;
          const A = pos.get(a)!,
            B = pos.get(b)!,
            D = pos.get(d)!;
          best = {
            there: add(add(mul(A, 1 - s1 - r1), mul(B, s1)), mul(D, r1)),
            n: unit(mul(cross(sub(B, A), sub(D, A)), Math.sign(det))),
          };
          if (off === 0) break;
        }
        if (best) byVertex.get(v)!.to = add(best.there, mul(best.n, side * gap));
      }
    });
  }
  for (const { v, to } of placed) for (let a = 0; a < 3; a++) p[4 * v + a] = to[a]!;
  return { turned: placed.length, side, reach, cleared };
}
