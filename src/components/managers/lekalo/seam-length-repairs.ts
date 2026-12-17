import { ringSelfIntersects, ringStrictlyInside } from 'components/managers/lekalo/vendor/lib/fusing-dxf/spline';
import { distanceToPolyline } from 'lib/grade-map/geom';
import { areaOf } from 'lib/pattern-import/write/geom';
import { closestOnPolyline } from 'lib/pattern-import/semantics/geom';
import type { ShirtFixture, ShirtPoint, ShirtSeam, ShirtSide } from './fixture';
import { pairShirtPatternSeam } from './fashioncraft-pattern-seams';
import { seamLengthDiagnostics, type SeamLengthDiagnostic } from './seam-length-check';
import { seamSpanBetweenPositions } from './seam-span';
import { draftMMatchRecipes, draftMWorkspaceSha256 } from './shirt-m-notch-data';
import { resolveSide, shirtConstructionFeatures, shirtStitchingContour } from './sewing';
import type { WorkspaceBoundaryEdit } from './workspace-pieces';

export type SleeveCapRepair = {
  pieceId: string;
  seams: readonly ShirtSeam[];
  worstBefore: number;
  worstAfter: number;
};

export type DraftMarkRepair = SleeveCapRepair & { obsoleteMarkIds: readonly string[] };

export type StitchLineChoice = { label: string; points: readonly ShirtPoint[] };

const distance = (a: ShirtPoint, b: ShirtPoint) => Math.hypot(a.x - b.x, a.y - b.y);
const matchesDraftPoint = (point: ShirtPoint, [x, y]: readonly [number, number]) =>
  distance(point, { x, y }) <= 0.024;

function withoutProjectedMarks(fixture: ShirtFixture, seams: ShirtSeam[], markIds: readonly string[]) {
  const pieceFeatures = new Map(Array.from(fixture.pieceFeatures, ([key, features]) => [key, {
    ...features, notches: features.notches.filter(({ markId }) => !markId || !markIds.includes(markId)),
  }]));
  return { ...fixture, seams, pieceFeatures };
}
const endId = (side: ShirtSide, end: boolean) => side.vertexIds[end ? side.vertexIds.length - 1 : 0];
const endpointMatches = (side: ShirtSide, end: boolean, pieceId: string, vertexId?: string) =>
  side.pieceId === pieceId && endId(side, end) === vertexId;

function pairedAt(fixture: ShirtFixture, first: ShirtSide, endA: boolean, second: ShirtSide, endB: boolean) {
  return fixture.seams.some((seam) => {
    if (seam.sideATail?.length || seam.sideBTail?.length || seam.sideA.walkBackward || seam.sideB.walkBackward ||
        seam.sideA.trim || seam.sideB.trim)
      return false;
    return [false, true].some((atEnd) => {
      const otherEnd = seam.direction === 'reversed' ? !atEnd : atEnd;
      return (endpointMatches(seam.sideA, atEnd, first.pieceId, endId(first, endA)) &&
        endpointMatches(seam.sideB, otherEnd, second.pieceId, endId(second, endB))) ||
        (endpointMatches(seam.sideA, atEnd, second.pieceId, endId(second, endB)) &&
        endpointMatches(seam.sideB, otherEnd, first.pieceId, endId(first, endA)));
    });
  });
}

function worstSection(rows: readonly SeamLengthDiagnostic[]) {
  return Math.max(...rows.flatMap(({ differenceMm, notches }) =>
    [Math.abs(differenceMm), ...(notches?.sections?.map(({ differenceMm }) => Math.abs(differenceMm)) ?? [])],
  ));
}

