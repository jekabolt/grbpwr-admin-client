import { wsLocal } from 'lib/workspace/storage';
import { z } from 'zod';
import assembly from './assembly.json';
import { dist, mod, pathOf, pointAt, pointInRing, project, type Path } from 'lib/grade-map/geom';
import { closestOnPolyline } from 'lib/pattern-import/semantics/geom';
import { cornerAnchors, positionAnchors } from 'lib/grade-map/contour';
import { corrOf, fwdU } from 'lib/grade-map/corr';
import { zoneGrade } from 'lib/fusing-dxf/zone-grade';
import {
  shirtWorkspaceIdentity,
  type ShirtFixture,
  type ShirtPoint,
  type ShirtWorkspaceRef,
} from './fixture';
import { fromPieceFraction, markPath, toPieceFraction } from './pattern-marks';
import { shirtGeneratedCut, shirtStitchingContour } from './sewing';
import { zipperFoldConstruction } from './zipper-fold';
import { chestDropMm, chestPomId, readShirtChest } from './chest-adjustment';

const id = z.string().min(1).max(240);
const fraction = z.number().min(0).max(1);
const point = z.object({ x: fraction, y: fraction });
const anchor = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('inside'), pieceId: id, at: point }),
  z.object({
    kind: z.literal('outline'),
    pieceId: id,
    line: z.enum(['cut', 'sewing']),
    from: id,
    to: id,
    ratio: fraction,
    offset: z.object({ x: z.number().finite(), y: z.number().finite() }).optional(),
  }),
  z.object({ kind: z.literal('internal'), pieceId: id, markId: id, position: fraction }),
]);
export { anchor as pomAnchorSchema };
const mode = z.enum(['straight', 'horizontal', 'vertical', 'along']);
const part = z
  .object({
    a: anchor,
    b: anchor,
    mode,
    direction: z.enum(['forward', 'backward', 'around']).optional(),
  })
  .refine(({ a, b }) => a.pieceId === b.pieceId);
const spatialPoint = z.object({
  pieceId: id,
  at: z.object({ x: z.number().finite(), y: z.number().finite() }),
});
const spatial = z.object({
  from: spatialPoint,
  to: spatialPoint,
  size: id,
  capturedMm: z.number().positive().finite(),
});
const torsoSection = z.object({
  size: id,
  capturedMm: z.number().positive().finite(),
  paths: z
    .array(
      z.object({
        pieceId: id,
        points: z.array(spatialPoint.shape.at).min(1).max(360),
      }),
    )
    .min(1)
    .max(64)
    .refine((paths) => {
      const samples = paths.reduce((total, { points }) => total + points.length, 0);
      return samples >= 3 && samples <= 360;
    }),
});
export type PomTorsoSection = z.infer<typeof torsoSection>;
export const pomSizeSchema = z
  .string()
  .trim()
  .min(1)
  .max(24)
  .regex(/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/)
  .refine(
    (size) => !['constructor', 'prototype'].includes(size.toLowerCase()),
    'Enter a size label.',
  );
const specLength = z.number().finite().min(0).max(100_000);
const gradeRule = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ungraded'), baseSize: pomSizeSchema.optional() }),
  z.object({
    type: z.literal('linear'),
    baseSize: pomSizeSchema.optional(),
    stepMm: z.number().finite().min(-100_000).max(100_000),
  }),
  z.object({ type: z.literal('manual') }),
  z.object({
    type: z.literal('linked'),
    baseSize: pomSizeSchema.optional(),
    key: z.string().min(1).max(90),
    scale: z.number().min(0).max(10),
  }),
]);
export type PomGradeRule = z.infer<typeof gradeRule>;
export const shirtMeasurementSpecSchema = z.object({
  extraSizes: z.array(pomSizeSchema).max(30),
  sampleSize: pomSizeSchema.optional(),
  bodyRows: z
    .array(
      z.object({
        key: z.string().min(1).max(90),
        label: z.string().trim().min(1).max(90),
        valuesMm: z.record(pomSizeSchema, specLength),
      }),
    )
    .max(60)
    .optional(),
});
export type ShirtMeasurementSpec = z.infer<typeof shirtMeasurementSpecSchema>;
export const emptyMeasurementSpec: ShirtMeasurementSpec = { extraSizes: [] };
export const shirtMeasurementSpecKey = (fixture: ShirtFixture) =>
  `lekalo:shirt-measurement-spec:1:${shirtWorkspaceIdentity(fixture)}`;
