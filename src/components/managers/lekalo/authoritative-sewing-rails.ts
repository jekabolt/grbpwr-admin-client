import { nominalSpans } from './net-assembly-weld.ts';
import type {
  AssemblySeam,
  AssemblySpanRails,
  NativeSourceVertex,
  UV,
} from './net-assembly-weld.ts';

// Coordinates and the original chain metadata use metres.
const SOURCE_EPS = 2e-7;
const ZERO_SPAN = 1e-10;
const distance = (a: UV, b: UV) => Math.hypot(a[0] - b[0], a[1] - b[1]);
type Ring = Readonly<{ points: readonly UV[]; stations: readonly number[]; perimeter: number }>;
type Walk = Readonly<{ from: readonly number[]; lengths: readonly number[]; direction: 1 | -1 }>;
export type ArtworkFold = Readonly<{
  pieceId: string;
  axis: readonly [UV, UV];
  leftSourceTransform: readonly [number, number, number, number, number, number];
}>;
export type OriginalFoldSeam = Readonly<{
  seamId: string;
  pairs: readonly (readonly [UV, UV])[];
  chainMetrics: Readonly<{ lengthsM: readonly [number, number]; weightsM: readonly number[] }>;
}>;

function prepareRing(input: readonly UV[]): Ring | undefined {
  if (!input.every((p) => p.every(Number.isFinite))) return;
  const points: UV[] = [];
  for (const p of input) {
    if (!points.length || distance(points.at(-1)!, p) > SOURCE_EPS) points.push(p);
  }
  if (points.length > 1 && distance(points[0]!, points.at(-1)!) <= SOURCE_EPS) points.pop();
  if (points.length < 3) return;
  const stations = [0];
  for (const [i, p] of points.entries()) {
    stations.push(stations[i]! + distance(p, points[(i + 1) % points.length]!));
  }
  return { points, stations, perimeter: stations.at(-1)! };
}

function cyclic(d: number, perimeter: number): number {
  if (Math.abs(d) <= SOURCE_EPS || Math.abs(Math.abs(d) - perimeter) <= SOURCE_EPS) return 0;
  return ((d % perimeter) + perimeter) % perimeter;
}

/**
 * An authored sample either lies on the unambiguous original ring or it cannot be used.
 * Adjacent source segments can agree on their shared chart knot.
 */
function locate(p: UV, ring: Ring): number | undefined {
  const matches: number[] = [];
  for (const [i, a] of ring.points.entries()) {
    const b = ring.points[(i + 1) % ring.points.length]!;
    const length = ring.stations[i + 1]! - ring.stations[i]!;
    const t = Math.max(
      0,
      Math.min(
        1,
        ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (length * length),
      ),
    );
    if (distance(p, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]) <= SOURCE_EPS) {
      matches.push(cyclic(ring.stations[i]! + t * length, ring.perimeter));
    }
  }
  if (!matches.length) return;
  const at = matches[0]!;
  if (
    matches.some(
      (n) => Math.min(Math.abs(n - at), ring.perimeter - Math.abs(n - at)) > 2 * SOURCE_EPS,
    )
  )
    return;
  return at;
}

function directedWalk(
  points: readonly UV[],
  ring: Ring,
  nominal: readonly number[],
  sourceLength: number,
): Walk | undefined {
  const stations = points.map((p) => locate(p, ring));
  if (stations.some((s) => s === undefined)) return;
  const from = stations as number[];
  const options: Walk[] = [];
  for (const direction of [1, -1] as const) {
    const lengths = from.slice(1).map((s, i) => cyclic(direction * (s - from[i]!), ring.perimeter));
    if (lengths.some((n, i) => n <= SOURCE_EPS && nominal[i]! > ZERO_SPAN)) continue;
    const physical = lengths.reduce((n, d, i) => n + (nominal[i]! > ZERO_SPAN ? d : 0), 0);
    if (Math.abs(physical - sourceLength) > SOURCE_EPS * (from.length + 2)) continue;
    if (lengths.reduce((n, d) => n + d, 0) >= ring.perimeter - SOURCE_EPS) continue;
    options.push({ from, lengths, direction });
  }
  return options.length === 1 ? options[0] : undefined;
}

function railPoints(ring: Ring, walk: Walk, span: number, a: UV, b: UV): UV[] {
  const start = walk.from[span]!;
  const length = walk.lengths[span]!;
  const interior = ring.points
    .map((flat, i) => ({
      flat,
      along: cyclic(walk.direction * (ring.stations[i]! - start), ring.perimeter),
    }))
    .filter((p) => p.along > SOURCE_EPS && p.along < length - SOURCE_EPS);
  interior.sort((u, v) => u.along - v.along);
  return [a, ...interior.map((p) => p.flat), b];
}