export function suggestSleeveCapRepairs(
  fixture: ShirtFixture,
  measured: readonly SeamLengthDiagnostic[],
): SleeveCapRepair[] {
  const groups = new Map<string, ShirtSeam[]>();
  for (const seam of fixture.seams) {
    if (seam.sideA.pieceId === seam.sideB.pieceId) continue;
    const group = groups.get(seam.sideA.pieceId) ?? [];
    group.push(seam);
    groups.set(seam.sideA.pieceId, group);
  }
  return [...groups].flatMap(([pieceId, group]) => {
    // Limit automatic proposals to a continuous three-run cap with sewn body and underarm junctions.
    if (group.length !== 3 || new Set(group.map(({ sideB }) => sideB.pieceId)).size !== 3 ||
        group.some((seam) => seam.sideATail?.length || seam.sideBTail?.length || seam.zipper ||
          seam.equalLength || seam.proportional || seam.sideA.walkBackward || seam.sideB.walkBackward ||
          seam.stitchOn === 'cut' || seam.sideA.trim || seam.sideB.trim || seam.sideA.range[1] >= 1))
      return [];
    const runs = [...group].sort((a, b) => a.sideA.range[0] - b.sideA.range[0]);
    const [first, middle, last] = runs as [ShirtSeam, ShirtSeam, ShirtSeam];
    if (endId(first.sideA, true) !== endId(middle.sideA, false) ||
        endId(middle.sideA, true) !== endId(last.sideA, false) ||
        !pairedAt(fixture, first.sideA, false, last.sideA, true) ||
        !pairedAt(fixture, first.sideB, first.direction === 'same', middle.sideB, middle.direction === 'reversed') ||
        !pairedAt(fixture, middle.sideB, middle.direction === 'same', last.sideB, last.direction === 'reversed'))
      return [];
    const current = measured.filter(({ seam }) => runs.some(({ id }) => id === seam.id));
    if (current.length !== 3 || !current.some(({ notches }) => notches?.sections?.some(({ differenceMm }) =>
      Math.abs(differenceMm) > 5)))
      return [];
    const piece = fixture.pieces.find((part) => part.pieceId === pieceId)!;
    const vertices = piece.contours[0].vertices;
    const cut = vertices.map(({ pointMm }) => pointMm);
    const start = vertices.findIndex(({ vertexId }) => vertexId === endId(first.sideA, false));
    const end = vertices.findIndex(({ vertexId }) => vertexId === endId(last.sideA, true));
    if (start < 0 || end <= start) return [];
    const marks = (shirtConstructionFeatures(fixture, pieceId)?.notches ?? [])
      .map(({ at }) => closestOnPolyline(at, cut, true))
      .filter(({ d }) => d <= 0.3)
      .map(({ seg, t }) => seg + t)
      .filter((position) => position > start + 1e-6 && position < end - 1e-6)
      .sort((a, b) => a - b)
      .filter((position, i, all) => i === 0 || position - all[i - 1]! > 1e-6);
    if (marks.length !== 3) return [];
    const candidates: SleeveCapRepair[] = [];
    for (let a = 0; a < marks.length - 1; a++) {
      for (let b = a + 1; b < marks.length; b++) {
        const bounds = [start, marks[a]!, marks[b]!, end];
        const spans = bounds.slice(1).map((next, i) => seamSpanBetweenPositions(piece, bounds[i]!, next));
        if (spans.some((span) => !span)) continue;
        let seams: ShirtSeam[];
        try {
          seams = [...runs].reverse().map((seam, i) => ({
            ...seam,
            sideA: resolveSide(fixture, spans[i]!),
            direction: seam.direction === 'same' ? 'reversed' : 'same',
          }));
        } catch {
          continue;
        }
        const after = seamLengthDiagnostics({ ...fixture, seams }).measured;
        if (after.length !== 3 || !after.some(({ notches }) => notches?.sections && notches.sections.length > 1) ||
            after.some(({ notches }) => notches?.message))
          continue;
        const worstAfter = worstSection(after);
        if (worstAfter <= 3) candidates.push({ pieceId, seams, worstBefore: worstSection(current), worstAfter });
      }
    }
    return candidates.length === 1 ? candidates : [];
  });
}

