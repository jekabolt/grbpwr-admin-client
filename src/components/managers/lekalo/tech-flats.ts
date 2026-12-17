import { assembledShirtFlats } from './pattern-flats';
import type { ShirtProjectState } from './export-project';
import { ShapeUtils, Vector2 } from 'three';
import { distanceToPolyline } from 'lib/grade-map/geom';
import { signedArea, simplify } from 'lib/pattern-import/write/geom';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { unfoldShirtForFitting } from './cut-on-fold';
import { shirtGeneratedCut, shirtSeamDisplaySides, shirtStitchingContour } from './sewing';
import { seamFinishPresets, type SeamFinish } from './seam-finish';
import {
  authoredFlatStitch, edgeFlatStitch, flatStitchKey, flatStitchNotation,
  otherThreadwork, plainFlatStitch, type FlatStitch, type FlatStitchInk,
} from './flat-stitch-notation';
import type { ShirtClothFrame, ShirtPlacement } from './simulation';

type Point3 = readonly [x: number, y: number, z: number];
type Triangle = readonly [Point3, Point3, Point3];
type Segment = readonly [Point3, Point3];
type StitchRun = Readonly<{ segments: readonly Segment[]; stitch: FlatStitch }>;
type FinishNote = Readonly<{ number: number; seam: string; finish: string }>;
type FinishMark = Readonly<{ number: number; at: ShirtPoint }>;
type Surface = {
  panels: { triangles: Triangle[] }[];
  stitches: StitchRun[];
  sewnSeams: readonly (readonly Segment[])[];
  finishes: { note: FinishNote; stations: Point3[] }[];
  buttons: NonNullable<ShirtClothFrame['buttons']>;
};

export type FlatConstruction = 'Hem fold' | 'Front overlap' | 'Placket underlap' | 'Back pleat' | 'Pleat return' | 'Collar roll' | 'Collar stand' | 'Dart fold';

export type FlatPath = Readonly<{
  kind: 'outline' | 'seam' | 'stitch' | 'hardware' | 'construction' | 'interior';
  points: readonly ShirtPoint[];
  stitch?: FlatStitch;
  construction?: FlatConstruction;
}>;
export type ShirtFlats = Readonly<{
  source: 'pattern' | 'drape' | 'placement';
  fitAssisted?: boolean;
  width: number;
  height: number;
  front: readonly FlatPath[];
  back: readonly FlatPath[];
  finishNotes: readonly FinishNote[];
  constructionIssues?: readonly string[];
  finishMarks: Readonly<Record<'front' | 'back', readonly FinishMark[]>>;
}>;

const resolution = 640;
const border = 8;
const pointAt = (values: Float32Array, i: number): Point3 => [values[i]!, values[i + 1]!, values[i + 2]!];
const length = (a: ShirtPoint, b: ShirtPoint) => Math.hypot(a.x - b.x, a.y - b.y);
const finitePoint = (point: Point3) => point.every(Number.isFinite);

const stitchFinishNotes = new Set<SeamFinish['kind']>([
  'overlocked', 'plain-open-overlocked', 'safety-four', 'safety-five', 'flatlock', 'butted-zigzag',
]);

function finishNotes(fixture: ShirtFixture, stations: (seam: ShirtFixture['seams'][number]) => Point3[]) {
  return fixture.seams.filter(({ finish }) => finish && stitchFinishNotes.has(finish.kind))
    .map((seam, i) => ({
      note: { number: i + 1, seam: seam.name, finish: seamFinishPresets[seam.finish!.kind].label },
      stations: stations(seam),
    }));
}

function middleStations<T>(stations: readonly T[], max = 24): T[] {
  return stations.slice(
    Math.max(0, Math.floor((stations.length - max) / 2)),
    Math.min(stations.length, Math.ceil((stations.length + max) / 2)),
  );
}