export function readShirtMeasurementSpec(fixture: ShirtFixture) {
  try {
    return shirtMeasurementSpecSchema.parse(
      JSON.parse(wsLocal.getItem(shirtMeasurementSpecKey(fixture)) ?? 'null'),
    );
  } catch {
    return emptyMeasurementSpec;
  }
}
export const shirtPomsSchema = z
  .array(
    z
      .object({
        id,
        code: z.string().trim().min(1).max(24),
        name: z.string().trim().min(1).max(90),
        instructions: z.string().trim().max(500).optional(),
        lowerMm: z.number().min(0).max(1000).optional(),
        upperMm: z.number().min(0).max(1000).optional(),
        qc: z.literal(true).optional(),
        fullRound: z.literal(true).optional(),
        parts: z.array(part).max(63),
        pin: anchor.optional(),
        manual: z.literal(true).optional(),
        specMm: z.record(pomSizeSchema, specLength).optional(),
        grade: gradeRule.optional(),
        excluded: z.literal(true).optional(),
        spatial: spatial.optional(),
        torsoSection: torsoSection.optional(),
      })
      .refine(
        (pom) =>
          Boolean(pom.parts.length || pom.pin || pom.spatial || pom.torsoSection || pom.manual),
        'Pick two measurement points.',
      ),
  )
  .max(150)
  .refine(
    (poms) =>
      new Set(poms.map(({ id }) => id)).size === poms.length &&
      new Set(poms.map(({ code }) => code.toLowerCase())).size === poms.length,
    'Enter a unique code for each point of measure.',
  );

export type ShirtPom = z.infer<typeof shirtPomsSchema>[number];
export type PomSpatialPoint = z.infer<typeof spatialPoint>;
export type PomAnchor = z.infer<typeof anchor>;
export type PomPart = z.infer<typeof part>;
export type PomMode = z.infer<typeof mode>;
export const pomModeLabels: Record<PomMode, string> = {
  straight: 'Point to point',
  horizontal: 'Horizontal on piece',
  vertical: 'Vertical on piece',
  along: 'Along line',
};
type Piece = ShirtFixture['pieces'][number];

export const shirtPomsKey = (fixture: ShirtWorkspaceRef) =>
  `lekalo:shirt-poms:1:${shirtWorkspaceIdentity(fixture)}`;
export function readShirtPoms(fixture: ShirtFixture): ShirtPom[] {
  try {
    const saved = wsLocal.getItem(shirtPomsKey(fixture));
    return saved === null ? shirtDemoPoms(fixture) : shirtPomsSchema.parse(JSON.parse(saved));
  } catch {
    return [];
  }
}

export function shirtDemoPoms(
  fixture: ShirtFixture,
  existing: readonly ShirtPom[] = [],
): ShirtPom[] {
  if (!fixture.canonicalShirt) return [];
  const measures = assembly.patternViews.measures;
  const ids = new Set(existing.map((pom) => pom.id));
  const codes = new Set(existing.map((pom) => pom.code));
  const standard = measures.flatMap(({ id, piece: key, axis, name, fraction }) => {
    if (axis !== 'x' && axis !== 'y') throw new Error('Missing measurement axis for ' + name);
    const pomId = 'shirt-pom-' + id;
    const piece = fixture.pieces.find(
      ({ block, pieceId }) => pieceId === key || block === key + '_' + assembly.size,
    );
    if (!piece || ids.has(pomId)) return [];
    const contour =
      pomOutlinePoints(fixture, piece, 'sewing') ?? pomOutlinePoints(fixture, piece, 'cut');
    if (!contour || contour.length < 3) return [];
    const cross = axis === 'y' ? 'x' : 'y';
    const stations = contour.map((point) => point[cross]);
    const start = Math.min(...stations);
    const end = Math.max(...stations);
    const at = start + (end - start) * fraction;
    const hits = contour
      .flatMap((first, index) => {
        const second = contour[(index + 1) % contour.length];
        if (first[cross] <= at === second[cross] <= at) return [];
        const ratio = (at - first[cross]) / (second[cross] - first[cross]);
        return [first[axis] + (second[axis] - first[axis]) * ratio];
      })
      .sort((a, b) => a - b);
    const spans = hits.flatMap((first, index) =>
      index % 2 === 0 && hits[index + 1] !== undefined ? [[first, hits[index + 1]] as const] : [],
    );
    const longest = spans.sort(([a, b], [c, d]) => d - c - (b - a))[0];
    if (!longest || longest[1] - longest[0] < 4) return [];
    const point = (coordinate: number) =>
      axis === 'y' ? { x: at, y: coordinate } : { x: coordinate, y: at };
    const a = point(longest[0] + 1),
      b = point(longest[1] - 1);
    if (!pointOnPomFabric(fixture, piece, a) || !pointOnPomFabric(fixture, piece, b)) return [];
    const code = nextPomCode(codes);
    codes.add(code);
    const pom: ShirtPom = {
      id: pomId,
      name,
      code,
      parts: [
        {
          a: pomInsideAnchor(piece, a),
          b: pomInsideAnchor(piece, b),
          mode: 'straight',
        },
      ],
    };
    return [pom];
  });
  const chest = !ids.has(chestPomId) && shirtChestPom(fixture, [...existing, ...standard]);
  return chest ? [...standard, chest] : standard;
}

