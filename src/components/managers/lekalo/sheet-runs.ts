import { pathOf, project } from 'lib/grade-map/geom';
import { PATIMPORT } from 'lib/pattern-import/types';
import { translatedPath } from './sheet-patch';
import { segmentPiece } from 'lib/assembly-skeleton/geometry/segment';
import type { PieceGeom } from 'lib/assembly-skeleton/types';
import { grainRotation } from 'lib/pom/upright';
import { reverses, runById } from 'lib/seams/frame';
import { resolveSeamDecisions } from 'lib/seams/resolve';
import type { AnchorHit, EdgeAnchor, StoredSeam } from 'lib/seams/types';
import type { ShirtPoint } from './fixture';
import type { LayerCard } from './sheet-layers';

type Row = LayerCard['seams'][number];
export type SewingPanel = {
  key: string;
  contour: readonly ShirtPoint[];
  notches: readonly ShirtPoint[];
  sewingMarks?: readonly ShirtPoint[];
  grain: number;
};

function anchor(a: Row['side_a'][number]): EdgeAnchor {
  return {
    piece: a.piece_line_key,
    samples: a.samples.map(({ u, v }) => [u, v]),
    perimShare: a.perim_share,
    lenMm: a.len_mm,
    notches: a.notches,
    turnDeg: a.turn_deg,
    range: !a.range_from && !a.range_to ? [0, 1] : [a.range_from, a.range_to],
    edgeHint: a.edge_hint,
    contourSig: a.contour_sig,
    layer: a.layer,
  };
}

function storedRows(card: LayerCard) {
  const rows: StoredSeam[] = [];
  // A brand or care label is not a missing panel of the garment.
  // Keep the attachment in the archive, outside the panel stitch list.
  const labels = new Set(card.labelKeys);
  for (const piece of card.pieces) labels.delete(piece.lineKey);
  for (const row of card.seams) {
    const { kind, direction } = row;
    if (row.status !== 'confirmed' || !['same', 'reversed'].includes(direction)) continue;
    if (kind !== 'edge' && kind !== 'partial' && kind !== 'composite') continue;
    if ([...row.side_a, ...row.side_b].some((a) => labels.has(a.piece_line_key))) continue;
    rows.push({
      seamKey: row.seam_key,
      kind,
      status: 'confirmed',
      stale: row.stale,
      direction: direction === 'same' ? 'same' : 'reversed',
      source: 'manual',
      sideA: row.side_a.map(anchor),
      sideB: row.side_b.map(anchor),
      anchoredSize: row.anchored_size ?? '',
      note: '',
    });
  }
  const order = new Map<string, number>();
  const steps = [...card.operations].sort((a, b) => a.operationNumber - b.operationNumber);
  for (const step of steps)
    for (const key of step.seamKeys ?? []) {
      if (!order.has(key)) order.set(key, order.size);
    }
  // A confirmed seam can precede its allocation to a manufacturing step.
  // Keep those rows in card order, after the assigned ones.
  return rows.sort(
    (a, b) => (order.get(a.seamKey) ?? order.size) - (order.get(b.seamKey) ?? order.size),
  );
}

const cm = ({ x, y }: ShirtPoint) => ({ x: x / 10, y: y / 10 });
export function signedArea(points: readonly ShirtPoint[]) {
  return (
    points.reduce((sum, a, i) => {
      const b = points[(i + 1) % points.length]!;
      return sum + a.x * b.y - a.y * b.x;
    }, 0) / 2
  );
}