function fittedSurface(fixture: ShirtFixture, frame: ShirtClothFrame): Surface {
  const panelByPiece = new Map<string, { triangles: Triangle[] }>();
  for (const [index, range] of frame.ranges.entries()) {
    const { triangleOffset, triangleCount } = range;
    if (!Number.isInteger(triangleOffset) || !Number.isInteger(triangleCount) || triangleOffset < 0 ||
        triangleCount <= 0 || (triangleOffset + triangleCount) * 9 > frame.positionsM.length) continue;
    const key = range.patternPieceId ?? range.sourcePiece?.pieceId ?? String(index);
    const panel = panelByPiece.get(key) ?? { triangles: [] };
    for (let i = triangleOffset * 9; i < (triangleOffset + triangleCount) * 9; i += 9) {
      const corners = [pointAt(frame.positionsM, i), pointAt(frame.positionsM, i + 3), pointAt(frame.positionsM, i + 6)] as const;
      if (corners.every(finitePoint)) panel.triangles.push(corners);
    }
    panelByPiece.set(key, panel);
  }
  const stitches: StitchRun[] = [];
  const thread = frame.threadSegmentsM;
  if (thread) {
    const count = Math.floor(thread.length / 6);
    function addRun(from: number, to: number, stitch: FlatStitch) {
      const segments: Segment[] = [];
      for (let i = from; i < to; i++) {
        const a = pointAt(thread!, i * 6), b = pointAt(thread!, i * 6 + 3);
        if (finitePoint(a) && finitePoint(b)) segments.push([a, b]);
      }
      if (segments.length) stitches.push({ stitch, segments });
    }
    let previous = 0;
    for (const { segmentOffset, segmentCount, stitch } of frame.threadStitches ?? []) {
      const end = segmentOffset + segmentCount;
      if (segmentOffset < previous || segmentCount <= 0 || end > count) continue;
      addRun(previous, segmentOffset, plainFlatStitch);
      addRun(segmentOffset, end, stitch);
      previous = end;
    }
    addRun(previous, count, previous ? otherThreadwork : plainFlatStitch);
  }
  const byOperation = new Map<number, Segment[]>();
  for (const { id, operationNumber } of fixture.seams) {
    if (id.startsWith('layer:')) continue;
    const pairs = frame.seamPairsForOperation(operationNumber);
    const stations: Segment[] = [];
    for (let i = 0; i + 5 < pairs.length; i += 6) {
      const first = pointAt(pairs, i), second = pointAt(pairs, i + 3);
      if (finitePoint(first) && finitePoint(second)) stations.push([first, second]);
    }
    byOperation.set(operationNumber, stations);
  }
  const sewnSeams = [...byOperation.values()].filter((stations) => stations.length > 1);
  const finishes = finishNotes(fixture, ({ operationNumber }) => middleStations(byOperation.get(operationNumber) ?? []).flat());
  const panels = [...panelByPiece.values()].filter(({ triangles }) => triangles.length > 0);
  return { panels, stitches, sewnSeams, finishes, buttons: frame.buttons ?? [] };
}

function placedPoint({ x, y }: ShirtPoint, placement: ShirtPlacement): Point3 {
  const { sourceOriginM: origin, rotationRowMajor: r, translationM: t } = placement;
  const u = x * 0.001 - origin[0], v = y * 0.001 - origin[1], w = -origin[2];
  if (Math.abs(r[8]) < 0.09) {
    // Pre-fit panels can face the side of the form. Show their shape at the arranged center
    // so a sleeve or collar does not disappear from the placement preview.
    const vertical = Math.hypot(r[1], r[4]);
    const ux = vertical > 0.1 ? r[4] / vertical : 1;
    const uy = vertical > 0.1 ? -r[1] / vertical : 0;
    return [t[0] + ux * u - uy * v, t[1] + uy * u + ux * v, t[2]];
  }
  return [
    t[0] + r[0] * u + r[1] * v + r[2] * w,
    t[1] + r[3] * u + r[4] * v + r[5] * w,
    t[2] + r[6] * u + r[7] * v + r[8] * w,
  ];
}