export function shirtChestPom(
  fixture: ShirtFixture,
  rows: readonly ShirtPom[],
): ShirtPom | undefined {
  try {
    const { frames } = readShirtChest(fixture);
    const parts: PomPart[] = frames.map(({ pieceId, ends }, i) => {
      const piece = fixture.pieces.find((item) => item.pieceId === pieceId)!;
      return {
        a:
          i < 2
            ? pomInsideAnchor(piece, ends[0])
            : pomOutlineAnchor(fixture, piece, 'sewing', ends[0]),
        b: pomOutlineAnchor(fixture, piece, 'sewing', ends[1]),
        mode: 'straight',
      };
    });
    return {
      id: chestPomId,
      code: nextPomCode(rows.map(({ code }) => code)),
      name: 'Half chest',
      instructions:
        'From center front to the side seams and across the back, ' +
        chestDropMm +
        ' mm below the armhole. Measure half the total.',
      parts,
    };
  } catch {
    return;
  }
}

export function pomOutlinePoints(fixture: ShirtFixture, piece: Piece, role: 'cut' | 'sewing') {
  const id = piece.pieceId;
  if (role === 'sewing') return shirtStitchingContour(fixture, id);
  const cut =
    fixture.authoredDartCuts?.get(id) ??
    fixture.finishingCuts?.get(id) ??
    shirtGeneratedCut(fixture, id) ??
    piece.contours[0].vertices.map(({ pointMm }) => pointMm);
  return fixture.seams.some(({ zipper }) => zipper)
    ? zipperFoldConstruction(fixture, id, cut).outline
    : cut;
}
function nativeVertices(fixture: ShirtFixture, piece: Piece, role: 'cut' | 'sewing') {
  return (
    (role === 'sewing'
      ? fixture.tableProjection.pieces
          .find(({ pieceId }) => pieceId === piece.pieceId)
          ?.contours.find(({ role }) => role === 'sewing-boundary')?.vertices
      : undefined) ?? piece.contours[0].vertices
  );
}
const keepFraction = (t: number) => Math.min(1, Math.max(0, t));

export function pointOnPomFabric(fixture: ShirtFixture, piece: Piece, point: ShirtPoint) {
  const ring = pomOutlinePoints(fixture, piece, 'cut');
  if (!ring || !pointInRing(point, ring)) return false;
  const table = fixture.tableProjection.pieces.find(({ pieceId }) => pieceId === piece.pieceId);
  return !table?.contours.some(
    ({ role, vertices }) =>
      role === 'hole' &&
      pointInRing(
        point,
        vertices.map(({ pointMm }) => pointMm),
      ),
  );
}

