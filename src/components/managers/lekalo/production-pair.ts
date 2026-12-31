import { closestOnPolyline } from 'lib/pattern-import/write/geom';
import { dist, lerp } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { checkChangedPieces } from './studio-check';
import type { ShirtPieceEdit, ShirtPieceEdits } from './piece-edits';
import { expectedNotchAnchor, sameCut } from './outline-readback';
import { productionLayers } from './production-layers';
import { allowanceCutPoint, allowanceLayout, allowanceStations } from './seam-allowance';
import { inside, staysInside } from './grading/containment';
import { assertPatternLayers } from './outline-quality';

export type PairMode = 'outside' | 'inside' | 'zero';
export type PairChoice = { mode: PairMode; mm: number };
export type PairChange = (
  id: string,
  choice: PairChoice,
  apply: boolean,
) => {
  preview: ShirtFixture;
  affected: string[];
};
type Layers = ReturnType<typeof productionLayers>;

function layersOf(fixture: ShirtFixture, id: string) {
  const part = fixture.tableProjection.pieces.find((p) => p.pieceId === id);
  if (!part) throw Error('Missing production piece.');
  return productionLayers(fixture, part);
}

export function pairOptions(
  base: ShirtFixture,
  current: ShirtFixture,
  id: string,
  edit?: ShirtPieceEdit,
) {
  const source = layersOf(base, id);
  const layers = layersOf(current, id);
  const profile = edit?.allowanceProfile;
  const fold = layers.features?.fold;
  const piece = current.pieces.find((p) => p.pieceId === id)!;
  const table = current.tableProjection.pieces.find((p) => p.pieceId === id);
  const folds = fold
    ? allowanceLayout(allowanceStations(table, piece.contours[0].vertices), fold).foldEdges
    : [];
  const onFold = folds.length > 0;
  const customFold = profile?.foldEdges?.some(
    (edge) => !folds.some((other) => other.from === edge.from && other.to === edge.to),
  );
  const protectedEdges = !!(
    profile?.edges.length ||
    profile?.corners.length ||
    customFold ||
    edit?.edgeFinishes?.length ||
    current.authoredDartCuts?.has(id) ||
    current.finishingCuts?.has(id) ||
    layers.construction.folds.length ||
    current.authoredDarts?.some((d) => d.dart.pieceId === id && d.dart.kind === 'edge')
  );
  const dual = edit?.moves.some((m) => m.stitch || m.allowanceOnly);
  const native = !source.pendingCut && !!(source.seam || source.features?.seamAllowance);
  const modes: PairMode[] = [];
  const layered = edit?.stitchInsetMm && (dual || edit.allowanceMm || profile);
  const unidentifiedFold = current.nativeHalfFolds?.has(id) && !onFold;
  if (!protectedEdges && !native && !layered) {
    // After committing a direction, resizing must keep the same reference.
    if (!edit?.stitchInsetMm && !unidentifiedFold) modes.push('outside');
    if (!source.pendingCut && !onFold && !unidentifiedFold && !profile && !edit?.allowanceMm)
      modes.push('inside');
    modes.push('zero');
  }
  return {
    layers,
    modes,
    onFold,
    folds,
    native,
    protectedEdges: protectedEdges || !!layered || !!unidentifiedFold,
    width: edit?.stitchInsetMm ?? layers.allowanceMm,
  };
}

export function pairEdit(
  base: ShirtFixture,
  current: ShirtFixture,
  id: string,
  previous: ShirtPieceEdit,
  { mode, mm }: PairChoice,
): ShirtPieceEdit {
  const { modes, onFold, folds } = pairOptions(base, current, id, previous);
  if (!modes.includes(mode)) throw Error('Use Edit contour to preserve the existing construction.');
  if (mode === 'zero' ? mm !== 0 : !(Number.isFinite(mm) && mm >= 0.1 && mm <= 100))
    throw Error('Enter 0.1 to 100 mm. Choose no allowance for 0 mm.');
  return {
    ...previous,
    importStamp: undefined,
    zeroAllowance: mode === 'zero' ? true : undefined,
    stitchInsetMm: mode === 'inside' ? mm : undefined,
    allowanceMm: mode === 'outside' && !onFold ? mm : undefined,
    allowanceProfile:
      mode === 'outside' && onFold
        ? { defaultMm: mm, edges: [], corners: [], foldEdges: folds }
        : undefined,
  };
}

export function pairNotches(layers: Layers, before?: Layers) {
  const { cut, seam } = layers;
  const notches = layers.features?.notches ?? [];
  const anchors = notches.map((n) => expectedNotchAnchor(n, layers));
  return notches.map((n, i) => {
    const at = anchors[i]!;
    const prior = before?.features?.notches[i];
    const from = prior && before && expectedNotchAnchor(prior, before);
    const moved = from && dist(from, at) >= 0.1 ? from : undefined;
    const station = seam && closestOnPolyline(n.seamSourceAt ?? at, seam, true).q;
    const off = closestOnPolyline(at, cut, true).d >= 0.1;
    const collision = anchors.some(
      (p, j) =>
        j !== i &&
        dist(at, p) < 1.5 &&
        (!n.authoredGroup || n.authoredGroup.groupId !== notches[j]?.authoredGroup?.groupId),
    );
    return { at, moved, station, off, collision };
  });
}