// Use the card editor's own corner segmentation, frame and stale checks.
// Its input is in centimetres. All output and all workbench paths are in mm.
export function resolveSheetRuns(card: LayerCard, panels: SewingPanel[], size: string) {
  const grainDeg = new Map<string, number>();
  const byKey = new Map<string, PieceGeom>();
  const pieces = new Map(card.pieces.map((p) => [p.lineKey, p]));
  for (const { key, contour, notches, grain } of panels) {
    if (byKey.has(key)) throw Error('duplicate sheet links');
    const poly = contour.map(cm);
    const xs = poly.map((p) => p.x),
      ys = poly.map((p) => p.y);
    const piece = {
      id: byKey.size,
      name: key,
      source: '',
      layer: '14',
      poly,
      bboxW: Math.max(...xs) - Math.min(...xs),
      bboxH: Math.max(...ys) - Math.min(...ys),
      areaCm2: Math.abs(signedArea(poly)),
      inner: notches.map((at) => ({ layer: '4', closed: false, pts: [cm(at)] })),
      grain: [{ layer: '7', angleDeg: grain, lengthCm: 0, a: poly[0]!, b: poly[0]! }],
    };
    const row = pieces.get(key);
    grainDeg.set(key, grainRotation(piece));
    byKey.set(
      key,
      segmentPiece({
        piece,
        pieceKey: key,
        name: key,
        piecesPerGarment: row?.piecesPerGarment ?? 1,
        cutSymmetry: null,
        cloth: null,
        fused: false,
      }),
    );
  }
  const rows = storedRows(card);
  const resolve = (input: StoredSeam[]) =>
    resolveSeamDecisions(input, [...byKey.values()], { grainDeg, size });
  let result = resolve(rows);
  // The server record stays stale. Only a locally approved row that
  // passed both sides, ties, notches and length drift in this size
  // may be rechecked for this fitting. Never carry hits across sizes.
  const approved = new Set(
    card.seams.filter((r) => r.fitting === 'verify' && r.stale).map((r) => r.seam_key),
  );
  const eligible = new Set(
    result.stale
      .filter((r) => r.reason === 'server' && r.stillFits && approved.has(r.seam.seamKey))
      .map((r) => r.seam.seamKey),
  );
  if (eligible.size)
    result = resolve(rows.map((s) => (eligible.has(s.seamKey) ? { ...s, stale: false } : s)));
  const verified = new Set(
    result.applied
      .filter(
        ({ seam, a, b }) =>
          eligible.has(seam.seamKey) &&
          a.length &&
          b.length &&
          a.length === seam.sideA.length &&
          b.length === seam.sideB.length,
      )
      .map((r) => r.seam.seamKey),
  );
  return { ...result, byKey, grainDeg, verified };
}

type Runs = ReturnType<typeof resolveSheetRuns>;

function markedRun(runs: Runs, pair: readonly AnchorHit[], panel: SewingPanel, interior = false) {
  const hit = pair.find((h) => h.anchor.piece === panel.key);
  if (!hit || hit.frame !== 'asis' || !panel.sewingMarks?.length) return;
  const geom = runs.byKey.get(panel.key)!;
  const points = sewingRun(geom, hit, true);
  const path = points && pathOf(points, false);
  if (!path) return;
  const marks = panel.sewingMarks
    .map((p) => project(path, p))
    .filter((p) => p.d <= PATIMPORT.snapMm)
    .map((p) => p.s)
    .sort((a, b) => a - b);
  if (interior) {
    if (marks[0]! <= PATIMPORT.snapMm) marks.shift();
    if (marks.at(-1)! >= path.total - PATIMPORT.snapMm) marks.pop();
  }
  if (marks.length !== hit.anchor.notches || marks.some((s, i) => i > 0 && s === marks[i - 1]))
    return;
  return { hit, geom, path, marks, source: Math.round(hit.lenMm * 10) / 10 === hit.anchor.lenMm };
}

// One complete side is sewn between two notches on the other. Also
// verify every interior mark, the direction and the shape of the curve.
function matchingRange(runs: Runs, row: Row, first: SewingPanel, second: SewingPanel) {
  const match = runs.applied.find((x) => x.seam.seamKey === row.seam_key);
  if (!match) return;
  const pair = [...match.a, ...match.b];
  const full = markedRun(runs, pair, first),
    part = markedRun(runs, pair, second);
  if (!full || !part || part.marks.length !== full.marks.length + 2) return;
  const from = part.marks[0]!,
    to = part.marks.at(-1)!;
  const range: [number, number] = [from / part.path.total, to / part.path.total];
  const hit = { ...part.hit, anchor: { ...part.hit.anchor, range } };
  const snippet = sewingRun(part.geom, hit, false);
  const path = snippet && pathOf(snippet, false);
  if (!path || Math.abs(full.path.total - path.total) > PATIMPORT.snapMm) return;
  const reverse = row.direction === 'reversed';
  const inner = part.marks.slice(1, -1);
  if (reverse) inner.reverse();
  if (
    full.marks.some(
      (s, i) => Math.abs(s - (reverse ? to - inner[i]! : inner[i]! - from)) > PATIMPORT.snapMm,
    )
  )
    return;
  const mirror = pathOf(
    path.pts.map(({ x, y }) => ({ x: -x, y })),
    false,
  )!;
  if (!translatedPath(full.path, path, reverse) && !translatedPath(full.path, mirror, reverse))
    return;
  // Same precision as anchorOf in lib/seams/anchor.
  const source =
    full.source &&
    part.source &&
    range.every((t, i) => Math.round(t * 10000) / 10000 === part.hit.anchor.range[i]);
  return { range, source };
}

