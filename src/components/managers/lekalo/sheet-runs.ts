import { dist, pathOf, project } from 'lib/grade-map/geom';
import { SKELETON } from 'lib/assembly-skeleton/types';
import { PATIMPORT } from 'lib/pattern-import/types';
import { translatedPath } from './sheet-patch';
import { segmentPiece } from 'lib/assembly-skeleton/geometry/segment';
import type { PieceGeom } from 'lib/assembly-skeleton/types';
import { grainRotation } from 'lib/pom/upright';
import { reverses, runById, runsOfPiece } from 'lib/seams/frame';
import { anchorOf } from 'lib/seams/anchor';
import { resolveAcrossSizes, type SizePieces } from 'lib/seams/transfer';
import { SEAMS } from 'lib/seams/types';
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
  openMarks?: readonly (readonly ShirtPoint[])[];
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
function sheetGeometry(card: LayerCard, panels: SewingPanel[]) {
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
  return { byKey, grainDeg };
}

type GradeReader = {
  sizes: readonly string[];
  read: (key: string, size: string) => SewingPanel | undefined;
};

function exactRun(piece: PieceGeom, a: EdgeAnchor, grain: number | undefined) {
  const matches = runsOfPiece(piece, SEAMS.maxChain).filter((run) => {
    if (run.notches !== a.notches || Math.round(run.lenMm * 10) / 10 !== a.lenMm) return false;
    const saved = anchorOf(piece, run, grain);
    return saved.samples.every(([x, y], i) => x === a.samples[i]![0] && y === a.samples[i]![1]);
  });
  return matches.length === 1 ? matches[0]!.id : undefined;
}

const clipped = (a: EdgeAnchor) => a.range[0] !== 0 || a.range[1] !== 1;
type NotchEnd = { hit: AnchorHit; from: number; to: number };

// For a straight, entire return next to a verified partial run, both
// corners, turn, length and share are independent of intermediate sample
// rounding. The card resolver must also choose that same edge by shape.
function straightReturn(
  piece: PieceGeom,
  a: EdgeAnchor,
  grain: number | undefined,
  anchors: EdgeAnchor[],
) {
  if (clipped(a) || a.turnDeg || a.notches) return;
  const same = (v: number[], w: number[]) => v[0] === w[0] && v[1] === w[1];
  if (
    !anchors.some(
      (b) =>
        b.piece === a.piece &&
        clipped(b) &&
        ((b.range[1] === 1 && same(b.samples[4]!, a.samples[0]!)) ||
          (b.range[0] === 0 && same(b.samples[0]!, a.samples[4]!))),
    )
  )
    return;
  // Two independently rounded endpoints and their interpolated
  // sample each carry half a unit of rounding in the stored frame.
  const straight = (points: number[][]) =>
    points.every((p, i) =>
      p.every(
        (v, k) => Math.abs(v - ((4 - i) * points[0]![k]! + i * points[4]![k]!) / 4) < 1 / 1000,
      ),
    );
  if (!straight(a.samples)) return;
  const candidates = runsOfPiece(piece, 1).filter((run) => {
    const saved = anchorOf(piece, run, grain);
    return (
      !saved.notches &&
      !saved.turnDeg &&
      straight(saved.samples) &&
      saved.lenMm === a.lenMm &&
      saved.perimShare === a.perimShare &&
      same(saved.samples[0]!, a.samples[0]!) &&
      same(saved.samples[4]!, a.samples[4]!)
    );
  });
  return candidates.length === 1 ? candidates[0]!.id : undefined;
}

// Project cut notches onto the full sewing contour first. A notch on
// another edge must never count just because it is near this one.
function notchStations(p: PieceGeom, hit: AnchorHit, panel: SewingPanel) {
  const run = runById(p, hit.run);
  const ring = pathOf(panel.contour, true);
  if (!run || !ring || run.edges.length !== 1 || !run.notches || hit.frame !== 'asis') return;
  const line = pathOf(
    run.pts.map(([x, y]) => ({ x, y })),
    false,
  );
  if (!line) return;
  const marks = panel.notches
    .flatMap((q) => {
      const nearest = project(ring, q);
      const { d, s } = project(line, q);
      return d <= nearest.d + 1e-6 && s > 0 && s < line.total ? [s / line.total] : [];
    })
    .sort((a, b) => a - b);
  if (
    marks.length !== hit.anchor.notches ||
    marks.some((t, i) => i > 0 && Math.round(t * 10000) === Math.round(marks[i - 1]! * 10000))
  )
    return;
  return marks;
}