function placedSurface(fixture: ShirtFixture, placements: readonly ShirtPlacement[]): Surface {
  // Use the same mirrored half as fitting when the pattern is cut on the fold.
  let geometry = fixture;
  try { geometry = unfoldShirtForFitting(fixture); } catch { /* An incomplete fold still has a visible pattern. */ }
  const byId = new Map(placements.map((placed) => [placed.pieceId, placed]));
  const stitches: StitchRun[] = [];
  const panels = geometry.pieces.flatMap((piece) => {
    const id = piece.pieceId;
    const placement = byId.get(id);
    if (!placement) return [];
    const edgeStrokes = geometry.authoredEdgeStitches?.get(id) ?? [];
    const treatedCut = edgeStrokes.length ? shirtGeneratedCut(geometry, id) : undefined;
    const ring = treatedCut ?? shirtStitchingContour(geometry, id) ??
      piece.contours[0].vertices.map(({ pointMm }) => pointMm);
    const outline = ring.map(({ x, y }) => new Vector2(x, y));
    const holes = geometry.tableProjection.pieces.find(({ pieceId }) => pieceId === id)?.contours
      .filter(({ role, closed }) => closed && role === 'hole')
      .map(({ vertices }) => vertices.map(({ pointMm: { x, y } }) => new Vector2(x, y))) ?? [];
    const topology = ShapeUtils.triangulateShape(outline, holes);
    const world = [...outline, ...holes.flat()].map((point) => placedPoint(point, placement));
    const triangles = topology.map(([a, b, c]) => [world[a]!, world[b]!, world[c]!] as const)
      .filter((triangle) => triangle.every(finitePoint));
    if (!triangles.length) return [];
    const lines = [
      ...(geometry.authoredTopstitches ?? []).filter(({ pieceId }) => pieceId === id)
        .map(({ points, finish }) => ({ points, stitch: authoredFlatStitch(finish) })),
      ...edgeStrokes.map(({ points, kind }) => ({ points, stitch: edgeFlatStitch(kind) })),
    ];
    for (const { points, stitch } of lines) {
      const segments = points.slice(1).map((b, i) =>
        [placedPoint(points[i]!, placement), placedPoint(b, placement)] as const);
      if (segments.length) stitches.push({ segments, stitch });
    }
    return [{ triangles }];
  });
  const finishes = finishNotes(geometry, (seam) => shirtSeamDisplaySides(geometry, seam).flat(1)
    .flatMap(({ pieceId, samples }) => {
      const placement = byId.get(pieceId);
      return placement ? middleStations(samples).map((point) => placedPoint(point, placement)) : [];
    }));
  return { panels, stitches, sewnSeams: [], finishes, buttons: [] };
}

function drawingBounds({ panels }: Surface) {
  let left = Infinity, bottom = Infinity, right = -Infinity, top = -Infinity;
  for (const { triangles } of panels) {
    for (const triangle of triangles) {
      for (const [x, y] of triangle) {
        left = Math.min(left, x); right = Math.max(right, x);
        bottom = Math.min(bottom, y); top = Math.max(top, y);
      }
    }
  }
  if (!(right - left > 0.001 && top - bottom > 0.001)) return;
  const scale = resolution / Math.max(right - left, top - bottom);
  return {
    left, right, top, scale,
    width: Math.ceil((right - left) * scale) + border * 2,
    height: Math.ceil((top - bottom) * scale) + border * 2,
  };
}

type Projection = (point: Point3) => { x: number; y: number; depth: number };
type Raster = { width: number; height: number; depth: Float32Array; owners: Int32Array };

function rasterize(panels: Surface['panels'], width: number, height: number, project: Projection): Raster {
  const depth = new Float32Array(width * height).fill(-Infinity);
  const owners = new Int32Array(width * height);
  for (const [index, { triangles }] of panels.entries()) {
    for (const triangle of triangles) {
      const [a, b, c] = triangle.map(project) as [ReturnType<Projection>, ReturnType<Projection>, ReturnType<Projection>];
      const area = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
      if (Math.abs(area) < 1e-6) continue;
      const left = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x)));
      const right = Math.min(width - 1, Math.floor(Math.max(a.x, b.x, c.x)));
      const top = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y)));
      const bottom = Math.min(height - 1, Math.floor(Math.max(a.y, b.y, c.y)));
      for (let y = top; y <= bottom; y++) {
        for (let x = left; x <= right; x++) {
          const u = ((b.y - c.y) * (x + 0.5 - c.x) + (c.x - b.x) * (y + 0.5 - c.y)) / area;
          const v = ((c.y - a.y) * (x + 0.5 - c.x) + (a.x - c.x) * (y + 0.5 - c.y)) / area;
          const w = 1 - u - v;
          if (Math.min(u, v, w) < -1e-6) continue;
          const z = a.depth * u + b.depth * v + c.depth * w;
          const cell = y * width + x;
          if (z > depth[cell]!) {
            depth[cell] = z;
            owners[cell] = index + 1;
          }
        }
      }
    }
  }
  return { width, height, depth, owners };
}

