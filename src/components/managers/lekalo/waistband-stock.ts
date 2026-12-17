import type { ShirtSeamSpan, ShirtCustomSeam } from './sewing';
import type { ShirtEdgeFinish } from './edge-finishing';
import type { WorkspacePatternPiece } from './workspace-pieces';
import { waistbandMaterial, waistbandStock, type Waistband, type traceWaistband } from './waistband';

export function makeWaistbandStock(
  value: Waistband,
  traced: ReturnType<typeof traceWaistband>,
  origin: { x: number; y: number },
) {
  const stock = waistbandStock(value, traced.length, traced.closed);
  const pieceId = 'waistband:' + value.id + ':panel:0';
  const prefix = 'waistband:' + value.id + ':';
  const { x, y } = origin;
  const { widthMm } = value;
  const vertices = traced.route.reduce<number[]>((positions, { edge }, index) => {
    positions.push(index === traced.route.length - 1
      ? stock.workingMm
      : positions.at(-1)! + edge.length / value.ratio);
    return positions;
  }, [0]);
  const lowerIds = vertices.map((_, index) => pieceId + ':lower:' + index);
  const lower = vertices.map((u) => ({ x: x + u, y }));
  const topRight = pieceId + ':top-right';
  const topLeft = pieceId + ':top-left';
  const name = 'Waistband';
  const piece: WorkspacePatternPiece = {
    id: pieceId,
    name,
    outline: [...lower, { x: x + stock.workingMm, y: y + widthMm }, { x, y: y + widthMm }],
    outlineVertexIds: [...lowerIds, topRight, topLeft],
    features: {
      pieceLabel: name,
      materialLabel: waistbandMaterial(value.kind)?.label ?? null,
      quantity: 1,
      fold: null,
      internal: [],
      notches: [],
      drills: [],
      grain: {
        kind: 'grain', origin: 'operator', ranges: [], confidence: 1,
        angleDeg: 0,
        a: { x: x + stock.workingMm * 0.3, y: y + widthMm / 2 },
        b: { x: x + stock.workingMm * 0.7, y: y + widthMm / 2 },
      },
    },
  };
  const b: ShirtSeamSpan = { pieceId, from: lowerIds[0]!, to: lowerIds.at(-1)! };
  const seams: ShirtCustomSeam[] = [];
  if (traced.closed) {
    seams.push({
      id: prefix + 'splice',
      name: 'Join waistband ends',
      direction: 'reversed',
      stitchOn: 'sewing',
      a: { pieceId, from: lowerIds.at(-1)!, to: topRight },
      b: { pieceId, from: topLeft, to: lowerIds[0]!, crossesOrigin: true },
    });
  }
  const spans = traced.route.map(({ edge, reverse }) => ({ edge, reverse }));
  const edgeFinishes: ShirtEdgeFinish[] = stock.spliceMm ? [
    { from: lowerIds.at(-1)!, to: topRight, kind: 'allowance', widthMm: stock.spliceMm / 2 },
    { from: topLeft, to: lowerIds[0]!, kind: 'allowance', widthMm: stock.spliceMm / 2 },
  ] : [];
  return { stock, piece, seams, spans, b, edgeFinishes };
}