// Only an explicitly marked composite may transfer partial edges. Every
// cut must reproduce a unique source notch at the precision of the card.
// Retain the same numbered notch in the target, including adjacent seams.
function gradePartners(
  card: LayerCard,
  row: StoredSeam,
  target: SizePieces,
  grades: GradeReader,
  marked = false,
) {
  const anchors = [...row.sideA, ...row.sideB];
  if (!anchors.length || anchors.some((a) => a.samples.length !== 5)) return;
  if (marked) {
    if (
      row.stale ||
      row.kind !== 'composite' ||
      !row.sideA.some(clipped) ||
      !row.sideB.some(clipped)
    )
      return;
  } else if (anchors.some(clipped)) return;
  const keys = [...new Set(anchors.map((a) => a.piece))];
  const choices: { origin: SizePieces; ids: string[] }[] = [];
  for (const size of grades.sizes) {
    if ((!marked && size === target.size) || (row.anchoredSize && row.anchoredSize !== size))
      continue;
    const input = keys.flatMap((key) => {
      const panel = grades.read(key, size);
      return panel?.key === key && panel.contour.length >= 3 ? [panel] : [];
    });
    if (input.length !== keys.length) continue;
    const { byKey, grainDeg } = sheetGeometry(card, input);
    const ids = anchors.map((a) => {
      const piece = byKey.get(a.piece)!,
        grain = grainDeg.get(a.piece);
      return (
        exactRun(piece, a, grain) ?? (marked ? straightReturn(piece, a, grain, anchors) : undefined)
      );
    });
    if (ids.every((id): id is string => id !== undefined)) {
      choices.push({ origin: { size, pieces: [...byKey.values()], grainDeg }, ids });
    }
  }
  if (choices.length !== 1) return;
  const { origin, ids } = choices[0]!;
  if (origin.size === target.size) return;
  const found = resolveAcrossSizes(
    [{ ...row, stale: false, anchoredSize: origin.size }],
    [origin, target],
  );
  const start = found.get(origin.size)?.applied[0],
    end = found.get(target.size)?.applied[0];
  if (
    !start ||
    !end ||
    [...start.a, ...start.b].some((h, i) => h.frame !== 'asis' || h.run !== ids[i])
  )
    return;
  const hits = [...end.a, ...end.b];
  if (
    hits.length !== anchors.length ||
    hits.some((hit) => {
      const { anchor, lenMm } = hit;
      const panel = target.pieces.find((p) => p.pieceKey === anchor.piece);
      const run = panel && runById(panel, hit.run);
      return (
        hit.how !== 'topology' ||
        hit.frame !== 'asis' ||
        run?.notches !== anchor.notches ||
        lenMm < anchor.lenMm * SEAMS.lenRatio[0] ||
        lenMm > anchor.lenMm * SEAMS.lenRatio[1]
      );
    })
  )
    return;
  const changes: NotchEnd[] = [];
  if (marked) {
    const originals = [...start.a, ...start.b];
    for (const [i, hit] of hits.entries()) {
      if (!clipped(hit.anchor)) continue;
      const key = hit.anchor.piece;
      const before = grades.read(key, origin.size),
        after = grades.read(key, target.size);
      if (!before || !after || before.key !== key || after.key !== key) return;
      const a = notchStations(
        origin.pieces.find((p) => p.pieceKey === key)!,
        originals[i]!,
        before,
      );
      const b = notchStations(target.pieces.find((p) => p.pieceKey === key)!, hit, after);
      if (!a || !b || a.length !== b.length) return;
      for (const from of hit.anchor.range) {
        if (from === 0 || from === 1) continue;
        const index = a.findIndex((t) => Math.round(t * 10000) / 10000 === from);
        if (index < 0) return;
        changes.push({ hit, from, to: b[index]! });
      }
    }
  }
  return { hits, changes };
}