function drawingOwners({ width, height, owners }: Raster) {
  const labels = owners.slice();
  const visited = new Uint8Array(labels.length);
  const stack: number[] = [];
  const holeThreshold = Math.max(12, Math.round(width * height * 0.0008));
  for (let start = 0; start < labels.length; start++) {
    if (owners[start] || visited[start]) continue;
    const rim = new Map<number, number>();
    const cells: number[] = [];
    let area = 0;
    let exterior = false;
    stack.push(start);
    visited[start] = 1;
    while (stack.length) {
      const current = stack.pop()!;
      area++;
      if (area <= holeThreshold) cells.push(current);
      const x = current % width, y = Math.floor(current / width);
      exterior ||= x === 0 || y === 0 || x === width - 1 || y === height - 1;
      for (const neighbor of [
        x > 0 ? current - 1 : -1, x < width - 1 ? current + 1 : -1,
        y > 0 ? current - width : -1, y < height - 1 ? current + width : -1,
      ]) {
        if (neighbor < 0 || visited[neighbor]) continue;
        const panel = owners[neighbor]!;
        if (panel) {
          if (area <= holeThreshold) rim.set(panel, (rim.get(panel) ?? 0) + 1);
        } else {
          visited[neighbor] = 1;
          stack.push(neighbor);
        }
      }
    }
    if (exterior || area > holeThreshold) continue;
    const panel = [...rim].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (panel) for (const cell of cells) labels[cell] = panel;
  }
  return labels;
}

function trace(raster: Raster): FlatPath[] {
  const { width, height } = raster;
  const owners = drawingOwners(raster);
  const stride = width + 1;
  const outline = new Map<number, Set<number>>();
  const seam = new Map<number, Set<number>>();
  function connect(a: number, b: number, first: number, next: number) {
    if (first === next) return;
    const graph = first && next ? seam : outline;
    const add = (from: number, to: number) => {
      const edges = graph.get(from);
      if (edges) edges.add(to);
      else graph.set(from, new Set([to]));
    };
    add(a, b);
    add(b, a);
  }
  // The border is outside the projected garment. Transitions between visible piece IDs
  // form construction lines; transitions to the empty background form the silhouette.
  for (let y = 1; y < height; y++) {
    for (let x = 1; x < width; x++) {
      const grid = y * stride + x;
      const at = y * width + x;
      connect(grid, grid + stride, owners[at - 1]!, owners[at]!);
      connect(grid, grid + 1, owners[at - width]!, owners[at]!);
    }
  }
  function paths(graph: Map<number, Set<number>>, kind: 'outline' | 'seam'): FlatPath[] {
    const result: FlatPath[] = [];
    const junctions = new Set([...graph].filter(([, links]) => links.size !== 2).map(([id]) => id));
    function walk(start: number, next: number) {
      const chain = [start];
      let previous = start;
      let current: number | undefined = next;
      while (current !== undefined) {
        graph.get(previous)?.delete(current);
        const links: Set<number> = graph.get(current)!;
        links.delete(previous);
        chain.push(current);
        if (current === start || junctions.has(current)) break;
        previous = current;
        current = links.values().next().value;
      }
      const minimum = kind === 'outline' ? 12 : 24;
      if (chain.length < minimum) return;
      const closed = chain[0] === chain.at(-1);
      const points = simplify(chain.map((key) => ({ x: key % stride, y: Math.floor(key / stride) })), closed, 1.55);
      if (closed) {
        if (points.length < 3 || Math.abs(signedArea(points)) < (kind === 'outline' ? 36 : 105)) return;
        points.push(points[0]!);
      }
      const span = points.slice(1).reduce((sum, point, i) => sum + length(point, points[i]!), 0);
      if (span >= minimum * 0.65) result.push({ kind, points });
    }
    for (const start of junctions) {
      for (const next of graph.get(start)!) walk(start, next);
    }
    for (const [start, links] of graph) {
      for (const next of links) walk(start, next);
    }
    return result;
  }
  return [...paths(outline, 'outline'), ...paths(seam, 'seam')];
}

