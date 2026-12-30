import { v4 as uuidv4 } from 'uuid';
import { wsLocal } from 'lib/workspace/storage';
import { z } from 'zod';
import { ringStrictlyInside } from 'components/managers/lekalo/vendor/lib/fusing-dxf/spline';
import {
  applyShirtCustomSeams,
  readShirtCustomSeams,
  shirtConstructionFeatures,
  shirtSeamCheckGeometry,
} from './sewing';
import { finishingCutOutlines } from './seam-finish';
import {
  defaultSeamLengthLimits,
  hasNotchWarning,
  seamLengthDiagnostics,
  sewingDifferenceOutsideTolerance,
  type SeamLengthUnit,
} from './seam-length-check';
import { applyShirtDarts, readShirtDarts } from './darts';
import { applyShirtElastic, readElastic } from './elastic';
import { pairShirtPatternSeam } from './fashioncraft-pattern-seams';
import { applyShirtFasteners, readShirtFasteners } from './fasteners';
import { shirtWorkspaceIdentity, type ShirtFixture } from './fixture';
import { sampleWidthStations } from './local-back-width';
import { applyShirtDrawnMarks, readPatternMarks } from './pattern-marks';
import { readConstructionMarks } from './shirt-construction-edits';
import {
  applyShirtPieceEdits,
  mapShirtPieceFeatures,
  readShirtPieceEdits,
  shirtPieceDimensions,
} from './piece-edits';
import { chestPomId, planChestWidth, readShirtChest } from './chest-adjustment';
import { readShirtPoms, shirtChestPom, shirtPomsSchema } from './points-of-measure';
import { linkedPartner } from './symmetry';
import {
  applyWorkspacePattern,
  assertPatternOutline,
  readWorkspacePattern,
  saveWorkspaceBoundaries,
  type WorkspaceBoundaryEdit,
} from './workspace-pieces';

export const sizeEdits = z.record(z.string(), z.object({ independent: z.boolean() }));
export type ShirtSizeRangeEdits = z.infer<typeof sizeEdits>;

export const sizeRangeKey = (base: ShirtFixture) =>
  'lekalo:shirt-size-range:1:' + shirtWorkspaceIdentity(base);
export function readSizeRangeEdits(base: ShirtFixture): ShirtSizeRangeEdits {
  try {
    return sizeEdits.parse(JSON.parse(wsLocal.getItem(sizeRangeKey(base)) ?? '{}'));
  } catch {
    return {};
  }
}

export function readShirtSizeState(raw: ShirtFixture) {
  const geometry = readWorkspacePattern(raw);
  const before = applyWorkspacePattern(raw, geometry);
  const edits = readShirtPieceEdits(before);
  const seams = readShirtCustomSeams(before);
  // Only edits belonging to this size block a batch resize. Inherited
  // turns are evaluated again on the newly projected drawing.
  const independentMarks = readPatternMarks(before);
  const fasteners = readShirtFasteners(before);
  const workspace = shirtWorkspaceIdentity(raw);
  const darts = readShirtDarts(workspace);
  const elastic = readElastic(workspace, before);
  const rebuild = (base: ShirtFixture, nextEdits: typeof edits,override?:typeof independentMarks) => {
    const edited = applyShirtPieceEdits(base, nextEdits);
    const marks = override??readConstructionMarks(edited, { original: raw });
    const withSeams = applyShirtCustomSeams(edited, seams);
    const withMarks = applyShirtDrawnMarks(withSeams, marks);
    const withDarts = applyShirtDarts(applyShirtFasteners(withMarks, fasteners), darts);
    const result = applyShirtElastic(withDarts, marks, elastic);
    return result.seams.some(({ finish }) => finish?.allowances === 'preset')
      ? { ...result, finishingCuts: finishingCutOutlines(result) }
      : result;
  };
  const fixture = rebuild(before, edits);
  const poms = readShirtPoms(fixture);
  return {
    raw,
    geometry,
    edits,
    seams,
    marks: independentMarks,
    fasteners,
    darts,
    elastic,
    fixture,
    poms,
    rebuild,
  };
}