export function pomInsideAnchor(piece: Piece, at: ShirtPoint): PomAnchor {
  const pos = toPieceFraction(piece, at);
  return {
    kind: 'inside',
    pieceId: piece.pieceId,
    at: { x: keepFraction(pos.x), y: keepFraction(pos.y) },
  };
}
export function pomOutlineAnchor(
  fixture: ShirtFixture,
  piece: Piece,
  role: 'cut' | 'sewing',
  at: ShirtPoint,
): PomAnchor {
  const vertices = nativeVertices(fixture, piece, role);
  const { q, seg, t, d } = closestOnPolyline(
    at,
    vertices.map(({ pointMm }) => pointMm),
    true,
  );
  return {
    kind: 'outline',
    pieceId: piece.pieceId,
    line: role,
    from: vertices[seg]!.vertexId,
    to: vertices[(seg + 1) % vertices.length]!.vertexId,
    ratio: keepFraction(t),
    offset: d > 1e-5 ? { x: at.x - q.x, y: at.y - q.y } : undefined,
  };
}
export function pomInternalAnchor(
  fixture: ShirtFixture,
  pieceId: string,
  markId: string,
  at: ShirtPoint,
): PomAnchor | undefined {
  const mark = fixture.authoredPatternMarks?.find(
    ({ id, pieceId: owner }) => id === markId && owner === pieceId,
  );
  if (!mark || !['line', 'curve', 'polygon', 'rectangle', 'ellipse'].includes(mark.mode)) return;
  const line = pathOf(
    markPath(fixture, mark),
    ['polygon', 'rectangle', 'ellipse'].includes(mark.mode),
  );
  if (!line) return;
  return {
    kind: 'internal',
    pieceId,
    markId,
    position: keepFraction(project(line, at).s / line.total),
  };
}

type Node = { point: ShirtPoint; path?: Path; station?: number };

function nodesOf(fixture: ShirtFixture, size: string) {
  const baseSize = size === fixture.projection.sizeToken;
  const grades = new Map<
    string,
    {
      outline: readonly ShirtPoint[];
      cut: readonly ShirtPoint[];
      field: ReturnType<typeof zoneGrade>;
    }
  >();
  const lines = new Map<
    string,
    { base: Path; target: Path; carry: (point: ShirtPoint) => ShirtPoint }
  >();
  return (anchor: PomAnchor): Node | undefined => {
    const piece = fixture.pieces.find(({ pieceId }) => pieceId === anchor.pieceId);
    if (!piece) return;
    let grade = grades.get(piece.pieceId);
    if (!baseSize && !grade) {
      const cut = fixture.gradeContours.get(piece.pieceId)?.get(size);
      if (!cut) return;
      const outline = piece.contours[0].vertices.map(({ pointMm }) => pointMm);
      const field = zoneGrade(outline, cut);
      grade = { outline, cut, field };
      grades.set(piece.pieceId, grade);
    }
    if (anchor.kind === 'inside') {
      if (grade && !grade.field.match) return;
      const base = fromPieceFraction(piece, anchor.at);
      if (!pointOnPomFabric(fixture, piece, base)) return;
      const point = grade ? grade.field.point(base) : base;
      if (grade && !pointInRing(point, grade.cut)) return;
      return { point };
    }
    const key = piece.pieceId + ':' + (anchor.kind === 'internal' ? anchor.markId : anchor.line);
    let matched = lines.get(key);
    if (!matched) {
      if (anchor.kind === 'internal') {
        if (grade && !grade.field.match) return;
        const mark = fixture.authoredPatternMarks?.find(({ id }) => id === anchor.markId);
        if (!mark) return;
        const points = markPath(fixture, mark);
        const closed = ['polygon', 'rectangle', 'ellipse'].includes(mark.mode);
        const base = pathOf(points, closed);
        const target = grade ? pathOf(points.map(grade.field.point), closed) : base;
        if (!base || !target) return;
        matched = { base, target, carry: grade?.field.point ?? ((p) => p) };
      } else {
        const points = pomOutlinePoints(fixture, piece, anchor.line);
        const base = points && pathOf(points, true);
        if (!base) return;
        if (grade) {
          const gradedSewing = fixture.gradedFusingSources.get(piece.pieceId)?.get(size)?.sewing;
          const generated =
            fixture.authoredAllowances?.has(piece.pieceId) ||
            fixture.authoredFinishes?.has(piece.pieceId) ||
            fixture.authoredDartCuts?.has(piece.pieceId) ||
            fixture.finishingCuts?.has(piece.pieceId) ||
            fixture.seams.some(
              ({ zipper, sideA, sideB }) =>
                zipper && (sideA.pieceId === piece.pieceId || sideB.pieceId === piece.pieceId),
            );
          const hasIndependentSewing = fixture.tableProjection.pieces
            .find(({ pieceId }) => pieceId === piece.pieceId)
            ?.contours.some(({ role, closed }) => role === 'sewing-boundary' && closed);
          const targetPoints =
            anchor.line === 'sewing'
              ? gradedSewing ??
                (fixture.authoredAllowances?.has(piece.pieceId) && !hasIndependentSewing
                  ? grade.cut
                  : undefined)
              : generated
                ? undefined
                : grade.cut;
          const target = targetPoints && pathOf(targetPoints, true);
          if (!target || !targetPoints) return;
          const strict = cornerAnchors(base, target);
          const anchors = strict.ok ? strict : positionAnchors(base, target);
          const map = anchors.ok && corrOf(base, target, anchors.anchors, null);
          if (!map) return;
          matched = {
            base,
            target,
            carry: (point) => pointAt(target, fwdU(map, project(base, point).s)),
          };
        } else matched = { base, target: base, carry: (p) => p };
      }
      lines.set(key, matched);
    }
    const { base, target, carry } = matched;
    let point: ShirtPoint;
    if (anchor.kind === 'outline') {
      const vertices = nativeVertices(fixture, piece, anchor.line);
      const a = vertices.findIndex(({ vertexId }) => vertexId === anchor.from);
      const b = vertices.findIndex(({ vertexId }) => vertexId === anchor.to);
      if (a < 0 || b < 0) return;
      const span =
        a <= b ? vertices.slice(a, b + 1) : [...vertices.slice(a), ...vertices.slice(0, b + 1)];
      const local = pathOf(
        span.map(({ pointMm }) => pointMm),
        false,
      );
      if (!local) return;
      const at = pointAt(local, local.total * anchor.ratio);
      const projected = project(
        base,
        anchor.offset ? { x: at.x + anchor.offset.x, y: at.y + anchor.offset.y } : at,
      );
      point = pointAt(base, projected.s);
    } else point = pointAt(base, anchor.position * base.total);
    const station = project(target, carry(point)).s;
    return { point: pointAt(target, station), path: target, station };
  };
}

