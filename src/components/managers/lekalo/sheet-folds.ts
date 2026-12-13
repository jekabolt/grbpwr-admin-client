import { foldsFromWire } from 'lib/folds/wire';
import { resolveFolds } from 'lib/folds/resolve';
import { fromUV } from 'lib/folds/geom';
import { sideOf } from 'lib/folds/folded';
import { coincidentGroups } from 'lib/folds/coincide';
import { frameOf } from 'lib/seams/frame';
import { sameRunLen } from 'lib/seams/resolve';
import type { AnchorHit } from 'lib/seams/types';
import type { Pt2 } from 'lib/assembly-skeleton/types';
import type { ShirtFixture } from './fixture';
import type { LayerCard } from './sheet-layers';
import { toPieceFraction, type PatternMark } from './pattern-marks';
import { sewingRun, type resolveSheetRuns } from './sheet-runs';

type Runs = ReturnType<typeof resolveSheetRuns>;
type Panel = ShirtFixture['pieces'][number];

export function sheetFolds(card: LayerCard, byLine: Map<string, Panel>, runs: Runs) {
  const { folds } = foldsFromWire(card.pieceFolds?.map((row) => ({ ...row, note: '' })));
  const resolved = resolveFolds(folds, [...runs.byKey.values()], { grainDeg: runs.grainDeg });
  const frame = (key: string) => frameOf(runs.byKey.get(key)!, runs.grainDeg.get(key));
  const marks: PatternMark[] = [];
  const active = folds.flatMap((row) => {
    const piece = byLine.get(row.pieceKey);
    const fold = resolved.folds[row.pieceKey]?.find((f) => f.seq === row.seq);
    if (
      !piece ||
      !fold ||
      !resolved.via[row.foldKey] ||
      (fold.kind !== 'inward' && fold.kind !== 'outward')
    )
      return [];
    const axes = frame(row.pieceKey);
    const a = fromUV(axes, fold.a),
      b = fromUV(axes, fold.b);
    const side = sideOf(a, b, fromUV(axes, fold.flipAt));
    marks.push({
      id: row.foldKey,
      pieceId: piece.pieceId,
      mode: 'line',
      text: 'pre-fold',
      guideline: true,
      foldGuide: true,
      points: [a, b].map(([x, y]) => toPieceFraction(piece, { x, y })),
      clothFold: {
        preFold: true,
        beforeSewing: true,
        angle: 180,
        side,
        toward: fold.kind === 'inward' ? 'inside' : 'outside',
        pressWeight: 1,
      },
    });
    return [{ ...row, line: [fold.a, fold.b] as typeof row.line }];
  });

  // Two opposite edges of a folded panel can be sewn to a single edge.
  // The card editor counts these only once in the length of the seam.
  function stacked(key: string, side: readonly AnchorHit[], mate: readonly AnchorHit[]) {
    if (side.length !== 2 || mate.length !== 1 || !active.length) return false;
    const step = card.operations.find((o) => o.seamKeys?.includes(key));
    if (!step) return false;
    const before = active.filter((f) =>
      card.operations.some(
        (o) => o.foldKeys?.includes(f.foldKey) && o.operationNumber < step.operationNumber,
      ),
    );
    if (!before.length) return false;
    const parts = side.map((hit, i) => {
      const piece = hit.anchor.piece;
      const pts =
        sewingRun(runs.byKey.get(piece)!, hit, false)?.map(({ x, y }): Pt2 => [x, y]) ?? [];
      return { id: String(i), piece, pts, lenMm: hit.lenMm };
    });
    if (!parts.every((p) => p.pts.length > 1 && sameRunLen(p.lenMm, mate[0]!.lenMm))) return false;
    return coincidentGroups(parts, before, frame).length === 1;
  }
  return { marks, stacked };
}