// The saved M draft projected two extra yoke marks when the collar joints were
// outside the shoulder notches. Keep the centre pair and the authored marks.
export function suggestDraftNecklineRepair(
  fixture: ShirtFixture,
  measured: readonly SeamLengthDiagnostic[],
): DraftMarkRepair | undefined {
  if (fixture.sha256 !== draftMWorkspaceSha256) return;
  const recipes = draftMMatchRecipes.filter(({ operationNumber }) => [170, 180, 190].includes(operationNumber));
  const rows = recipes.map(({ id }) => measured.find(({ seam }) => seam.id === id));
  const middle = rows[1];
  if (!middle || middle.differenceMm >= -3) return;
  const pieceId = middle.seam.sideA.pieceId;
  const piece = fixture.pieces.find((part) => part.pieceId === pieceId);
  if (!piece) return;
  for (const [i, recipe] of recipes.entries()) {
    const seam = rows[i]?.seam;
    if (!seam || seam.direction !== recipe.direction || seam.stitchOn !== 'sewing' ||
        seam.sideATail?.length || seam.sideBTail?.length || seam.proportional || seam.equalLength ||
        seam.zipper || seam.plannedRatio !== undefined && seam.plannedRatio !== 1) return;
    if ([seam.sideA, seam.sideB].some((side, j) => {
      const expected = j === 0 ? recipe.a : recipe.b;
      return side.pieceId !== expected.pieceId || side.walkBackward || side.trim ||
        !matchesDraftPoint(side.samples[0]!, expected.cutEnds[0]) ||
        !matchesDraftPoint(side.samples.at(-1)!, expected.cutEnds[1]);
    })) return;
  }
  const cut = piece.contours[0].vertices.map(({ pointMm }) => pointMm);
  const collarMarks = shirtConstructionFeatures(fixture, pieceId)?.notches ?? [];
  const yokeId = middle.seam.sideB.pieceId;
  const yokeMarks = shirtConstructionFeatures(fixture, yokeId)?.notches ?? [];
  const shoulderPairs = [recipes[1]!.pairs[0]!, recipes[1]!.pairs.at(-1)!];
  const stations: number[] = [];
  const obsoleteMarkIds: string[] = [];
  for (const { a, b } of shoulderPairs) {
    const mark = collarMarks.find(({ markId }) => markId === a.id);
    const projected = yokeMarks.find(({ markId }) => markId === b.id);
    if (!mark || !projected || !b.tip || !matchesDraftPoint(mark.at, a.cut) ||
        !matchesDraftPoint(projected.at, b.cut) || !matchesDraftPoint(projected.seg[1], b.tip)) return;
    const { seg, t, d } = closestOnPolyline(mark.at, cut, true);
    if (d > 0.3) return;
    stations.push(seg + t);
    obsoleteMarkIds.push(b.id);
  }
  const firstSide = rows[0]!.seam.sideA;
  const lastSide = rows[2]!.seam.sideA;
  const vertices = piece.contours[0].vertices;
  const start = vertices.findIndex(({ vertexId }) => vertexId === endId(firstSide, false));
  const end = lastSide.range[1] >= 1 ? vertices.length :
    vertices.findIndex(({ vertexId }) => vertexId === endId(lastSide, true));
  const bounds = [start, ...stations, end];
  if (start < 0 || bounds.slice(1).some((value, i) => value <= bounds[i]!)) return;
  const seams: ShirtSeam[] = [];
  for (const [i, row] of rows.entries()) {
    const span = seamSpanBetweenPositions(piece, bounds[i]!, bounds[i + 1]!);
    if (!span) return;
    seams.push({ ...row!.seam, sideA: resolveSide(fixture, span), notchSections: true });
  }
  const after = seamLengthDiagnostics(withoutProjectedMarks(fixture, seams, obsoleteMarkIds)).measured;
  if (after.length !== 3 || after.some(({ notches }) => notches?.sections?.length !== 2)) return;
  const worstAfter = worstSection(after);
  if (worstAfter > 1) return;
  return { pieceId, seams, obsoleteMarkIds, worstBefore: Math.abs(middle.differenceMm), worstAfter };
}