function route(a: Node, b: Node, direction: PomPart['direction']) {
  if (!a.path || a.path !== b.path || a.station === undefined || b.station === undefined) return;
  const path = a.path;
  if (!path.closed) {
    const min = Math.min(a.station, b.station),
      max = Math.max(a.station, b.station);
    const middle = path.pts.filter(
      (_, i) => path.cum[i]! > min + 1e-8 && path.cum[i]! < max - 1e-8,
    );
    return [a.point, ...(a.station <= b.station ? middle : middle.reverse()), b.point];
  }
  const backward = direction === 'backward';
  const from = backward ? b.station : a.station;
  const to = backward ? a.station : b.station;
  const length = direction === 'around' ? path.total : mod(to - from, path.total);
  const middle = path.pts
    .map((point, i) => ({ point, offset: mod(path.cum[i]! - from, path.total) }))
    .filter(({ offset }) => offset > 1e-8 && offset < length - 1e-8)
    .sort((first, second) => first.offset - second.offset)
    .map(({ point }) => point);
  return [a.point, ...(backward ? middle.reverse() : middle), b.point];
}

export function makePomParts(
  fixture: ShirtFixture,
  anchors: readonly PomAnchor[],
  mode: PomMode,
  reverse: boolean,
) {
  const read = nodesOf(fixture, fixture.projection.sizeToken);
  const parts: PomPart[] = [];
  for (const [i, a] of anchors.slice(0, -1).entries()) {
    const b = anchors[i + 1]!;
    if (a.pieceId !== b.pieceId) continue;
    const first = read(a),
      last = read(b);
    if (!first || !last) throw new Error('Pick two available measurement points.');
    if (mode !== 'along') {
      parts.push({ a, b, mode });
      continue;
    }
    if (
      !first.path ||
      first.path !== last.path ||
      first.station === undefined ||
      last.station === undefined
    )
      throw new Error('Pick both ends on the same outline or internal line.');
    const length = first.path.closed ? mod(last.station - first.station, first.path.total) : 0;
    const direction =
      length < 1e-8 && reverse && first.path.closed
        ? 'around'
        : length <= first.path.total / 2 !== reverse
          ? 'forward'
          : 'backward';
    parts.push({ a, b, mode, direction });
  }
  if (!parts.length)
    throw new Error('Pick two points on at least one piece. Jumps between pieces are skipped.');
  return parts;
}