function visibleLines(surface: Surface, raster: Raster, project: Projection, scale: number, back: boolean) {
  function visible({ x, y, depth }: ReturnType<Projection>, toleranceM: number) {
    const col = Math.floor(x), row = Math.floor(y);
    if (col < 0 || row < 0 || col >= raster.width || row >= raster.height) return false;
    const at = row * raster.width + col;
    return raster.owners[at] !== 0 && depth >= raster.depth[at]! - toleranceM;
  }
  const joined: FlatPath[] = [];
  for (const seam of surface.sewnSeams) {
    let run: ShirtPoint[] = [];
    function flush() {
      if (run.length > 1 && run.slice(1).reduce((sum, p, i) => sum + length(run[i]!, p), 0) >= 17)
        joined.push({ kind: 'seam', points: simplify(run, false, 1.35) });
      run = [];
    }
    for (const [first, second] of seam) {
      const a = project(first), b = project(second);
      const nearest = a.depth >= b.depth ? a : b;
      const far = nearest === a ? b : a;
      const at = visible(nearest, 0.006) ? nearest : visible(far, 0.006) ? far : undefined;
      if (!at || (run.length && length(run.at(-1)!, at) > 31)) flush();
      if (at) run.push(at);
    }
    flush();
  }
  const paths: FlatPath[] = [];
  for (const { segments, stitch } of surface.stitches) {
    let points: ShirtPoint[] = [];
    const minimum = stitch.kind === 'bartack' ? 0.18 : 0.55;
    function flush() {
      if (points.length > 1) paths.push({ kind: 'stitch', stitch, points });
      points = [];
    }
    for (const [a, b] of segments) {
      const first = project(a), last = project(b);
      const span = length(first, last);
      if (!Number.isFinite(span) || span < minimum) continue;
      if (points.length && length(points.at(-1)!, first) > 0.03) flush();
      const steps = Math.min(256, Math.ceil(span / 1.8));
      let start: ShirtPoint | undefined;
      let previous: ShirtPoint | undefined;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const p = {
          x: first.x + (last.x - first.x) * t,
          y: first.y + (last.y - first.y) * t,
          depth: first.depth + (last.depth - first.depth) * t,
        };
        if (visible(p, 0.0025)) {
          start ??= p;
          previous = p;
        } else {
          append();
          flush();
          start = undefined;
        }
      }
      append();
      function append() {
        if (!start || !previous || length(start, previous) < minimum) return;
        if (!points.length) points.push(start);
        points.push(previous);
      }
    }
    flush();
  }
  for (const button of surface.buttons) {
    const center = project(button.positionM);
    const radius = button.radiusM * scale;
    const facing = (back ? -1 : 1) * button.normal[2];
    if (!Number.isFinite(radius) || radius < 0.5 || facing < 0.15 || !visible(center, 0.0025)) continue;
    const points = Array.from({ length: 17 }, (_, i) => {
      const angle = Math.PI * i / 8;
      return { x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) };
    });
    paths.push({ kind: 'hardware', points });
  }
  const marks: FinishMark[] = [];
  for (const { note, stations } of surface.finishes) {
    const projected = stations.map(project);
    const ordered = [...projected.slice(Math.floor(projected.length / 2)),
      ...projected.slice(0, Math.floor(projected.length / 2)).reverse()];
    const at = ordered.find((p) => visible(p, 0.004) && marks.every((mark) => length(mark.at, p) > 24));
    if (at) marks.push({ number: note.number, at });
  }
  return { paths, marks, joined };
}

