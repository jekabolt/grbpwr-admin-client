import { cadTableNotchGroupAnchors, cadTableNotchSegments, type CadTableNotch } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-notch-display-v1';
import { patternImportDxfPhaseECadTablePieceKeyV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import { pairShirtPatternSeam } from './fashioncraft-pattern-seams';
import type { ShirtFixture, ShirtPoint } from './fixture';
import type { SewingNotch } from './pair-sewing-paths';
import { seamChains } from './seam-chain';

function sourceId(notch: CadTableNotch) {
  return notch.markId ?? notch.authoredGroup?.groupId ??
    (notch.ranges.length ? JSON.stringify(notch.ranges.map(({ path, from, to }) => [path, from, to])) : undefined);
}

export function notchCanvasId(pieceId: string, notch: CadTableNotch) {
  const identity = sourceId(notch) ?? [notch.at.x, notch.at.y];
  return notch.markId ?? 'imported-notch:' + JSON.stringify([pieceId, identity]);
}

type Notch = Readonly<{
  id: string;
  pieceId: string;
  point: ShirtPoint;
  sourcePoint: ShirtPoint;
  sourceId?: string;
}>;

export function shirtCanvasNotches(fixture: ShirtFixture) {
  const notches = new Map<string, Notch>();
  for (const { pieceId, pieceLineKey } of fixture.pieces) {
    const key = patternImportDxfPhaseECadTablePieceKeyV1(pieceId, pieceLineKey);
    const features = fixture.pieceFeatures.get(key);
    if (!features) continue;
    const groups = cadTableNotchGroupAnchors(features.notches);
    for (const notch of features.notches) {
      const id = notchCanvasId(pieceId, notch);
      if (notches.has(id)) continue;
      const group = notch.authoredGroup && groups.get(notch.authoredGroup.groupId);
      const anchor = group ? group.anchor : notch.seg[0];
      // The sewing glyph remains visible when the allowance and its duplicate notch are hidden.
      const point = cadTableNotchSegments([anchor, anchor], features.seamAllowance, false, anchor, notch)[0]?.segment[0] ?? anchor;
      notches.set(id, {
        id,
        pieceId,
        point,
        sourcePoint: notch.seamSourceAt ?? notch.at,
        sourceId: sourceId(notch),
      });
    }
  }
  return notches;
}

export function matchedShirtNotches(
  fixture: ShirtFixture,
  notches: ReadonlyMap<string, Notch>,
  selectedId: string | undefined,
) {
  const selected = selectedId && notches.get(selectedId);
  if (!selected) return [];
  const find = (pieceId: string, mark: SewingNotch) =>
    [...notches.values()].find((notch) => notch.pieceId === pieceId && (
      mark.sourceId !== undefined ? notch.sourceId === mark.sourceId :
        Math.hypot(notch.sourcePoint.x - mark.point.x, notch.sourcePoint.y - mark.point.y) < 1e-5
    ));
  return fixture.seams.flatMap((seam) => {
    if (seam.proportional || seam.stitchOn === 'cut' || seam.id.startsWith('layer:')) return [];
    const [chainA, chainB] = seamChains(seam);
    if (![...chainA, ...chainB].some(({ pieceId }) => pieceId === selected.pieceId)) return [];
    const plan = pairShirtPatternSeam(fixture, seam, 1000);
    if (plan.status !== 'matched') return [];
    const matches = new Map<string, { seamId: string; peer: Notch }>();
    for (const { notch } of plan.pairs) {
      if (!notch) continue;
      const a = find(chainA[notch.a.spanIndex]?.pieceId ?? '', notch.a);
      const b = find(chainB[notch.b.spanIndex]?.pieceId ?? '', notch.b);
      const peer: Notch | undefined = a?.id === selectedId ? b : b?.id === selectedId ? a : undefined;
      if (peer && peer.id !== selectedId) matches.set(peer.id, { seamId: seam.id, peer });
    }
    return [...matches.values()];
  });
}