export function evaluateShirtPom(
  fixture: ShirtFixture,
  pom: Pick<ShirtPom, 'parts' | 'fullRound' | 'torsoSection'> & { id?: string },
  size: string,
): { mm: number; segments: { pieceId: string; points: ShirtPoint[]; mm: number }[] } | undefined {
  const chest = pom.id === chestPomId;
  if (chest && fixture.projection.sizeToken === size) {
    try {
      const measured = readShirtChest(fixture);
      const full = pom.fullRound ? 2 : 1;
      return {
        mm: (measured.front + measured.back) * full,
        segments: measured.frames.map(({ pieceId, ends, width }) => ({
          pieceId,
          points: [...ends],
          mm: width,
        })),
      };
    } catch {
      return;
    }
  }
  if (chest && fixture.chestGradeFixtures) {
    const grade = fixture.chestGradeFixtures.get(size);
    return grade && evaluateShirtPom(grade, pom, size);
  }
  if (chest && fixture.chestGradeSource) {
    const source = fixture.chestGradeSource;
    const original = shirtChestPom(source, []);
    return original && evaluateShirtPom(source, { ...original, fullRound: pom.fullRound }, size);
  }
  if (pom.torsoSection?.size === size) {
    return {
      mm: pom.torsoSection.capturedMm,
      segments: pom.torsoSection.paths.map(({ pieceId, points }) => ({
        pieceId,
        points,
        mm: points.slice(1).reduce((total, point, index) => total + dist(points[index], point), 0),
      })),
    };
  }
  const read = nodesOf(fixture, size);
  const segments: { pieceId: string; points: ShirtPoint[]; mm: number }[] = [];
  for (const { a, b, mode, direction } of pom.parts) {
    const first = read(a),
      last = read(b);
    if (!first || !last) return;
    const p = first.point,
      q = last.point;
    const points =
      mode === 'along'
        ? route(first, last, direction)
        : mode === 'horizontal'
          ? [p, { x: q.x, y: p.y }]
          : mode === 'vertical'
            ? [p, { x: p.x, y: q.y }]
            : [p, q];
    if (!points) return;
    const mm = points.slice(1).reduce((sum, point, index) => sum + dist(point, points[index]!), 0);
    segments.push({ pieceId: a.pieceId, points, mm });
  }
  const mm =
    segments.reduce((sum, part) => sum + part.mm, 0) * (pom.fullRound ? 2 : 1) * (chest ? 0.5 : 1);
  return Number.isFinite(mm) && mm > 1e-6 ? { mm, segments } : undefined;
}

export function evaluateShirtPomPin(fixture: ShirtFixture, pin: PomAnchor, size: string) {
  return nodesOf(fixture, size)(pin)?.point;
}

export function repositionPomAnchor(
  fixture: ShirtFixture,
  anchor: PomAnchor,
  target: ShirtPoint,
  along: boolean,
): PomAnchor | undefined {
  const piece = fixture.pieces.find(({ pieceId }) => pieceId === anchor.pieceId);
  if (!piece || !Number.isFinite(target.x) || !Number.isFinite(target.y)) return;
  if (anchor.kind === 'outline') {
    const outline = pomOutlinePoints(fixture, piece, anchor.line);
    const nearest = outline && closestOnPolyline(target, outline, true);
    if (nearest && (along || nearest.d < 0.75))
      return pomOutlineAnchor(fixture, piece, anchor.line, nearest.q);
  }
  if (along) {
    return anchor.kind === 'internal'
      ? pomInternalAnchor(fixture, piece.pieceId, anchor.markId, target)
      : undefined;
  }
  return pointOnPomFabric(fixture, piece, target) ? pomInsideAnchor(piece, target) : undefined;
}