function fromSurface(surface: Surface, source: ShirtFlats['source']): ShirtFlats | undefined {
  const bounds = drawingBounds(surface);
  if (!bounds) return;
  const { left, right, top, width, height, scale } = bounds;
  function view(back: boolean) {
    const project: Projection = ([x, y, z]) => ({
      x: (back ? right - x : x - left) * scale + border,
      y: (top - y) * scale + border,
      depth: back ? -z : z,
    });
    const grid = rasterize(surface.panels, width, height, project);
    const { paths, marks, joined } = visibleLines(surface, grid, project, scale, back);
    const traced = trace(grid).filter(({ kind, points }) => {
      if (kind === 'outline' || !joined.length) return true;
      // Preserve long visible boundaries such as a placket, but suppress overlaps close
      // to a sewn seam and the little creases visible between cloth layers.
      if (length(points[0]!, points.at(-1)!) < 56) return false;
      const nearSeam = points.filter((point) =>
        joined.some((seam) => distanceToPolyline(point, seam.points, false) < 6));
      return nearSeam.length * 2 < points.length;
    });
    return { paths: [...traced, ...joined, ...paths], marks };
  }
  const front = view(false), back = view(true);
  if (!front.paths.some(({ kind }) => kind === 'outline') || !back.paths.some(({ kind }) => kind === 'outline')) return;
  return {
    source, width, height, front: front.paths, back: back.paths,
    finishNotes: surface.finishes.map(({ note }) => note),
    finishMarks: { front: front.marks, back: back.marks },
  };
}

export function shirtTechFlats(fixture: ShirtFixture, placements: readonly ShirtPlacement[], frame?: ShirtClothFrame) {
  return (frame?.isCurrent() ? fromSurface(fittedSurface(fixture, frame), 'drape') : undefined) ??
    fromSurface(placedSurface(fixture, placements), 'placement');
}

export const flatLayoutUnavailable = 'A front and back layout is unavailable for this sewing setup.';

export function techPackFlats(fixture: ShirtFixture, project: ShirtProjectState, frame?: ShirtClothFrame) {
  return assembledShirtFlats(fixture, project.shirtReference, frame) ??
    (!fixture.seams.length ? shirtTechFlats(fixture, project.placements) : undefined);
}

export function flatPathData(points: readonly ShirtPoint[]) {
  return points.map(({ x, y }, i) => (i ? 'L' : 'M') + x.toFixed(2) + ' ' + y.toFixed(2)).join('');
}

export const flatDrawingInk = {
  outline: { color: '#181818', width: 2.8 },
  seam: { color: '#303030', width: 1.7 },
  stitch: { color: '#5a5a5a', width: 1.15 },
  hardware: { color: '#181818', width: 1.4 },
  construction: { color: '#252525', width: 1.85 },
  interior: { color: '#f1f1f1', width: 0 },
} as const;

export function flatDrawingStyle(
  path: Pick<FlatPath, 'kind' | 'stitch' | 'construction'>, source: ShirtFlats['source'],
): FlatStitchInk {
  if (path.construction === 'Hem fold') return { ...flatDrawingInk.construction, dash: [8, 3] };
  if (path.construction === 'Back pleat') return { color: '#414141', width: 1.85, dash: [9, 3, 1, 3] };
  if (path.construction === 'Pleat return') return { color: '#626262', width: 1.6, dash: [2, 4] };
  if (path.construction === 'Placket underlap') return { color: '#525252', width: 1.15, dash: undefined };
  if (path.construction === 'Collar stand') return { color: '#414141', width: 1.55, dash: undefined };
  if (path.kind !== 'stitch') return { ...flatDrawingInk[path.kind], dash: undefined };
  const { width, dash } = flatStitchNotation[path.stitch?.kind ?? 'stitch-line'];
  return { color: flatDrawingInk.stitch.color, width, dash: source !== 'drape' ? dash : undefined };
}

export function flatStitchLegend(flats: ShirtFlats) {
  const found = new Map<string, FlatStitch>();
  for (const { stitch } of [...flats.front, ...flats.back]) {
    if (stitch) found.set(flatStitchKey(stitch), stitch);
  }
  return [...found.values()].sort((a, b) => a.label.localeCompare(b.label));
}

export const flatFinishRadius = 15;

export function flatFinishCenter({ at }: FinishMark, { width, height }: ShirtFlats) {
  const margin = flatFinishRadius + 2;
  return {
    x: Math.max(margin, Math.min(width - margin, at.x)),
    y: Math.max(margin, Math.min(height - margin, at.y)),
  };
}

export function flatSourceLabel(source: ShirtFlats['source']) {
  if (source === 'pattern') return 'From patterns and sewing';
  return source === 'drape' ? 'From the fitted garment' : 'Placement preview · pieces before fitting';
}

export function flatCaption(flats: ShirtFlats) {
  return flats.fitAssisted ? 'From patterns and sewing · 3D proportions' : flatSourceLabel(flats.source);
}

