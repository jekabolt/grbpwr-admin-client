import { dist, pathOf, pointAt, signedArea } from 'lib/grade-map/geom';
import type { GradeArtwork, ShirtFixture, ShirtPoint } from '../fixture';
import { dartPaths, projectDart, type ProjectedDart, type ShirtDart } from '../darts';
import { foldDartOutline } from '../dart-fold';
import { toPieceFraction } from '../pattern-marks';
import type { MarkRule } from './document';
import type { GradeScene } from './view';
import type { pathStation } from './marks';
import { patternImportDxfPhaseECadTablePieceKeyV1 } from '../vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';

type DartGrade = NonNullable<MarkRule['dart']>;
type Span = ReturnType<typeof pathStation>;
export function sourceDart(art: GradeArtwork | undefined, index: number) {
  const line = art?.features?.internal[index];
  if (!line || !['draft-cad:dart', 'draft-cad:fish-eye'].includes(line.label ?? '')) return;
  const matches = art?.darts?.filter((d) => {
    const pts = dartPaths(d);
    return pts.length === line.pts.length && pts.every((p, i) => dist(p, line.pts[i]) < 1e-6);
  });
  return matches?.length === 1 ? matches[0] : undefined;
}

export function drillDart(art: GradeArtwork | undefined, index: number) {
  const at = art?.features?.drills[index]?.at;
  if (!at) return;
  const owners = art?.darts?.filter((d) => d.drills.some((q) => dist(q, at) < 1e-6));
  if (owners?.length !== 1) return;
  const matches = art?.features?.internal.flatMap((_, i) =>
    sourceDart(art, i) === owners[0] ? [i] : [],
  );
  if (matches?.length === 1) return matches[0];
}

export function dartDefaults(source: ProjectedDart): DartGrade {
  const { dart: d, lengthMm: length } = source;
  const origin = d.kind === 'edge' ? source.left[0] : source.guide[0];
  const end = d.kind === 'edge' ? source.right[0] : source.guide.at(-1)!;
  const baseline = Math.atan2(end.y - origin.y, end.x - origin.x);
  let angle = baseline;
  if (d.kind === 'edge') {
    const tip = source.guide[0];
    const axis = Math.atan2(tip.y - (end.y + origin.y) / 2, tip.x - (end.x + origin.x) / 2);
    const delta = axis - baseline;
    angle =
      Math.atan2(Math.sin(delta), Math.cos(delta)) - (Math.sign(Math.sin(delta)) * Math.PI) / 2;
  }
  return {
    id: d.id,
    kind: d.kind,
    width: d.widthMm,
    length,
    angle: (angle * 180) / Math.PI,
    toward: d.kind === 'edge' ? d.foldToward ?? 'start' : 'start',
    widest: d.kind === 'fish-eye' ? d.widest : 0.5,
    profile: d.kind === 'fish-eye' ? d.profile ?? 'rounded' : 'straight',
  };
}

// Keep the real piece identity, replacing the working size's contours and
// stitch geometry with those of the target before using the desk's dart solver.
function targetDartFixture(scene: GradeScene, size: string, prior: readonly ProjectedDart[]) {
  const { fixture, sheet } = scene;
  const id = sheet.pieceId;
  const original = fixture.pieces.find((p) => p.pieceId === id)!;
  const ring = scene.rows.get(size)!.ring;
  const { outline } = ring;
  const table = fixture.tableProjection.pieces.find((p) => p.pieceId === id);
  if (table?.contours.some((c) => c.role === 'hole'))
    throw new Error('Review graded cut-outs before projecting this dart.');
  let total = 0;
  const vertices = outline.map((pointMm, ordinal) => {
    const arc = total;
    total += dist(pointMm, outline[(ordinal + 1) % outline.length]);
    return { pointMm, ordinal, vertexId: ring.vertices[ordinal], normalizedArc: arc };
  });
  for (const v of vertices) v.normalizedArc /= total;
  const cut = { ...original.contours[0], vertices, total };
  const piece = {
    ...original,
    total,
    contours: [cut],
    sewnContour: undefined,
    nativeIndices: vertices.map((v) => v.ordinal),
  };
  const art = fixture.gradeArtwork?.get(id)?.get(size);
  const key = patternImportDxfPhaseECadTablePieceKeyV1(id, original.pieceLineKey);
  const features = new Map(fixture.pieceFeatures);
  features.delete(key);
  if (art?.features || art?.sewing) {
    const f = art.features ?? fixture.pieceFeatures.get(key);
    if (!f) throw new Error('Missing construction data for this size.');
    features.set(key, {
      ...f,
      fold: art.features?.fold ?? null,
      seamAllowance: art.sewing
        ? { cut: outline, sewing: art.sewing, cutPathId: 1, sewingPathId: 14 }
        : undefined,
    });
  }
  const target: ShirtFixture = {
    ...fixture,
    pieces: [piece],
    pieceFeatures: features,
    tableProjection: { ...fixture.tableProjection, pieces: [] },
    authoredDarts: prior,
    authoredDartCuts: undefined,
    authoredAllowances: undefined,
    authoredHems: undefined,
    authoredFinishes: undefined,
  };
  return { target, piece, ring };
}