export function projectShirtSizeChest(
  state: ReturnType<typeof readShirtSizeState>,
  delta: number,
  frontShare: number,
) {
  const { raw, fixture, geometry } = state;
  const chest = readShirtChest(fixture);
  if (!Number.isFinite(delta) || !Number.isFinite(frontShare) || frontShare < 0 || frontShare > 100)
    throw new Error('Enter a chest change and a front share between 0 and 100%.');
  if (Math.abs(delta) < 0.02) return { fixture, geometry, edits: state.edits, poms: state.poms };
  const front = (delta * frontShare) / 100;
  const amounts = [front, front, 2 * (delta - front)];
  const changed = new Set(
    chest.frames
      .filter((_, index) => Math.abs(amounts[index]!) > 1e-7)
      .map(({ pieceId }) => pieceId),
  );
  const touches = ({ pieceId }: { pieceId: string }) => changed.has(pieceId);
  if (
    state.marks.some(touches) ||
    state.darts.some(touches) ||
    state.elastic.some(touches) ||
    state.fasteners.some(({ a, b }) => touches(a) || touches(b)) ||
    state.seams.some(({ a, b, aTail, bTail }) =>
      [a, b, ...(aTail ?? []), ...(bTail ?? [])].some(touches),
    ) ||
    [...changed].some(
      (id) =>
        linkedPartner(geometry.symmetryLinks ?? [], id) ||
        state.edits[id]?.moves.length ||
        fixture.authoredInterfacings?.has(id) ||
        fixture.authoredFinishes?.has(id),
    ) ||
    fixture.authoredLayers?.some(
      ({ sourceId, pieceId }) => changed.has(sourceId) || changed.has(pieceId),
    )
  )
    throw new Error(
      'This size has independent construction on an affected panel. Open the size to review it.',
    );
  const boundaries = chest.frames.flatMap((frame, index) => {
    if (!changed.has(frame.pieceId)) return [];
    const { pieceId } = frame;
    const piece = fixture.tableProjection.pieces.find((value) => value.pieceId === pieceId);
    const features = shirtConstructionFeatures(fixture, pieceId);
    if (!piece || !features || piece.contours.some(({ role }) => role === 'hole'))
      throw new Error('An affected pattern is missing a clean cutting outline.');
    const { map, along, levels } = planChestWidth(frame, amounts[index]!);
    const mapped = {
      ...mapShirtPieceFeatures(features, features.pieceLabel ?? pieceId, map),
      grain: features.grain,
    };
    const next = piece.contours.flatMap((contour): WorkspaceBoundaryEdit[] => {
      if (contour.role !== 'cut-boundary' && contour.role !== 'sewing-boundary') return [];
      const stations = sampleWidthStations(contour.vertices, along, levels, map);
      const points = stations.map(({ point }) => point);
      assertPatternOutline(
        points,
        stations.map(({ source }) => source),
      );
      return [
        {
          pieceId,
          role: contour.role,
          points,
          vertexIds: stations.map(({ vertexId }) => vertexId ?? pieceId + ':width:' + uuidv4()),
          ...(contour.role === 'cut-boundary' && { features: mapped }),
        },
      ];
    });
    const cut = next.find(({ role }) => role === 'cut-boundary')?.points;
    const sewing = next.find(({ role }) => role === 'sewing-boundary')?.points;
    if (!cut || !sewing || !ringStrictlyInside(sewing, cut))
      throw new Error('Use a smaller change so the sewing line stays inside the cutting outline.');
    return next;
  });
  const nextGeometry = saveWorkspaceBoundaries(geometry, boundaries);
  const base = applyWorkspacePattern(raw, nextGeometry);
  const edits = { ...state.edits };
  for (const piece of base.pieces.filter(touches)) {
    const prior = edits[piece.pieceId];
    if (prior) edits[piece.pieceId] = { ...prior, ...shirtPieceDimensions(piece), moves: [] };
  }
  const next = state.rebuild(base, edits);
  const after = readShirtChest(next);
  const target = chest.front + chest.back + delta;
  if (
    Math.abs(after.front + after.back - target) > 0.05 ||
    Math.abs(after.front - chest.front - front) > 0.05
  )
    throw new Error(
      'This size cannot reach the requested chest measure with the fixed shoulders and placket.',
    );
  const saved = state.poms.find(({ id }) => id === chestPomId);
  const measure = shirtChestPom(next, state.poms);
  if (!measure)
    throw new Error('The chest measurement could not stay attached to the graded pattern.');
  const edited = {
    ...measure,
    ...saved,
    specMm: {
      ...saved?.specMm,
      [fixture.projection.sizeToken]: target * (saved?.fullRound ? 2 : 1),
    },
  };
  const poms = shirtPomsSchema.parse(
    saved ? state.poms.map((pom) => (pom === saved ? edited : pom)) : [...state.poms, edited],
  );
  return { fixture: next, geometry: nextGeometry, edits, poms };
}