// Two partial sides can both start at a corner and finish at the
// same numbered notch. Read along each side from its selected corner,
// independent of the original direction in which it was digitised.
function fromCorner(runs: Runs, pair: readonly AnchorHit[], panel: SewingPanel) {
  const edge = markedRun(runs, pair, panel, true);
  if (!edge || !edge.marks.length) return;
  const { hit, marks, path } = edge;
  const [a, b] = hit.anchor.range;
  const start = a === 0;
  if (start === (b === 1)) return;
  const key = start ? b : a;
  const offsets = start ? marks : [...marks].reverse().map((s) => path.total - s);
  const fraction = (i: number) => (start ? offsets[i]! / path.total : 1 - offsets[i]! / path.total);
  const choices = offsets.flatMap((_, i) =>
    Math.round(fraction(i) * 10000) / 10000 === key ? [i] : [],
  );
  return {
    ...edge,
    start,
    key,
    offsets,
    fraction,
    index: choices.length === 1 ? choices[0] : undefined,
  };
}

type Corner = NonNullable<ReturnType<typeof fromCorner>>;

function cornerMatch(a: Corner, b: Corner, i: number) {
  if (i < 0 || a.offsets.length <= i || b.offsets.length <= i) return false;
  // With no interior ticks the entire two runs must be counterparts,
  // including the remaining marks outside the selected interval.
  if (
    !i &&
    (a.offsets.length !== b.offsets.length ||
      Math.abs(a.path.total - b.path.total) > PATIMPORT.snapMm)
  )
    return false;
  const ticks = i ? a.offsets.slice(0, i + 1) : a.offsets;
  if (ticks.some((s, j) => Math.abs(s - b.offsets[j]!) > PATIMPORT.snapMm)) return false;
  function line(c: Corner) {
    if (!i) return c.path;
    const t = c.fraction(i);
    const range: [number, number] = c.start ? [0, t] : [t, 1];
    const hit = { ...c.hit, anchor: { ...c.hit.anchor, range } };
    const points = sewingRun(c.geom, hit, false);
    return points && pathOf(points, false);
  }
  const x = line(a),
    y = line(b);
  if (!x || !y) return false;
  const mirror = pathOf(
    y.pts.map(({ x, y }) => ({ x: -x, y })),
    false,
  )!;
  return (
    translatedPath(x, y, a.start !== b.start) || translatedPath(x, mirror, a.start !== b.start)
  );
}