export function gradeDart(
  scene: GradeScene,
  rule: MarkRule,
  at: ShirtPoint,
  path: Span | undefined,
  prior: readonly ProjectedDart[] = [],
) {
  const settings = rule.dart!;
  const { piece, target, ring } = targetDartFixture(scene, rule.size, prior);
  if (settings.kind !== 'edge') return placeGradedDart(target, piece, settings, at);
  const p = rule.placement;
  if (p.mode !== 'path' || !path) throw new Error('Choose a mouth interval on the cut.');
  if (rule.from.fixedMouth) {
    const source = scene.rows.get(scene.sheet.projectSize ?? scene.sheet.base)?.ring;
    const a = source?.anchors.get(p.start),
      b = source?.anchors.get(p.end);
    const legs = rule.from.line?.points;
    if (
      !source ||
      !a ||
      !b ||
      legs?.length !== 3 ||
      dist(legs[0], a) > 1e-6 ||
      dist(legs[2], b) > 1e-6 ||
      signedArea(source.outline) < 0 !== p.clockwise ||
      p.measure !== 'fraction' ||
      p.value !== 0.5
    )
      throw new Error('Match both fixed mouth points to the original dart.');
  }
  const forward = signedArea(ring.outline) < 0 === p.clockwise;
  return placeGradedDart(target, piece, settings, at, {
    clockwise: p.clockwise,
    forward,
    fixed: rule.from.fixedMouth,
    startId: ring.bindings.get(forward ? p.start : p.end)!,
    endId: ring.bindings.get(forward ? p.end : p.start)!,
    points: path.points,
    mm: path.mm,
    total: path.total,
  });
}

// Grading Studio resolves anchor rules. Edit Contour can also supply a verified
// run on a physical sibling. Both use the same intake, angle and closure checks.
export function placeGradedDart(
  target: ShirtFixture,
  piece: ShirtFixture['pieces'][number],
  settings: DartGrade,
  at: ShirtPoint,
  path?: {
    clockwise: boolean;
    forward: boolean;
    fixed?: true;
    blend?: true;
    startId: string;
    endId: string;
    points: readonly ShirtPoint[];
    mm: number;
    total: number;
  },
) {
  const { width, length, angle, id, toward } = settings;
  if (![width, length, angle].every(Number.isFinite) || width < 2 || length < 10)
    throw new Error('Use an intake ≥ 2 mm and length ≥ 10 mm.');
  const radians = ((angle % 360) * Math.PI) / 180;
  const common = { id, pieceId: piece.pieceId, widthMm: width };
  const fraction = (p: ShirtPoint) => toPieceFraction(piece, p);
  let dart: ShirtDart;
  if (settings.kind === 'edge') {
    if (!path) throw Error('Choose a mouth interval on the cut.');
    const { forward, fixed } = path;
    const walk = pathOf(path.points, false);
    if (!walk || (!fixed && (path.mm <= width / 2 || path.total - path.mm <= width / 2)))
      throw new Error('Leave room for both legs on the selected cut.');
    const first = fixed ? path.points[0] : pointAt(walk, path.mm - width / 2),
      last = fixed ? path.points.at(-1)! : pointAt(walk, path.mm + width / 2);
    if (fixed) {
      // The centre is the chord midpoint, even for an asymmetric cap.
      at = { x: (first.x + last.x) / 2, y: (first.y + last.y) / 2 };
    }
    const theta =
      Math.atan2(last.y - first.y, last.x - first.x) +
      ((path.clockwise ? -1 : 1) * Math.PI) / 2 +
      radians;
    const tip = { x: at.x + length * Math.cos(theta), y: at.y + length * Math.sin(theta) };
    dart = {
      ...common,
      kind: 'edge',
      style: 'take-in',
      fixedMouth: fixed,
      foldToward: forward ? toward : toward === 'start' ? 'end' : 'start',
      startId: path.startId,
      endId: path.endId,
      ...(path.blend ? { blend: path.blend } : {}),
      mouth: forward ? path.mm / path.total : 1 - path.mm / path.total,
      tip: fraction(tip),
    };
  } else {
    if (length < 20 || settings.widest < 0.1 || settings.widest > 0.9)
      throw new Error('Use length ≥ 20 mm and waist at 10–90%.');
    const end = (sign: number) =>
      fraction({
        x: at.x + (sign * length * Math.cos(radians)) / 2,
        y: at.y + (sign * length * Math.sin(radians)) / 2,
      });
    dart = {
      ...common,
      kind: 'fish-eye',
      top: end(-1),
      bottom: end(1),
      profile: settings.profile,
      widest: settings.widest,
    };
  }
  const projected = projectDart(target, dart);
  const pts = dartPaths(projected);
  const closure =
    dart.kind === 'edge'
      ? foldDartOutline(
          projected.cutOutline ?? piece.contours[0].vertices.map((v) => v.pointMm),
          projected.guide[0],
          [projected.left[0], projected.right[0]],
          dart.foldToward ?? 'start',
        )
      : undefined;
  if (dart.kind === 'edge' && !closure)
    throw new Error('Cannot close this dart on the graded cut.');
  return {
    pts,
    at,
    projected,
    closed: closure?.outline,
    creases: closure && [[closure.fold(projected.guide[0]), closure.fold(projected.left[0])]],
    legs: dart.kind === 'edge' ? [dist(pts[0], pts[1]), dist(pts[1], pts[2])] : [],
  };
}