export function resolveSheetRuns(
  card: LayerCard,
  panels: SewingPanel[],
  size: string,
  grades?: GradeReader,
) {
  const { byKey, grainDeg } = sheetGeometry(card, panels);
  const target = { pieces: [...byKey.values()], grainDeg, size };
  const partners = new Map<EdgeAnchor, AnchorHit>();
  const notchEnds = new Map<string, NotchEnd[]>();
  const rows = storedRows(card);
  const resolve = (input: StoredSeam[]) =>
    resolveSeamDecisions(input, target.pieces, {
      grainDeg,
      size,
      preHit: (anchor) => partners.get(anchor),
    });
  let result = resolve(rows);
  if (grades && grades.sizes.includes(size)) {
    const active = new Set(
      card.seams
        .filter((r) => !r.review && (!r.stale || r.fitting === 'verify'))
        .map((r) => r.seam_key),
    );
    const marked = new Set(
      card.seams.filter((r) => r.gradeNotchEnds && !r.review && !r.stale).map((r) => r.seam_key),
    );
    const transferable = new Set([
      ...result.applied.map((r) => r.seam.seamKey),
      ...result.stale.filter((r) => r.reason === 'geometry').map((r) => r.seam.seamKey),
    ]);
    for (const row of rows) {
      if (!marked.has(row.seamKey) || !transferable.has(row.seamKey)) continue;
      const resolved = gradePartners(card, row, target, grades, true);
      if (!resolved) continue;
      for (const hit of resolved.hits) partners.set(hit.anchor, hit);
      notchEnds.set(row.seamKey, resolved.changes);
    }
    for (const { seam, reason } of result.stale) {
      if (reason !== 'geometry' || !active.has(seam.seamKey)) continue;
      const resolved = gradePartners(card, seam, target, grades);
      for (const hit of resolved?.hits ?? []) partners.set(hit.anchor, hit);
    }
    if (partners.size) result = resolve(rows);
  }
  // The server record stays stale. Only a locally approved row that
  // passed both sides, ties, notches and length drift in this size
  // may be rechecked for this fitting. Never reuse another size's verdict.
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
  return { ...result, byKey, grainDeg, verified, notchEnds };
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

// Reuse a distance inside an unchanged part of a graded edge only
// when the pattern supplies an independent end for the entire section.
// An internal line is a reference, never a new notch or stitch.
function fixedSection(geom: PieceGeom, hit: AnchorHit, panel: SewingPanel) {
  const [a, b] = hit.anchor.range;
  if (hit.anchor.notches || (a === 0) === (b === 1)) return;
  const points = sewingRun(geom, hit, true);
  const path = points && pathOf(points, false);
  if (!path) return;
  const ends = panel.openMarks
    ?.flatMap((line) => (line.length > 1 ? [line[0]!, line.at(-1)!] : []))
    .map((p) => project(path, p))
    .filter((p) => p.d <= 0.001 && p.s > 0.001 && path.total - p.s > 0.001);
  if (ends?.length !== 1) return;
  const at = ends[0]!.s / path.total;
  const range: [number, number] = a === 0 ? [0, at] : [at, 1];
  const section = sewingRun(geom, { ...hit, anchor: { ...hit.anchor, range } }, false);
  const line = section && pathOf(section, false);
  if (!line) return;
  return { line, total: path.total, length: (b - a) * path.total, start: a === 0 };
}

function sameSection(
  source: NonNullable<ReturnType<typeof fixedSection>>,
  target: NonNullable<ReturnType<typeof fixedSection>>,
) {
  if (
    source.start !== target.start ||
    source.length >= source.line.total ||
    source.length >= target.line.total ||
    !translatedPath(source.line, target.line, false, 0.001)
  )
    return;
  const station = source.length / target.total;
  return target.start ? station : 1 - station;
}

function unchangedJoin(
  runs: Runs,
  card: LayerCard,
  row: Row,
  hits: AnchorHit[],
  grades: GradeReader,
  size: string,
  adjust: (hit: AnchorHit) => AnchorHit,
) {
  const key = row.preserveSectionOn;
  const hit = hits.find((h) => h.anchor.piece === key);
  if (
    !key ||
    !hit ||
    hits.some((h) => h.frame !== 'asis') ||
    adjust(hit) !== hit ||
    new Set(hits.map((h) => h.anchor.piece)).size !== hits.length
  )
    return;
  const panel = grades.read(key, size);
  const section = panel && fixedSection(runs.byKey.get(key)!, hit, panel);
  if (!section) return;
  const choices = grades.sizes.flatMap((grade) => {
    if (row.anchored_size && grade !== row.anchored_size) return [];
    const panels = hits.map((h) => grades.read(h.anchor.piece, grade));
    if (
      !panels.every(
        (p, i): p is SewingPanel => p?.key === hits[i]!.anchor.piece && p.contour.length >= 3,
      )
    )
      return [];
    const data = resolveSheetRuns({ ...card, seams: [row] }, panels, grade);
    const match = data.applied[0];
    if (!match) return [];
    const pair = [...match.a, ...match.b];
    if (
      pair.length !== hits.length ||
      pair.some(
        (h, i) =>
          h.frame !== 'asis' ||
          h.run !== hits[i]!.run ||
          h.anchor.samples.length !== 5 ||
          exactRun(data.byKey.get(h.anchor.piece)!, h.anchor, data.grainDeg.get(h.anchor.piece)) !==
            h.run,
      )
    )
      return [];
    return [{ grade, panels, data, pair }];
  });
  const origin = choices[0];
  if (!origin || choices.length !== 1 || origin.grade === size) return;
  const { panels, data, pair } = origin;
  const i = hits.indexOf(hit);
  const source = fixedSection(data.byKey.get(key)!, pair[i]!, panels[i]!);
  const to = source && sameSection(source, section);
  if (to === undefined) return;

  // Check all the other spans too, including a junction already
  // registered against a notch by an adjacent seam.
  for (const [j, mate] of hits.entries()) {
    if (j === i) continue;
    const piece = mate.anchor.piece;
    const target = adjust(mate);
    let initial = pair[j]!;
    if (target !== mate) {
      const c = fromCorner(data, pair, panels[j]!);
      if (c?.index === undefined) return;
      const t = c.fraction(c.index);
      const range: [number, number] = c.start ? [0, t] : [t, 1];
      initial = { ...initial, anchor: { ...initial.anchor, range } };
    }
    const before = sewingRun(data.byKey.get(piece)!, initial, false);
    const after = sewingRun(runs.byKey.get(piece)!, target, false);
    const left = before && pathOf(before, false),
      right = after && pathOf(after, false);
    if (!left || !right || !translatedPath(left, right, false, 0.001)) return;
    const now = grades.read(piece, size);
    if (!now) return;
    const marks = (p: SewingPanel, path: NonNullable<typeof left>) =>
      (p.sewingMarks ?? [])
        .map((q) => project(path, q))
        .filter((q) => q.d <= 0.001)
        .map((q) => q.s)
        .sort((a, b) => a - b);
    const old = marks(panels[j]!, left),
      current = marks(now, right);
    if (old.length !== current.length || old.some((s, k) => Math.abs(s - current[k]!) > 0.001))
      return;
  }
  return { hit, from: hit.anchor.range[section.start ? 1 : 0], to };
}

type ReturnEdge = { hit: AnchorHit; openingAtStart: boolean };
export type PocketReturn = {
  source: string[];
  shell: [ReturnEdge, ReturnEdge];
  walls: [ReturnEdge, ReturnEdge];
};

// Follow each opening to the end of its own pocket wall. The two
// remainders can be different. The corner must be a physical endpoint
// of the seam closing the walls, in the same operation as this join.
// Never use a shorter side as the length target for the longer one.
function pocketContinuations(
  runs: Runs,
  card: LayerCard,
  rows: Map<string, Row>,
  adjust: (hit: AnchorHit) => AnchorHit,
  returns: PocketReturn[],
) {
  const changes = new Map<AnchorHit, AnchorHit>();
  const active = runs.applied.filter((s) => rows.has(s.seam.seamKey));
  const steps = new Map<string, number>();
  for (const op of card.operations)
    for (const key of op.seamKeys ?? []) steps.set(key, steps.has(key) ? NaN : op.operationNumber);
  const full = (hit: AnchorHit) => sewingRun(runs.byKey.get(hit.anchor.piece)!, hit, true);
  function beyond(side: AnchorHit, walls: AnchorHit[], step: number) {
    if (side.frame !== 'asis' || adjust(side) !== side) return;
    const choices = active.flatMap((s) => {
      if (!((steps.get(s.seam.seamKey) ?? Infinity) < step)) return [];
      const hosts = [...s.a, ...s.b].filter((h) => h.run === side.run);
      if (hosts.length !== 1 || hosts[0]!.frame !== 'asis') return [];
      const host = hosts[0]!;
      const other = s.a.includes(host) ? s.b : s.a;
      if (other.length !== 1 || other[0]!.frame !== 'asis') return [];
      const wall = adjust(other[0]!);
      const edge = walls.find((w) => w.anchor.piece === wall.anchor.piece && w.run !== wall.run);
      if (!edge || edge.frame !== 'asis') return [];
      const [x, y] = adjust(host).anchor.range,
        [a, b] = wall.anchor.range;
      if ((x === 0) === (y === 1) || (a === 0) === (b === 1)) return [];
      const close = full(edge),
        opening = full(wall);
      if (!close || !opening) return [];
      const corner = a ? opening[0]! : opening.at(-1)!;
      const ends = [close[0]!, close.at(-1)!].map((p) => dist(p, corner) < 1e-4);
      if (ends[0] === ends[1]) return [];
      const free = (a || 1 - b) * wall.lenMm;
      const t = free / side.lenMm;
      const range: [number, number] = x ? [0, x - t] : [y + t, 1];
      if (
        range[0] < 0 ||
        range[0] >= range[1] ||
        range[1] > 1 ||
        !range.every((v, i) => Math.abs(v - side.anchor.range[i]!) <= SKELETON.lenRel)
      )
        return [];
      // Keep both ends on their own sewing lines. The free ends of
      // the walls share a corner with the existing curved seam.
      const interval = (hit: AnchorHit, from: number, to: number): ReturnEdge => ({
        hit: { ...hit, anchor: { ...hit.anchor, range: [Math.min(from, to), Math.max(from, to)] } },
        openingAtStart: from < to,
      });
      return [
        {
          edge,
          free,
          start: ends[0],
          hit: { ...side, anchor: { ...side.anchor, range } },
          source: s.seam.seamKey,
          shell: interval(side, x || y, x ? range[1] : range[0]),
          wall: interval(wall, a || b, a ? 0 : 1),
        },
      ];
    });
    if (choices.length === 1) return choices[0];
  }
  for (const { seam, a, b } of active) {
    const key = rows.get(seam.seamKey)?.afterPocket;
    if (!key || seam.kind !== 'partial' || a.length !== 1 || b.length !== 1) continue;
    const step = steps.get(key);
    if (step === undefined || step !== steps.get(seam.seamKey)) continue;
    const bag = active.find((s) => s.seam.seamKey === key);
    if (bag?.seam.kind !== 'edge' || bag.a.length !== 1 || bag.b.length !== 1) continue;
    const walls = [...bag.a, ...bag.b];
    if (new Set([...a, ...b, ...walls].map((h) => h.anchor.piece)).size !== 4) continue;
    const left = beyond(a[0]!, walls, step),
      right = beyond(b[0]!, walls, step);
    if (
      !left ||
      !right ||
      left.edge === right.edge ||
      left.start !== right.start ||
      Math.abs(left.free - right.free) > PATIMPORT.snapMm
    )
      continue;
    changes.set(a[0]!, left.hit);
    changes.set(b[0]!, right.hit);
    const close = rows.get(seam.seamKey)?.closeBelow;
    if (
      !close ||
      close.shell === close.walls ||
      steps.get(close.shell) !== step ||
      steps.get(close.walls) !== step ||
      left.source === right.source
    )
      continue;
    const source = [seam.seamKey, key, left.source, right.source];
    const occupied = ({ hit }: ReturnEdge) =>
      active.some(
        (s) =>
          s.seam.seamKey !== seam.seamKey &&
          [...s.a, ...s.b].some((h) => {
            if (h.run !== hit.run || h.anchor.piece !== hit.anchor.piece) return false;
            const [u, v] = adjust(h).anchor.range,
              [from, to] = hit.anchor.range;
            return h.frame !== hit.frame || Math.min(v, to) - Math.max(u, from) > 1e-9;
          }),
      );
    if (![left.shell, right.shell, left.wall, right.wall].some(occupied))
      returns.push({ source, shell: [left.shell, right.shell], walls: [left.wall, right.wall] });
  }
  return changes;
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
  returns: PocketReturn[] = [],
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
    for (const end of runs.notchEnds.get(seam.seamKey) ?? []) register(end.hit, end.from, end.to);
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
  const adjust = (hit: AnchorHit) => {
    const move = (t: number) => {
      const choices = mapped.get(keyOf(hit, t));
      return choices?.size === 1 ? [...choices][0]! : t;
    };
    const [a, b] = hit.anchor.range;
    const range: [number, number] = [move(a), move(b)];
    if (range[0] >= range[1] || (a === range[0] && b === range[1])) return hit;
    return { ...hit, anchor: { ...hit.anchor, range } };
  };
  const fixed = runs.applied.flatMap(({ seam, a, b }) => {
    const row = rows.get(seam.seamKey);
    if (!row?.preserveSectionOn || row.kind !== 'composite') return [];
    const span = unchangedJoin(runs, card, row, [...a, ...b], { sizes, read }, size, adjust);
    return span ? [span] : [];
  });
  for (const { hit, from, to } of fixed) register(hit, from, to);
  const continuations = pocketContinuations(runs, card, rows, adjust, returns);
  return (hit: AnchorHit) => continuations.get(hit) ?? adjust(hit);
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