// Never infer a zero allowance from coincident outlines or from an empty field.
// Check the actual finished drawing after seams, darts, fasteners and folds.
export function checkPairChange(
  before: ShirtFixture,
  after: ShirtFixture,
  id: string,
  choice: PairChoice,
) {
  const prev = layersOf(before, id);
  const layers = layersOf(after, id);
  const { cut, seam, pendingCut } = layers;
  if (!seam || pendingCut) throw Error('The piece still needs both outlines.');
  assertPatternLayers(cut, seam);
  if (choice.mode === 'zero' && (!after.confirmedZero?.has(id) || !sameCut(cut, seam)))
    throw Error('The cut and stitch lines must coincide at 0 mm.');
  if (choice.mode === 'inside' && !sameCut(cut, prev.cut))
    throw Error('A linked operation would move the original cut.');
  if (
    choice.mode === 'outside' &&
    !sameCut(seam, prev.pendingCut ? prev.cut : prev.seam ?? prev.cut)
  )
    throw Error('A linked operation would move the stitch line.');
  if (
    choice.mode !== 'zero' &&
    (sameCut(cut, seam) ||
      !seam.every(
        (p, i) => inside(p, cut, 0.02) && staysInside(p, seam[(i + 1) % seam.length]!, cut, 0.02),
      ))
  )
    throw Error('The stitch line must stay inside the cut. Review the corners.');
  const marks = pairNotches(layers, prev);
  if (marks.length !== (prev.features?.notches.length ?? 0))
    throw Error('The notch count changed.');
  if (choice.mode === 'outside') {
    // Landing on the new outline is insufficient. A fraction of a lengthened
    // cut can be millimetres away from the original matching station.
    for (const [i, n] of (prev.features?.notches ?? []).entries()) {
      if (!n.markId) continue;
      const mark = before.authoredPatternMarks?.find((m) => m.id === n.markId && m.pieceId === id);
      if (!mark?.edges || mark.notchDistance || mark.stitchOn === 'cut') continue;
      const station = marks[i]?.station;
      if (!station || dist(n.seamSourceAt ?? n.at, station) > 0.1)
        throw Error(
          'Notch ' + (i + 1) + ' would slide along the stitch line. Check its reference.',
        );
    }
  }
  const sourceMiss = prev.pendingCut ? -1 : pairNotches(prev).findIndex((n) => n.off);
  if (sourceMiss >= 0)
    throw Error('Notch ' + (sourceMiss + 1) + ' needs review on the original piece.');
  const error = marks.findIndex((n) => n.off || n.collision);
  if (error !== -1)
    throw Error(
      'Notch ' +
        (error + 1) +
        (marks[error]!.off ? ' misses the cut.' : ' overlaps another notch.') +
        ' Review its placement.',
    );
}

/** Check the full transaction, including mirrored pieces and length locks. */
export function checkPairTransaction(
  base: ShirtFixture,
  before: ShirtFixture,
  after: ShirtFixture,
  edits: ShirtPieceEdits,
  next: ShirtPieceEdits,
  id: string,
  choice: PairChoice,
) {
  const affected = Object.keys(next).filter((key) => next[key] !== edits[key]);
  if (!affected.includes(id)) throw Error('The active piece did not change.');
  for (const key of affected) {
    const prior = edits[key],
      updated = next[key]!;
    if (key !== id) {
      // A seam lock can move a neighbour without changing its allowance.
      if (
        updated.stitchInsetMm === prior?.stitchInsetMm &&
        updated.zeroAllowance === prior?.zeroAllowance &&
        updated.allowanceMm === prior?.allowanceMm &&
        updated.allowanceProfile === prior?.allowanceProfile
      )
        continue;
      if (!pairOptions(base, before, key, prior).modes.includes(choice.mode))
        throw Error(
          'Review the linked allowance on ' + (before.pieceDisplayNames.get(key) ?? key) + '.',
        );
    }
    checkPairChange(before, after, key, choice);
  }
  checkChangedPieces(before, after, new Set(affected));
  return affected;
}

export type PairGuide = { start: ShirtPoint; end: ShirtPoint; label: string };
export function pairGauge(
  layers: Layers,
  notch?: ReturnType<typeof pairNotches>[number],
  at?: ShirtPoint,
): PairGuide | undefined {
  const { cut, seam } = layers;
  if (!seam || layers.pendingCut || seam.length < 3) return;
  const guide = (start: ShirtPoint, end: ShirtPoint) => ({
    start,
    end,
    label: Number(dist(start, end).toFixed(2)) + ' mm',
  });
  if (notch?.station) return guide(notch.station, notch.at);
  if (at) {
    const station = closestOnPolyline(at, seam, true);
    const hit = allowanceCutPoint(station, seam, cut);
    return hit && guide(station.q, hit);
  }
  // Sample the longest non-fold edge. Label the actual gap, not the requested width.
  if (sameCut(cut, seam)) return guide(seam[0]!, seam[0]!);
  const edges = seam
    .map((p, i) => {
      const b = seam[(i + 1) % seam.length]!;
      return { i, point: lerp(p, b, 0.5), length: dist(p, b) };
    })
    .sort((a, b) => b.length - a.length);
  for (const { i, point } of edges) {
    const hit = allowanceCutPoint({ seg: i, q: point }, seam, cut);
    if (hit && dist(point, hit) >= 0.05) return guide(point, hit);
  }
}