function planarIntervals(walk: Walk, perimeter: number): readonly (readonly [number, number])[] {
  const start = walk.direction === 1 ? walk.from[0]! : walk.from.at(-1)!;
  const end = start + walk.lengths.reduce((n, d) => n + d, 0);
  return end <= perimeter
    ? [[start, end]]
    : [
        [start, perimeter],
        [0, end - perimeter],
      ];
}

/**
 * Expand original Assembly Order spans using only the actual marked sewing outline.
 *
 * A caller may mark a specific same-panel exterior sewing operation as `underarm`.
 * Lack of matched authoritative metadata excludes it. Separate layer, button, zipper,
 * wraps and generic same-panel operations have no visual joining route.
 */
export function adaptAuthoredAssemblyRails(
  native: readonly NativeSourceVertex[],
  outlines: ReadonlyMap<string, readonly UV[]>,
  seams: readonly AssemblySeam[],
) {
  const rings = new Map([...outlines].map(([id, p]) => [id, prepareRing(p)]));
  const adapted: AssemblySeam[] = [];
  const checks: {
    seamId: string;
    operation: number;
    retainedSpans: number;
    skippedPlyMm: readonly [number, number];
  }[] = [];
  const rejected: { seamId: string; operation: number; reason: string }[] = [];
  for (const seam of seams) {
    if (seam.kind !== 'assembly' && seam.kind !== 'underarm') continue;
    const { pairs, chainMetrics, id: seamId, operation } = seam;
    const fail = (reason: string) => rejected.push({ seamId, operation, reason });
    const nominal = pairs.length > 1 ? nominalSpans(pairs.length, chainMetrics) : undefined;
    const lengths = chainMetrics?.lengthsM;
    if (
      pairs.length < 2 ||
      !nominal ||
      lengths?.length !== 2 ||
      lengths.some((l) => !Number.isFinite(l) || l <= 0)
    ) {
      fail('Missing or malformed original chain lengths.');
      continue;
    }
    const a = pairs.map(([i]) => native[i]);
    const b = pairs.map(([, i]) => native[i]);
    const aPanel = a[0]?.panelId;
    const bPanel = b[0]?.panelId;
    const ar = aPanel && rings.get(aPanel);
    const br = bPanel && rings.get(bPanel);
    if (
      !ar ||
      !br ||
      (aPanel === bPanel) !== (seam.kind === 'underarm') ||
      a.some((p) => p?.panelId !== aPanel) ||
      b.some((p) => p?.panelId !== bPanel)
    ) {
      fail('The paired rails lack the required original source-panel ownership.');
      continue;
    }
    const ap = a.map((p) => p!.flat);
    const bp = b.map((p) => p!.flat);
    const aw = directedWalk(ap, ar, nominal, lengths[0]!);
    const bw = directedWalk(bp, br, nominal, lengths[1]!);
    if (!aw || !bw) {
      fail('The original paired lengths do not resolve a unique directed sewing-outline arc.');
      continue;
    }
    if (seam.kind === 'underarm') {
      const left = planarIntervals(aw, ar.perimeter);
      const right = planarIntervals(bw, br.perimeter);
      if (
        left.some(([lo, hi]) =>
          right.some(([start, end]) => Math.min(hi, end) - Math.max(lo, start) > SOURCE_EPS),
        )
      ) {
        fail('Authored underarm rails overlap in the same source chart.');
        continue;
      }
    }
    const rails: Record<number, AssemblySpanRails> = {};
    let skippedA = 0;
    let skippedB = 0;
    for (const [i, n] of nominal.entries()) {
      if (n <= ZERO_SPAN) {
        skippedA += aw.lengths[i]!;
        skippedB += bw.lengths[i]!;
        continue;
      }
      rails[i] = {
        a: { points: railPoints(ar, aw, i, ap[i]!, ap[i + 1]!) },
        b: { points: railPoints(br, bw, i, bp[i]!, bp[i + 1]!) },
      };
    }
    adapted.push({ ...seam, rails });
    checks.push({
      seamId,
      operation,
      retainedSpans: Object.keys(rails).length,
      skippedPlyMm: [1000 * skippedA, 1000 * skippedB],
    });
  }
  return { seams: adapted, checks, rejected };
}

function foldDistance(p: UV, [a, b]: ArtworkFold['axis']): number {
  const u = b[0] - a[0],
    v = b[1] - a[1];
  return (u * (p[1] - a[1]) - v * (p[0] - a[0])) / Math.hypot(u, v);
}

function leftSource([x, y]: UV, [a, b, c, d, e, f]: ArtworkFold['leftSourceTransform']): UV {
  return [a * x + b * y + c, d * x + e * y + f];
}