export function checkShirtSize(
  fixture: ShirtFixture,
  unit: SeamLengthUnit = 'mm',
  limit = Number(defaultSeamLengthLimits[unit]),
) {
  const diagnostics = new Map(
    seamLengthDiagnostics(fixture).measured.map((entry) => [entry.seam.id, entry]),
  );
  return fixture.seams.map((seam) => {
    const geometry = shirtSeamCheckGeometry(fixture, seam);
    const diagnostic = diagnostics.get(seam.id);
    const patterns = (diagnostic?.passes ?? [{ seam }]).map(({ seam: pass }) =>
      pairShirtPatternSeam(fixture, pass, 14, pass.stitchOn === 'cut' ? 'cut' : 'sewing'),
    );
    const notchCount = patterns.reduce(
      (n, p) => n + (p.status === 'matched' ? p.pairs.filter(({ notch }) => notch).length : 0),
      0,
    );
    const ambiguous = patterns.find((p) => p.status === 'ambiguous');
    const unpairedNotches = Boolean(ambiguous);
    const lengths = diagnostic?.passes
      ? ([diagnostic.a, diagnostic.b] as const)
      : geometry?.lengths;
    const notchIssue =
      diagnostic?.notches?.message ??
      (ambiguous
        ? ambiguous.message
        : diagnostic && hasNotchWarning(diagnostic, unit, limit)
          ? 'Lengths between matched notches exceed the tolerance.'
          : undefined);
    return {
      seam,
      lengths,
      lengthDeltaMm: diagnostic?.differenceMm,
      notchCount,
      notchIssue,
      unpairedNotches,
      lengthIssue: !diagnostic || sewingDifferenceOutsideTolerance(diagnostic, unit, limit),
    };
  });
}

export function withGradeSizeGeometry(
  fixture: ShirtFixture,
  sizes: ReadonlyMap<string, ShirtFixture>,
): ShirtFixture {
  const gradeContours = new Map(
    [...fixture.gradeContours].map(([id, grade]) => [id, new Map(grade)]),
  );
  const gradeDimensions = new Map(
    [...fixture.gradeDimensions].map(([id, grade]) => [id, new Map(grade)]),
  );
  const gradedFusingSources = new Map(
    [...fixture.gradedFusingSources].map(([id, grade]) => [id, new Map(grade)]),
  );
  for (const [size, grade] of sizes) {
    for (const piece of grade.pieces) {
      const { pieceId } = piece;
      if (!gradeContours.has(pieceId)) continue;
      const features = shirtConstructionFeatures(grade, pieceId);
      gradeContours.get(pieceId)?.set(
        size,
        piece.contours[0].vertices.map(({ pointMm }) => pointMm),
      );
      gradeDimensions.get(pieceId)?.set(size, shirtPieceDimensions(piece));
      const source = gradedFusingSources.get(pieceId);
      if (source && features) {
        source.set(size, {
          ...source.get(size),
          sewing: features.seamAllowance?.sewing ?? source.get(size)?.sewing,
          internals: features.internal.map(({ label, closed, pts }) => ({
            layer: label || 'Internal',
            closed,
            points: pts,
          })),
        });
      }
    }
  }
  return {
    ...fixture,
    chestGradeFixtures: sizes,
    gradeContours,
    gradeDimensions,
    gradedFusingSources,
  };
}
