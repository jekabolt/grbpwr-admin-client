import { simplify } from 'lib/pattern-import/chains/geom';
import { dist, pathOf, pointAt } from 'lib/grade-map/geom';
import { PATIMPORT } from 'lib/pattern-import/types';
import type { ShirtFixture, ShirtPoint, ShirtSeam, ShirtSide } from './fixture';
import { maximumPatternMarkPoints, toPieceFraction, type PatternMark } from './pattern-marks';
import { seamChains } from './seam-chain';
import { shirtSeamCheckGeometry } from './sewing';

type Piece = ShirtFixture['pieces'][number];
export type TurnSide = 'a' | 'b';

function axis(piece: Piece, path: readonly ShirtPoint[]) {
  const start = path[0],
    end = path.at(-1);
  if (!start || !end || dist(start, end) <= PATIMPORT.snapMm) return;
  const length = dist(start, end);
  const c = (end.x - start.x) / length,
    s = (end.y - start.y) / length;
  const normal = (p: ShirtPoint) => c * (p.y - start.y) - s * (p.x - start.x);
  const depths = piece.contours[0].vertices.map((v) => normal(v.pointMm));
  const inward = Math.sign(Math.max(...depths) + Math.min(...depths));
  if (!inward) return;
  const local = (p: ShirtPoint) => ({
    x: c * (p.x - start.x) + s * (p.y - start.y),
    y: inward * normal(p),
  });
  const point = (p: ShirtPoint) => ({
    x: start.x + p.x * c - p.y * s * inward,
    y: start.y + p.x * s + p.y * c * inward,
  });
  return { local, point, length, id: piece.pieceId };
}

// A whole facing flips onto its neighbour. The two paths must register
// by an isometry, without scaling either pattern or flattening a curve.
export function matchTurn(
  flap: Piece,
  base: Piece,
  a: readonly ShirtPoint[],
  b: readonly ShirtPoint[],
) {
  const source = axis(flap, a),
    target = axis(base, b);
  if (!source || !target || flap.pieceId === base.pieceId) return;
  const x = pathOf(a.map(source.local), false),
    y = pathOf(b.map(target.local), false);
  if (!x || !y || Math.abs(x.total - y.total) > PATIMPORT.snapMm) return;
  for (const t of [...x.cum, ...y.cum]) {
    if (dist(pointAt(x, Math.min(t, x.total)), pointAt(y, Math.min(t, y.total))) > PATIMPORT.snapMm)
      return;
  }
  return { source, target };
}

// A card can preselect the operation. Without a preselection, also
// offer an unambiguous stitched pair spanning a multi-panel edge.
// Merely finding such an edge never enables a fold.
export function bandTurnEdges(f: ShirtFixture) {
  const sheets = f.sheetLayers;
  const rows = sheets?.card?.seams ?? [];
  const marked = rows.filter((r) => r.turnUnderAt);
  if (marked.length) return marked;
  if (!sheets?.rearJunction) return [];
  const candidates = (sheets.stackedEdges ?? []).flatMap((pair) => {
    const row = rows.find((r) => r.seam_key === pair.seamId);
    if (!row || row.status !== 'confirmed' || row.stale || row.review) return [];
    const edges = f.seams.filter((s) => {
      if (s.foldPly || s.stitchOn !== 'sewing') return false;
      const [a, b] = seamChains(s);
      const leaf =
        a.length === 1 && b.length > 1 ? a[0] : b.length === 1 && a.length > 1 ? b[0] : undefined;
      return (
        leaf?.pieceId === pair.upper &&
        leaf.fitSewingSamples &&
        sheets.edgeSections?.has(leaf.fitSewingSamples)
      );
    });
    return edges.length === 1 ? [{ ...row, turnUnderAt: edges[0]!.id }] : [];
  });
  return candidates.length === 2 ? candidates : [];
}

export function pairedBand(f: ShirtFixture, seamId: string) {
  const key = bandTurnEdges(f).find(
    (row) => row.turnUnderAt === seamId && !row.stale && !row.review && row.status === 'confirmed',
  )?.seam_key;
  return (key && f.sheetLayers?.stackedEdges?.find((r) => r.seamId === key)) || undefined;
}

function oriented(side: ShirtSide, reverse = false) {
  const points = [...side.samples];
  return Boolean(side.walkBackward) !== reverse ? points.reverse() : points;
}

export function seamTurnPlan(f: ShirtFixture, seam: ShirtSeam, side: TurnSide) {
  if (seam.zipper || seam.foldPly || seam.id.startsWith('layer:')) return;
  const k = side === 'a' ? 0 : 1;
  const chains = seamChains(seam);
  const who = chains[k];
  if (who.length !== 1) return;
  const leaf = who[0]!;
  const flap = f.pieces.find((p) => p.pieceId === leaf.pieceId);
  if (!flap) return;
  const stack = pairedBand(f, seam.id);
  if (stack) {
    if (stack.upper !== leaf.pieceId || !leaf.fitSewingSamples?.length) return;
    return { flap, points: leaf.fitSewingSamples, stack };
  }
  if (chains[1 - k]!.length !== 1 || seam.stitchOn === 'cut') return;
  const check = shirtSeamCheckGeometry(f, seam);
  if (!check || check.sides.some((chain) => chain.length !== 1)) return;
  const mate = check.sides[1 - k]![0]!;
  const base = f.pieces.find((p) => p.pieceId === mate.pieceId);
  const points = oriented(check.sides[k][0]!);
  const move = base && matchTurn(flap, base, points, oriented(mate, seam.direction === 'reversed'));
  if (!move) return;
  return { flap, points, move };
}

export function seamTurnMarks(f: ShirtFixture, seam: ShirtSeam, side: TurnSide): PatternMark[] {
  const plan = seamTurnPlan(f, seam, side);
  if (!plan) return [];
  const paths = [{ panel: plan.flap, path: plan.points }];
  if (plan.stack) {
    const panel = f.pieces.find((p) => p.pieceId === plan.stack!.lower);
    if (!panel) return [];
    const origin = plan.flap.sourceCenterMm;
    const path = plan.points.map((p) => ({
      x: p.x + panel.sourceCenterMm.x - origin.x,
      y: p.y + panel.sourceCenterMm.y - origin.y,
    }));
    paths.push({ panel, path });
  }
  // Only the visible guide is simplified. The physical axis always
  // follows the full, current sewing path.
  const strokes = paths.map(({ panel, path }) => ({
    panel,
    points: simplify([...path], PATIMPORT.snapMm / 10).map((p) => toPieceFraction(panel, p)),
  }));
  if (strokes.some((s) => s.points.length < 2 || s.points.length > maximumPatternMarkPoints))
    return [];
  return strokes.map(({ panel, points }, i) => ({
    id: 'turn-' + seam.id + '-' + i,
    pieceId: panel.pieceId,
    mode: 'line',
    guideline: true,
    foldGuide: true,
    text: 'Fold inside',
    foldAtSeam: { seamId: seam.id, side, toward: 'inside' },
    points,
  }));
}

export function importedSeamTurns(f: ShirtFixture) {
  return f.seams.flatMap((seam) => {
    if (!f.sheetLayers?.card?.seams.some((r) => r.turnUnderAt === seam.id)) return [];
    const band = pairedBand(f, seam.id);
    return band ? seamTurnMarks(f, seam, seam.sideA.pieceId === band.upper ? 'a' : 'b') : [];
  });
}