function restoreFoldAnchor(
  seam: AssemblySeam,
  source: OriginalFoldSeam,
  raw: readonly NativeSourceVertex[],
  native: NativeSourceVertex[],
  fold: ArtworkFold,
): AssemblySeam | undefined {
  // The actual finished-back compiler coalesces stations within 0.30mm and
  // sets its central row on the documented fold axis within 0.31mm.
  const centreToleranceM = 0.00031;
  const weights = source.chainMetrics.weightsM;
  if (
    !seam.chainMetrics?.lengthsM ||
    source.chainMetrics.lengthsM.some(
      (length, i) => Math.abs(length - seam.chainMetrics!.lengthsM![i]!) > ZERO_SPAN,
    ) ||
    source.pairs.length !== seam.pairs.length + 1
  )
    return;
  const spans = nominalSpans(source.pairs.length, source.chainMetrics);
  const zeros = spans?.flatMap((n, i) => (n <= ZERO_SPAN ? [i] : []));
  if (zeros?.length !== 1) return;
  const centre = zeros[0]!;
  const foldedSide = seam.pairs[centre]!.findIndex((id) => raw[id]?.panelId === fold.pieceId);
  if (
    foldedSide < 0 ||
    !seam.pairs.every((row) => row.filter((id) => raw[id]?.panelId === fold.pieceId).length === 1)
  )
    return;
  const atFold = foldedSide as 0 | 1;
  const opposite = (1 - atFold) as 0 | 1;
  const a = source.pairs[centre]!;
  const b = source.pairs[centre + 1]!;
  const current = seam.pairs[centre]!;
  const p = raw[current[atFold]]!.flat;
  const fromLeft = leftSource(p, fold.leftSourceTransform);
  if (
    Math.abs(foldDistance(p, fold.axis)) > SOURCE_EPS ||
    distance(a[opposite], b[opposite]) > SOURCE_EPS ||
    distance(a[atFold], b[atFold]) <= centreToleranceM
  )
    return;
  const matches = [a, b].map((row, i) => ({
    i,
    left: distance(row[atFold], fromLeft),
    right: distance(row[atFold], p),
  }));
  const left = matches.find((entry) => entry.left <= centreToleranceM);
  const right = matches.find((entry) => entry.right <= SOURCE_EPS);
  if (!left || !right || left.i === right.i) return;
  for (const [j, actual] of seam.pairs.entries()) {
    const k = j > centre ? j + 1 : j;
    const expected = source.pairs[k]!;
    const expectedWeight = j === centre ? weights[k]! + weights[k + 1]! : weights[k]!;
    if (
      Math.abs(seam.chainMetrics.weightsM[j]! - expectedWeight) > ZERO_SPAN ||
      actual.some(
        (id, side) =>
          (j !== centre || side !== atFold) &&
          (!native[id] || distance(native[id]!.flat, expected[side]!) > SOURCE_EPS),
      )
    )
      return;
  }
  const guide =
    native.push({ panelId: fold.pieceId, flat: source.pairs[centre + left.i]![atFold] }) - 1;
  const withGuide = atFold === 0 ? ([guide, current[1]] as const) : ([current[0], guide] as const);
  const pairs = [...seam.pairs];
  pairs.splice(centre, 1, ...(left.i === 0 ? [withGuide, current] : [current, withGuide]));
  return { ...seam, pairs, chainMetrics: source.chainMetrics };
}

/**
 * Use separate original sewn charts on either side of the known physical fold.
 * The authored collapsed crown station is restored only in this display adapter.
 */
export function adaptFoldedAssemblyRails(
  raw: readonly NativeSourceVertex[],
  outlines: ReadonlyMap<string, readonly UV[]>,
  seams: readonly AssemblySeam[],
  fold?: ArtworkFold,
  source?: OriginalFoldSeam,
) {
  const native = raw.map((v) =>
    fold && v.panelId === fold.pieceId && foldDistance(v.flat, fold.axis) > SOURCE_EPS
      ? { panelId: v.panelId, flat: leftSource(v.flat, fold.leftSourceTransform) }
      : v,
  );
  const matched = seams.flatMap((seam) => {
    if (!fold || seam.id !== source?.seamId) return [seam];
    const restored = restoreFoldAnchor(seam, source, raw, native, fold);
    return restored ? [restored] : [];
  });
  const rails = adaptAuthoredAssemblyRails(native, outlines, matched);
  if (source && fold && !matched.some(({ id }) => id === source.seamId)) {
    const operation = seams.find(({ id }) => id === source.seamId)?.operation;
    if (operation !== undefined)
      rails.rejected.push({
        seamId: source.seamId,
        operation,
        reason: 'Collapsed native fold station does not match the two original source stations.',
      });
  }
  return { native, ...rails };
}