export function flatPaths(paths: readonly FlatPath[], stitches: boolean) {
  return stitches ? paths : paths.filter(({ kind }) => kind !== 'stitch');
}

function escapeXml(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

export function shirtFlatsSvg(flats: ShirtFlats, stitches: boolean) {
  const gap = 48;
  const drawingWidth = 2 * flats.width + gap;
  const width = Math.max(460, drawingWidth);
  let y = flats.height + 62;
  const drawPath = (points: readonly ShirtPoint[], ink: ReturnType<typeof flatDrawingStyle>, attributes = '') =>
    `<path${attributes} d="${flatPathData(points)}" stroke="${ink.color}" stroke-width="${ink.width}"${ink.dash ? ` stroke-dasharray="${ink.dash.join(' ')}"` : ''}/>`;
  const drawings = (['front', 'back'] as const).map((view, index) => {
    const paths = flatPaths(flats[view], stitches).map((path) => {
      const typed = path.stitch ? ` data-stitch="${escapeXml(path.stitch.label)}"` : '';
      const construction = path.construction ? ` data-construction="${path.construction}"` : '';
      const ink = flatDrawingStyle(path, flats.source);
      const shading = path.kind === 'interior' ? ` fill="${ink.color}"` : '';
      return drawPath(path.points, ink, ` data-line="${path.kind}"${typed}${construction}${shading}`);
    }).join('');
    const marks = stitches ? flats.finishMarks[view].map((mark) => {
      const { x, y } = flatFinishCenter(mark, flats);
      return `<g><title>Seam finish ${mark.number}</title><path d="${flatPathData([mark.at, { x, y }])}" stroke="#181818"/><circle cx="${x}" cy="${y}" r="${flatFinishRadius}" fill="#fff" stroke="#181818" stroke-width="2"/><text x="${x}" y="${y + 6}" text-anchor="middle" fill="#181818" font-size="18">${mark.number}</text></g>`;
    }).join('') : '';
    const title = view === 'front' ? 'Front' : 'Back';
    const left = (width - drawingWidth) / 2 + index * (flats.width + gap);
    return `<g transform="translate(${left} 0)"><title>${title}</title>${paths}${marks}<text x="${flats.width / 2}" y="${flats.height + 19}" text-anchor="middle" fill="#181818">${title}</text></g>`;
  }).join('');
  let legend = '';
  const text = (value: string, x: number, row: number, bold = false) =>
    `<text x="${x}" y="${row}" fill="#181818"${bold ? ' font-weight="bold"' : ''}>${escapeXml(value)}</text>`;
  const stitchTypes = stitches ? flatStitchLegend(flats) : [];
  if (stitchTypes.length) {
    legend += text('Stitch types', 8, y, true);
    for (const stitch of stitchTypes) {
      y += 20;
      const ink = flatStitchNotation[stitch.kind];
      legend += ink.sample.map((points) => drawPath(points.map(({ x, y: row }) => ({ x: x + 8, y: row + y - 10 })), ink)).join('');
      legend += text(stitch.label, 56, y);
    }
    y += 25;
  }
  if (stitches && flats.finishNotes.length) {
    legend += text('Seam finishes', 8, y, true);
    const columns = Math.max(28, Math.floor((width - 30) / 8));
    for (const note of flats.finishNotes) {
      const label = `${note.number}. ${note.seam} · ${note.finish}`;
      for (let i = 0; i < label.length; i += columns) {
        y += 20;
        legend += text(label.slice(i, i + columns), 8, y);
      }
    }
    y += 25;
  }
  if (flats.back.some(({ construction }) => construction === 'Back pleat')) {
    legend += text('Back · knife pleat and folded return', 8, y, true);
    y += 25;
  }
  if (flats.constructionIssues?.length) {
    legend += text('Construction to review', 8, y, true);
    for (const issue of flats.constructionIssues) {
      y += 20;
      legend += text(issue, 8, y);
    }
    y += 25;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${y}" viewBox="0 0 ${width} ${y}"><title>Garment flats</title><g fill="none" stroke-linecap="round" stroke-linejoin="round" font-family="sans-serif" font-size="14">${drawings}<text x="${width / 2}" y="${flats.height + 40}" text-anchor="middle" font-size="12" fill="#555">${flatCaption(flats)}</text>${legend}</g></svg>`;
}
