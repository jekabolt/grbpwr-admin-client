import { patternImportDxfPhaseECadTablePieceKeyV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import type { ShirtFixture, ShirtPoint, ShirtSeam, ShirtSide } from './fixture';
import { mapShirtPieceFeatures } from './piece-edits';
import { seamChains } from './seam-chain';
import { previewShirtStitchingSide, resolveSide, shirtConstructionFeatures, shirtStitchingContour } from './sewing';

const toleranceMm = 0.1;
type Piece = ShirtFixture['pieces'][number];
type Vertex = Piece['contours'][number]['vertices'][number];
type Axis = Readonly<{
  distance: (point: ShirtPoint) => number;
  reflect: (point: ShirtPoint) => ShirtPoint;
  svgTransform: string;
}>;

type CutOnFold = Readonly<{
  axis: Axis;
  piece: Piece;
  reflectedIds: ReadonlyMap<string, string>;
}>;

function foldAxis(a: ShirtPoint, b: ShirtPoint, outline: readonly ShirtPoint[]): Axis | undefined {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length <= toleranceMm) return;
  let nx = (a.y - b.y) / length;
  let ny = (b.x - a.x) / length;
  const distance = (point: ShirtPoint) => (point.x - a.x) * nx + (point.y - a.y) * ny;
  const distances = outline.map(distance);
  if (Math.min(...distances) < -toleranceMm) {
    if (Math.max(...distances) > toleranceMm) return;
    nx = -nx;
    ny = -ny;
  }
  const reflect = (point: ShirtPoint) => {
    const offset = 2 * distance(point);
    return { x: point.x - offset * nx, y: point.y - offset * ny };
  };
  const tx = 2 * (a.x * nx + a.y * ny);
  const xy = 2 * nx * ny;
  return {
    distance,
    reflect,
    svgTransform: `matrix(${1 - 2 * nx * nx} ${xy} ${xy} ${1 - 2 * ny * ny} ${tx * nx} ${-tx * ny})`,
  };
}

/** Return the outer half boundary, including the two ends of the edge that opens out. */
function halfBoundary<T>(ring: readonly T[], onEdge: (point: T) => boolean) {
  const on = ring.map(onEdge);
  const start = on.findIndex((value, i) => value && !on[(i + 1) % on.length]);
  if (start < 0 || !on.some((value, i) => value && on[(i + 1) % on.length])) return;
  const walk = [...ring.slice(start), ...ring.slice(0, start)];
  const end = walk.findIndex((point, i) => i > 0 && onEdge(point));
  if (end < 2 || walk.slice(end).some((point) => !onEdge(point))) return;
  return walk.slice(0, end + 1);
}

const midpoint = (a: ShirtPoint, b: ShirtPoint) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