/** Move a line endpoint and keep any adjacent segment joined to the same anchor. */
export function moveShirtPomEndpoint(
  fixture: ShirtFixture,
  pom: ShirtPom,
  index: number,
  end: 'a' | 'b',
  target: ShirtPoint,
) {
  const part = pom.parts[index];
  if (!part) return;
  const before = part[end];
  const anchorKey = JSON.stringify(before);
  const neighborIndex = index + (end === 'a' ? -1 : 1);
  const neighborEnd = end === 'a' ? 'b' : 'a';
  const neighbor = pom.parts[neighborIndex];
  const shared = Boolean(neighbor && JSON.stringify(neighbor[neighborEnd]) === anchorKey);
  const along = part.mode === 'along' || (shared && neighbor?.mode === 'along');
  const after = repositionPomAnchor(fixture, before, target, along);
  if (!after) return;
  const parts = pom.parts.map((item, partIndex) => {
    if (partIndex === index) {
      return part.direction === 'around'
        ? { ...part, a: after, b: after }
        : { ...part, [end]: after };
    }
    return shared && partIndex === neighborIndex ? { ...item, [neighborEnd]: after } : item;
  });
  const result = { ...pom, parts };
  return evaluateShirtPom(fixture, result, fixture.projection.sizeToken) ? result : undefined;
}

/** Translate the marks on one piece and retain the original drafting method. */
export function moveShirtPom(
  fixture: ShirtFixture,
  pom: ShirtPom,
  pieceId: string,
  delta: ShirtPoint,
) {
  const size = fixture.projection.sizeToken;
  const piece = fixture.pieces.find((piece) => piece.pieceId === pieceId);
  if (!piece || !Number.isFinite(delta.x) || !Number.isFinite(delta.y)) return;
  const shift = ({ x, y }: ShirtPoint) => ({ x: x + delta.x, y: y + delta.y });
  const shifted = (anchor: PomAnchor) => {
    const point = evaluateShirtPomPin(fixture, anchor, size);
    return point && shift(point);
  };
  const inFabric = (point: ShirtPoint) => pointOnPomFabric(fixture, piece, point);
  const pinAt = (point: ShirtPoint) =>
    inFabric(point) ? pomInsideAnchor(piece, point) : undefined;
  const onRoute = (anchor: PomAnchor, point: ShirtPoint) => {
    if (anchor.kind === 'internal')
      return pomInternalAnchor(fixture, pieceId, anchor.markId, point);
    if (anchor.kind !== 'outline') return pinAt(point);
    const outline = pomOutlinePoints(fixture, piece, anchor.line);
    return (
      outline &&
      pomOutlineAnchor(fixture, piece, anchor.line, closestOnPolyline(point, outline, true).q)
    );
  };
  const insideEnd = (a: ShirtPoint, b: ShirtPoint, inside: ShirtPoint) => {
    if (inFabric(a)) return a;
    let outer = a,
      inner = inside;
    for (let i = 0; i < 10; i++) {
      const middle = { x: (outer.x + inner.x) / 2, y: (outer.y + inner.y) / 2 };
      if (inFabric(middle)) inner = middle;
      else outer = middle;
    }
    return dist(a, b) > 0.1 ? inner : undefined;
  };

  if (pom.pin) {
    if (pom.pin.pieceId !== pieceId) return;
    const point = shifted(pom.pin);
    const pin = point && pinAt(point);
    return pin ? { ...pom, pin } : undefined;
  }
  if (pom.spatial) {
    if (
      pom.spatial.size !== size ||
      ![pom.spatial.from, pom.spatial.to].some((point) => point.pieceId === pieceId)
    )
      return;
    const move = (point: PomSpatialPoint) =>
      point.pieceId === pieceId ? { ...point, at: shift(point.at) } : point;
    const from = move(pom.spatial.from),
      to = move(pom.spatial.to);
    if ([from, to].some((point) => point.pieceId === pieceId && !inFabric(point.at))) return;
    return { ...pom, spatial: { ...pom.spatial, from, to } };
  }
  if (!pom.parts.some(({ a }) => a.pieceId === pieceId)) return;
  const parts: PomPart[] = [];
  for (const part of pom.parts) {
    if (part.a.pieceId !== pieceId) {
      parts.push(part);
      continue;
    }
    const a = shifted(part.a),
      b = shifted(part.b);
    if (!a || !b) return;
    if (part.mode === 'along') {
      const first = onRoute(part.a, a),
        last = onRoute(part.b, b);
      if (!first || !last) return;
      parts.push({ ...part, a: first, b: last });
      continue;
    }
    const end =
      part.mode === 'horizontal'
        ? { x: b.x, y: a.y }
        : part.mode === 'vertical'
          ? { x: a.x, y: b.y }
          : b;
    const samples = [
      a,
      end,
      ...[0.5, 0.25, 0.75, 0.125, 0.875].map((t) => ({
        x: a.x + (end.x - a.x) * t,
        y: a.y + (end.y - a.y) * t,
      })),
    ];
    const inside = samples.find(inFabric);
    if (!inside) return;
    const first = insideEnd(a, end, inside),
      last = insideEnd(end, a, inside);
    if (!first || !last || dist(first, last) < 0.1) return;
    parts.push({ ...part, a: pomInsideAnchor(piece, first), b: pomInsideAnchor(piece, last) });
  }
  return evaluateShirtPom(fixture, { ...pom, parts }, size) ? { ...pom, parts } : undefined;
}