// Only retire the projections generated for the original, swapped armhole
// runs in this draft. Leave user-authored notches and every seam span intact.
export function suggestDraftArmholeMarkRepairs(
  fixture: ShirtFixture,
  measured: readonly SeamLengthDiagnostic[],
): DraftMarkRepair[] {
  if (fixture.sha256 !== draftMWorkspaceSha256) return [];
  return [[110, 120], [140, 150]].flatMap((operations) => {
    const recipes = draftMMatchRecipes.filter(({ operationNumber }) => operations.includes(operationNumber));
    const pieceId = recipes[0]!.a.pieceId;
    const rows = measured.filter(({ seam }) => seam.sideA.pieceId === pieceId && seam.sideB.pieceId !== pieceId);
    if (rows.length !== 3 || rows.some(({ seam, differenceMm }) => Math.abs(differenceMm) > 3 ||
        seam.direction !== 'same' || seam.sideATail?.length || seam.sideBTail?.length || seam.zipper ||
        seam.proportional || seam.equalLength || seam.stitchOn === 'cut' ||
        (seam.plannedRatio !== undefined && seam.plannedRatio !== 1))) return [];
    const obsoleteMarkIds: string[] = [];
    for (const recipe of recipes) {
      const row = rows.find(({ seam }) => seam.id === recipe.id);
      if (!row || row.seam.sideB.pieceId !== recipe.b.pieceId ||
          pairShirtPatternSeam(fixture, row.seam, 14).status !== 'ambiguous') return [];
      const { b } = recipe.pairs[0]!;
      const mark = shirtConstructionFeatures(fixture, recipe.b.pieceId)?.notches.find(({ markId }) => markId === b.id);
      if (!mark || !b.tip || !matchesDraftPoint(mark.at, b.cut) || !matchesDraftPoint(mark.seg[1], b.tip)) return [];
      obsoleteMarkIds.push(b.id);
    }
    const seams = rows.map(({ seam }) => ({ ...seam, notchSections: true as const, stitchOn: 'sewing' as const }));
    const repaired = withoutProjectedMarks(fixture, seams, obsoleteMarkIds);
    for (const seam of seams) {
      const plan = pairShirtPatternSeam(repaired, seam, 14);
      const expectedPairs = recipes.some(({ id }) => id === seam.id) ? 0 : 1;
      if (plan.status !== 'matched' || plan.pairs.filter(({ notch }) => notch).length !== expectedPairs) return [];
    }
    const after = seamLengthDiagnostics(repaired).measured;
    if (after.length !== 3 || worstSection(after) > 1.1) return [];
    return [{ pieceId, seams, obsoleteMarkIds, worstBefore: worstSection(rows), worstAfter: worstSection(after) }];
  });
}

function validInset(points: readonly ShirtPoint[], cut: readonly ShirtPoint[]) {
  return points.length >= 3 && areaOf(points) >= 0.5 * areaOf(cut) &&
    ringStrictlyInside(points, cut) && !ringSelfIntersects(points);
}

export function stitchLineChoices(fixture: ShirtFixture, pieceId: string): StitchLineChoice[] {
  const piece = fixture.pieces.find((part) => part.pieceId === pieceId);
  if (!piece) return [];
  const cut = piece.contours[0].vertices.map(({ pointMm }) => pointMm);
  const internals = shirtConstructionFeatures(fixture, pieceId)?.internal ?? [];
  const choices: StitchLineChoice[] = [];
  function add(label: string, points: readonly ShirtPoint[]) {
    if (!validInset(points, cut) || choices.some((prior) =>
      points.every((point) => distanceToPolyline(point, prior.points, true) <= 0.3) &&
      prior.points.every((point) => distanceToPolyline(point, points, true) <= 0.3),
    )) return;
    choices.push({ label, points });
  }
  internals.forEach(({ closed, pts }, i) => {
    if (closed) add(`DXF internal contour ${i + 1}`, pts);
  });
  for (const other of fixture.pieces) {
    if (other.pieceId === pieceId) continue;
    const stitch = shirtStitchingContour(fixture, other.pieceId);
    if (!stitch) continue;
    const dx = piece.sourceCenterMm.x - other.sourceCenterMm.x;
    const dy = piece.sourceCenterMm.y - other.sourceCenterMm.y;
    const translate = ({ x, y }: ShirtPoint) => ({ x: x + dx, y: y + dy });
    const translatedCut = other.contours[0].vertices.map(({ pointMm }) => translate(pointMm));
    if (!translatedCut.every((point) => distanceToPolyline(point, cut, true) <= 0.15) ||
        !cut.every((point) => distanceToPolyline(point, translatedCut, true) <= 0.15))
      continue;
    const candidate = stitch.map(translate);
    if (!internals.some(({ closed, pts }) => !closed &&
      pts.reduce((length, point, i) => i ? length + distance(point, pts[i - 1]!) : length, 0) >= 20 &&
      pts.every((point) => distanceToPolyline(point, candidate, true) <= 0.3)))
      continue;
    add(`${other.pieceId} · matching cut and DXF fragments`, candidate);
  }
  return choices;
}

export function stitchLineBoundaryEdit(pieceId: string, choice: StitchLineChoice): WorkspaceBoundaryEdit {
  return {
    pieceId, role: 'sewing-boundary', points: [...choice.points],
    vertexIds: choice.points.map((_, i) => `${pieceId}:sewing:${i}`),
  };
}