function expandOutline(outline: readonly ShirtPoint[], axis: Axis) {
  // A generated allowance can project across the fold. Clip it at the fold before reflection.
  const trimmed: ShirtPoint[] = [];
  const add = (point: ShirtPoint) => {
    const last = trimmed.at(-1);
    if (!last || Math.hypot(point.x - last.x, point.y - last.y) > 1e-6) trimmed.push(point);
  };
  for (const [i, a] of outline.entries()) {
    const b = outline[(i + 1) % outline.length]!;
    const da = axis.distance(a),
      db = axis.distance(b);
    if (da >= 0) add(a);
    if (da >= 0 !== db >= 0) {
      const t = da / (da - db);
      add({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  const first = trimmed[0],
    last = trimmed.at(-1);
  if (first && last && Math.hypot(last.x - first.x, last.y - first.y) <= 1e-6) trimmed.pop();
  const nearest = Math.min(...trimmed.map(axis.distance));
  const outer = halfBoundary(
    trimmed,
    (point) => axis.distance(point) <= Math.max(0, nearest) + toleranceMm,
  );
  if (!outer) return;
  const half = outer.map((point, i) =>
    i === 0 || i === outer.length - 1 ? midpoint(point, axis.reflect(point)) : point,
  );
  return [...half, ...half.slice(1, -1).reverse().map(axis.reflect)];
}

export function shirtCutOnFold(fixture: ShirtFixture) {
  const plans = new Map<string, CutOnFold>();
  for (const piece of fixture.pieces) {
    const fold = shirtConstructionFeatures(fixture, piece.pieceId)?.fold;
    if (!fold) continue;
    const [cut, ...otherContours] = piece.contours;
    const axis = foldAxis(
      fold.a,
      fold.b,
      cut.vertices.map(({ pointMm }) => pointMm),
    );
    if (!axis) continue;
    const half = halfBoundary(cut.vertices, ({ pointMm }) => axis.distance(pointMm) <= toleranceMm);
    if (!half) continue;
    const source = half.map((vertex, i) =>
      i === 0 || i === half.length - 1
        ? { ...vertex, pointMm: midpoint(vertex.pointMm, axis.reflect(vertex.pointMm)) }
        : vertex,
    );
    const reflectedIds = new Map<string, string>();
    for (const { vertexId } of source) reflectedIds.set(vertexId, vertexId);
    const reflected = source
      .slice(1, -1)
      .reverse()
      .map((vertex) => {
        const id = `${vertex.vertexId}:fold-copy`;
        reflectedIds.set(vertex.vertexId, id);
        return { ...vertex, vertexId: id, pointMm: axis.reflect(vertex.pointMm) };
      });
    const outline = [...source, ...reflected];
    let total = 0;
    const byArc = outline.map((vertex, ordinal) => {
      const start = total;
      const a = vertex.pointMm,
        b = outline[(ordinal + 1) % outline.length]!.pointMm;
      total += Math.hypot(b.x - a.x, b.y - a.y);
      return { ...vertex, ordinal, start };
    });
    const vertices: Vertex[] = byArc.map(({ start, ...vertex }) => ({
      ...vertex,
      normalizedArc: start / total,
    }));
    const nativeIds = new Set(
      piece.nativeIndices.flatMap((i) => {
        const id = cut.vertices[i]!.vertexId;
        return [id, reflectedIds.get(id)];
      }),
    );
    nativeIds.add(source[0]!.vertexId);
    nativeIds.add(source.at(-1)!.vertexId);
    plans.set(piece.pieceId, {
      axis,
      reflectedIds,
      piece: {
        // Saved attachment and artwork positions are measured in the authored half's bounds.
        ...piece,
        total,
        contours: [{ ...cut, vertices }, ...otherContours],
        nativeIndices: vertices.flatMap(({ vertexId }, i) => (nativeIds.has(vertexId) ? [i] : [])),
      },
    });
  }
  return plans;
}

export function cutOnFoldMirrorsSeam(seam: ShirtSeam, plans: ReadonlyMap<string, CutOnFold>) {
  return (
    !seam.id.startsWith('layer:') &&
    !seam.skipFoldMirror &&
    seamChains(seam)
      .flat()
      .every(({ pieceId }) => plans.has(pieceId))
  );
}

export function cutOnFoldZipperGroups(
  seams: readonly ShirtSeam[],
  plans: ReadonlyMap<string, CutOnFold>,
) {
  const groups = new Map<string, boolean>();
  for (const seam of seams) {
    if (!seam.zipper) continue;
    const { group } = seam.zipper;
    groups.set(group, (groups.get(group) ?? true) && cutOnFoldMirrorsSeam(seam, plans));
  }
  return new Set([...groups].flatMap(([group, mirrors]) => (mirrors ? [group] : [])));
}

export function unfoldShirtForFitting(fixture: ShirtFixture): ShirtFixture {
  const plans = shirtCutOnFold(fixture);
  if (!plans.size) return fixture;
  const pieces = fixture.pieces.map((piece) => plans.get(piece.pieceId)?.piece ?? piece);
  const pieceFeatures = new Map(fixture.pieceFeatures);
  const finishingCuts = fixture.finishingCuts && new Map(fixture.finishingCuts);
  const authoredDartCuts = fixture.authoredDartCuts && new Map(fixture.authoredDartCuts);
  const authoredDarts = fixture.authoredDarts && [...fixture.authoredDarts];
  const authoredHemShells = fixture.authoredHemShells && new Map(fixture.authoredHemShells);
  const authoredHems = fixture.authoredHems && new Map(fixture.authoredHems);
  const authoredEdgeStitches =
    fixture.authoredEdgeStitches && new Map(fixture.authoredEdgeStitches);
  for (const [pieceId, plan] of plans) {
    const key = patternImportDxfPhaseECadTablePieceKeyV1(pieceId, plan.piece.pieceLineKey);
    const features = pieceFeatures.get(key)!;
    const { axis } = plan;
    const copy = mapShirtPieceFeatures(features, features.pieceLabel, axis.reflect);
    const offFold = (point: ShirtPoint) => Math.abs(axis.distance(point)) > toleranceMm;
    const allowance = features.seamAllowance;
    const cut = allowance && expandOutline(allowance.cut, axis);
    const sewing = allowance && expandOutline(allowance.sewing, axis);
    if (allowance && (!cut || !sewing))
      throw new Error('The seam allowance needs a continuous edge at the cut-on-fold line.');
    pieceFeatures.set(key, {
      ...features,
      fold: null,
      internal: [...features.internal, ...copy.internal.filter(({ pts }) => pts.some(offFold))],
      notches: [...features.notches, ...copy.notches.filter(({ at }) => offFold(at))],
      drills: [...features.drills, ...copy.drills.filter(({ at }) => offFold(at))],
      seamAllowance: allowance && cut && sewing ? { ...allowance, cut, sewing } : undefined,
    });
    const finishedCut = finishingCuts?.get(pieceId);
    const unfoldedCut = finishedCut && expandOutline(finishedCut, axis);
    if (finishedCut && !unfoldedCut)
      throw new Error('The finished cut no longer meets the cut-on-fold edge.');
    if (unfoldedCut) finishingCuts?.set(pieceId, unfoldedCut);
    const dartCut = authoredDartCuts?.get(pieceId);
    const unfoldedDartCut = dartCut && expandOutline(dartCut, axis);
    if (dartCut && !unfoldedDartCut)
      throw new Error('The dart cut no longer meets the cut-on-fold edge.');
    if (unfoldedDartCut) authoredDartCuts?.set(pieceId, unfoldedDartCut);
    for (const projected of fixture.authoredDarts ?? []) {
      if (projected.dart.pieceId !== pieceId || ![...projected.left, ...projected.right].some(offFold)) continue;
      authoredDarts?.push({
        ...projected, dart: { ...projected.dart, id: `${projected.dart.id}:fold-copy` },
        left: projected.left.map(axis.reflect), right: projected.right.map(axis.reflect),
        guide: projected.guide.map(axis.reflect), drills: projected.drills.map(axis.reflect),
        cap: projected.cap?.map(axis.reflect), cut: undefined, cutOutline: undefined,
      });
    }
    const hemShell = authoredHemShells?.get(pieceId);
    const unfoldedHem = hemShell && expandOutline(hemShell, axis);
    if (hemShell && !unfoldedHem)
      throw new Error('The finished hem no longer meets the cut-on-fold edge.');
    if (unfoldedHem) authoredHemShells?.set(pieceId, unfoldedHem);
    const hems = authoredHems?.get(pieceId);
    if (hems)
      authoredHems?.set(pieceId, [
        ...hems,
        ...hems
          .filter(({ sewing }) => sewing.some(offFold))
          .map((hem) => ({
            ...hem,
            sewing: [axis.reflect(hem.sewing[0]), axis.reflect(hem.sewing[1])] as const,
            cut: [axis.reflect(hem.cut[0]), axis.reflect(hem.cut[1])] as const,
          })),
      ]);
    const edgeStitches = authoredEdgeStitches?.get(pieceId);
    if (edgeStitches)
      authoredEdgeStitches?.set(pieceId, [
        ...edgeStitches,
        ...edgeStitches
          .filter(({ points }) => points.some(offFold))
          .map((stitch) => ({ ...stitch, points: stitch.points.map(axis.reflect) })),
      ]);
  }
  const unfolded = {
    ...fixture,
    pieces,
    pieceFeatures,
    finishingCuts,
    authoredDartCuts,
    authoredDarts,
    authoredHemShells,
    authoredHems,
    authoredEdgeStitches,
    projection: { ...fixture.projection, pieces },
  };
  function mapSide(side: ShirtSide, reflected: boolean, seam: ShirtSeam) {
    const plan = plans.get(side.pieceId);
    if (!plan) return side;
    const { vertices } = plan.piece.contours[0];
    const ids = reflected
      ? [...side.vertexIds].reverse().map((id) => plan.reflectedIds.get(id))
      : side.vertexIds;
    const from = ids[0],
      to = ids.at(-1);
    const start = vertices.findIndex(({ vertexId }) => vertexId === from);
    const end = vertices.findIndex(({ vertexId }) => vertexId === to);
    if (
      !from ||
      !to ||
      start < 0 ||
      end < 0 ||
      side.samples.every((point) => Math.abs(plan.axis.distance(point)) <= toleranceMm)
    ) {
      throw new Error('Move the seam off the cut-on-fold edge before fitting.');
    }
    const trim = reflected && side.trim ? ([side.trim[1], side.trim[0]] as const) : side.trim;
    const mapped = resolveSide(unfolded, {
      pieceId: side.pieceId,
      from,
      to,
      trim,
      crossesOrigin: end < start || undefined,
      walkBackward: reflected ? !side.walkBackward || undefined : side.walkBackward,
    });
    if (Math.abs(mapped.lengthMm - side.lengthMm) > toleranceMm * 4)
      throw new Error('Keep each seam span on one side of the cut-on-fold edge.');
    if (seam.stitchOn !== 'cut' && (seam.proportional || seam.notchSections) &&
      !shirtConstructionFeatures(fixture, side.pieceId)?.seamAllowance && shirtStitchingContour(fixture, side.pieceId)) {
      // The imported stitching stops at its authored station before the half is reflected.
      const native = previewShirtStitchingSide(fixture, side, 'sewing', seam.proportional);
      if (!native) throw new Error('Cannot resolve this cut span to the imported sewing contour.');
      const fitSewingSamples = reflected ? [...native.samples].reverse().map(plan.axis.reflect) : native.samples;
      return { ...mapped, fitSewingSamples };
    }
    return mapped;
  }
  function mapSeam(seam: ShirtSeam, reflected: boolean): ShirtSeam {
    return {
      ...seam,
      ...(reflected && { id: `${seam.id}:fold-copy`, foldReflection: true as const }),
      sideA: mapSide(seam.sideA, reflected, seam),
      sideB: mapSide(seam.sideB, reflected, seam),
      sideATail: seam.sideATail?.map((side) => mapSide(side, reflected, seam)),
      sideBTail: seam.sideBTail?.map((side) => mapSide(side, reflected, seam)),
    };
  }
  const mirrorable = fixture.seams.filter((seam) => cutOnFoldMirrorsSeam(seam, plans));
  const zipperCopies = cutOnFoldZipperGroups(fixture.seams, plans);
  const seams = [
    ...fixture.seams.map((seam) => mapSeam(seam, false)),
    ...mirrorable.map((seam) => {
      const copy = mapSeam(seam, true);
      return copy.zipper && !zipperCopies.has(copy.zipper.group)
        ? { ...copy, zipper: undefined }
        : copy;
    }),
  ];
  const authoredTopstitches = fixture.authoredTopstitches?.flatMap((mark) => {
    const axis = plans.get(mark.pieceId)?.axis;
    return axis && mark.points.some((point) => axis.distance(point) > toleranceMm)
      ? [mark, { ...mark, id: `${mark.id}:fold-copy`, points: mark.points.map(axis.reflect) }]
      : [mark];
  });
  return { ...unfolded, seams, authoredTopstitches };
}