// A partial join may begin and end at two explicitly drawn notches.
// The card stores fractions rounded to four places. Identify the source
// by both saved run lengths first. Fractions alone do not scale a notch.
export function registeredRanges(
  runs: Runs,
  card: LayerCard,
  sizes: readonly string[],
  size: string,
  read?: (key: string, size: string) => SewingPanel | undefined,
) {
  const identity = (hit: AnchorHit) => hit;
  if (!read) return identity;
  const rows = new Map(card.seams.filter((r) => !r.stale && !r.review).map((r) => [r.seam_key, r]));
  const keyOf = (hit: AnchorHit, t: number) =>
    JSON.stringify([hit.anchor.piece, hit.run, hit.anchor.lenMm, t]);
  const mapped = new Map<string, Set<number>>();
  function register(hit: AnchorHit, fraction: number, at: number) {
    const key = keyOf(hit, fraction);
    if (!mapped.has(key)) mapped.set(key, new Set());
    mapped.get(key)!.add(at);
  }
  for (const { seam, a, b } of runs.applied) {
    const row = rows.get(seam.seamKey);
    if (!row || row.kind !== 'partial' || a.length !== 1 || b.length !== 1) continue;
    const pair = [a[0]!, b[0]!] as const;
    if (pair[0].anchor.piece === pair[1].anchor.piece) continue;
    const sources = row.anchored_size ? sizes.filter((s) => s === row.anchored_size) : sizes;
    const atGrade = (grade: string, left: AnchorHit, right: AnchorHit) => {
      const first = read(left.anchor.piece, grade),
        second = read(right.anchor.piece, grade);
      if (!first?.sewingMarks?.length || !second?.sewingMarks?.length) return;
      const data =
        grade === size ? runs : resolveSheetRuns({ ...card, seams: [row] }, [first, second], grade);
      return { data, first, second };
    };
    if (pair.every(({ anchor: h }) => h.notches && (h.range[0] === 0) !== (h.range[1] === 1))) {
      const corners = (grade: string) => {
        const input = atGrade(grade, ...pair);
        if (!input) return;
        const { data, first, second } = input;
        const match = data.applied.find((x) => x.seam.seamKey === row.seam_key);
        if (!match) return;
        const found = [...match.a, ...match.b];
        const x = fromCorner(data, found, first),
          y = fromCorner(data, found, second);
        if (x && y) return [x, y] as const;
      };
      const current = corners(size);
      if (!current) continue;
      const indices = sources.flatMap((s) => {
        const source = s === size ? current : corners(s);
        if (!source) return [];
        const [x, y] = source;
        return x.source &&
          y.source &&
          x.index !== undefined &&
          x.index === y.index &&
          cornerMatch(x, y, x.index)
          ? [x.index]
          : [];
      });
      if (indices.length !== 1 || !cornerMatch(...current, indices[0]!)) continue;
      for (const edge of current) register(edge.hit, edge.key, edge.fraction(indices[0]!));
      continue;
    }
    const inside = pair.find((h) => h.anchor.range[0] > 0 && h.anchor.range[1] < 1);
    const mate = pair.find((h) => h.anchor.range[0] === 0 && h.anchor.range[1] === 1);
    if (
      !inside ||
      !mate ||
      !mate.anchor.notches ||
      inside.anchor.notches !== mate.anchor.notches + 2
    )
      continue;
    const registration = (grade: string) => {
      const input = atGrade(grade, mate, inside);
      return input && matchingRange(input.data, row, input.first, input.second);
    };
    const current = registration(size);
    if (
      !current ||
      sources.filter((s) => (s === size ? current : registration(s))?.source).length !== 1
    )
      continue;
    for (const [i, t] of inside.anchor.range.entries()) register(inside, t, current.range[i]!);
  }
  // An adjoining stitch must terminate at the very same station.
  return (hit: AnchorHit) => {
    const move = (t: number) => {
      const choices = mapped.get(keyOf(hit, t));
      return choices?.size === 1 ? [...choices][0]! : t;
    };
    const [a, b] = hit.anchor.range;
    const range: [number, number] = [move(a), move(b)];
    if (range[0] >= range[1] || (a === range[0] && b === range[1])) return hit;
    return { ...hit, anchor: { ...hit.anchor, range } };
  };
}

export function sewingRun(geom: PieceGeom, hit: AnchorHit, whole: boolean) {
  const run = runById(geom, hit.run);
  if (!run) return;
  const [from, to] = whole ? [0, 1] : hit.anchor.range;
  if (!(0 <= from && from < to && to <= 1)) return;
  const pts = reverses(hit.frame) ? [...run.pts].reverse() : run.pts;
  const length = (i: number) =>
    Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
  const total = pts.reduce((sum, _, i) => (i ? sum + length(i) : sum), 0);
  const path: ShirtPoint[] = [];
  let offset = 0;
  for (let i = 1; i < pts.length; i++) {
    const step = length(i);
    const start = Math.max(0, from * total - offset);
    const end = Math.min(step, to * total - offset);
    if (end > start) {
      const [x, y] = pts[i - 1]!,
        [u, v] = pts[i]!;
      const at = (s: number) => ({ x: x + ((u - x) * s) / step, y: y + ((v - y) * s) / step });
      if (!path.length) path.push(at(start));
      path.push(at(end));
    }
    offset += step;
  }
  return path.length > 1 ? path : undefined;
}