export function nextPomCode(usedCodes: Iterable<string>) {
  const used = new Set(Array.from(usedCodes, (code) => code.toUpperCase()));
  for (let index = 1; ; index++) {
    let code = '';
    for (let n = index; n > 0; n = Math.floor((n - 1) / 26))
      code = String.fromCharCode(65 + ((n - 1) % 26)) + code;
    if (!used.has(code)) return code;
  }
}

const garmentSizes = ['XXXS', 'XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'];

export function pomSizes(fixture: ShirtFixture, extra: readonly string[] = []) {
  const sizes = Array.from(
    new Set([
      ...fixture.sizeOptions,
      fixture.projection.sizeToken,
      ...[...fixture.gradeContours.values()].flatMap((grades) => [...grades.keys()]),
      ...extra,
    ]),
  );
  if (sizes.every((size) => garmentSizes.includes(size)))
    return sizes.sort((a, b) => garmentSizes.indexOf(a) - garmentSizes.indexOf(b));
  if (sizes.every((size) => /^\d+(?:\.\d+)?$/.test(size)))
    return sizes.sort((a, b) => Number(a) - Number(b));
  return sizes;
}

export function shirtPomSpecs(
  fixture: ShirtFixture,
  pom: ShirtPom,
  sizes: readonly string[],
  sample: string,
  spec: ShirtMeasurementSpec,
) {
  const readGeometry = (size: string) =>
    pom.spatial?.size === size ? pom.spatial.capturedMm : evaluateShirtPom(fixture, pom, size)?.mm;
  const grade = pom.grade;
  const gradeBase = grade && grade.type !== 'manual' ? grade.baseSize : undefined;
  const anchorSize =
    grade && grade.type !== 'manual'
      ? gradeBase && sizes.includes(gradeBase)
        ? gradeBase
        : sizes.find((size) => pom.specMm?.[size] !== undefined) ?? sample
      : sample;
  const base = pom.specMm?.[anchorSize] ?? readGeometry(anchorSize);
  const sampleIndex = sizes.indexOf(anchorSize);
  return sizes.map((size, index) => {
    const override = pom.specMm?.[size];
    if (override !== undefined) return override;
    if (size === anchorSize) return base;
    switch (pom.grade?.type) {
      case 'ungraded':
        return base;
      case 'linear': {
        const value =
          base !== undefined && sampleIndex >= 0
            ? base + (index - sampleIndex) * pom.grade.stepMm
            : undefined;
        return value !== undefined && value >= 0 ? value : undefined;
      }
      case 'manual':
        return undefined;
      case 'linked': {
        const { key, scale } = pom.grade;
        const row = spec.bodyRows?.find((body) => body.key === key);
        const here = row?.valuesMm[size],
          reference = row?.valuesMm[anchorSize];
        const value =
          base !== undefined && here !== undefined && reference !== undefined
            ? base + (here - reference) * scale
            : undefined;
        return value !== undefined && value >= 0 ? value : undefined;
      }
      default:
        return readGeometry(size);
    }
  });
}
