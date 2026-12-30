import { z } from 'zod';
import { finishMaterialSchema } from './finish-material';
import { seamChains } from './seam-chain';
import { seamEdgeStops } from './seam-span';
import { previewShirtSeamSpan } from './sewing';
import { reinforcementPath, reinforcementShape } from './reinforcement';
import type { PatternMark } from './pattern-marks';
import type { ShirtEdgeFinish } from './edge-finishing';
import type { FinishEdge } from './finishing-pick';
import type { ShirtFixture, ShirtPoint } from './fixture';

export const waistbandKinds = [
  'Covered, 1 line',
  'Covered, 2 lines',
  'Covered, 3 lines',
  'Covered, 4 lines',
  'Exposed elastic',
  'Logo elastic',
  'Rib band',
  'Yoga band',
  'Self-fabric band',
] as const;
export type WaistbandKind = (typeof waistbandKinds)[number] | 'Woven band';
export const waistbandStations = ['waist', 'high_hip', 'hip'] as const;
export const waistbandTightness = { Snug: 0.85, Regular: 0.9, Loose: 0.95 } as const;

const hex = z.string().regex(/^#[0-9a-f]{6}$/i);
export const waistbandSchema = z.object({
  article: finishMaterialSchema.optional(),
  id: z.string().min(1),
  kind: z.union([z.enum(waistbandKinds), z.literal('Woven band')]),
  woven: z
    .object({
      make: z.enum(['folded', 'two pieces']),
      overlapMm: z.number().min(0).max(150),
      overlapEnd: z.enum(['start', 'end']),
      opening: z
        .object({ pieceId: z.string().min(1), from: z.string().min(1), to: z.string().min(1) })
        .optional(),
    })
    .optional(),
  widthMm: z.number().min(10).max(130),
  knitCutMm: z.number().positive().finite().optional(),
  stock: z
    .object({
      workingMm: z.number().positive().finite(),
      spliceMm: z.union([z.literal(0), z.literal(20)]),
    })
    .optional(),
  ratio: z.number().min(1).max(4),
  color: hex,
  position: z.enum(waistbandStations).optional(),
  tightness: z.enum(['Snug', 'Regular', 'Loose']).optional(),
  puckers: z.number().min(0).max(100).optional(),
  fabricColor: hex.optional(),
  logo: z.object({
    text: z.string().max(32).regex(/^[\x20-\x7e\u0080-\u{10ffff}]*$/u),
    color: hex.optional(),
  }).optional(),
  construction: z.literal('cut-on').optional(),
  source: z.array(
    z.object({ pieceId: z.string().min(1), from: z.string().min(1), to: z.string().min(1) }),
  ),
});
export type Waistband = z.infer<typeof waistbandSchema>;
export const waistbandLines = (kind: WaistbandKind) =>
  kind.startsWith('Covered') ? Number(kind[9]) : 1;
export const doubledWaistband = (kind: WaistbandKind) =>
  kind === 'Yoga band' || kind === 'Self-fabric band';
export const waistbandElastic = (kind: WaistbandKind) =>
  kind !== 'Woven band' && kind !== 'Rib band' && !doubledWaistband(kind);
export const exposedWaistband = (kind: WaistbandKind) =>
  kind === 'Exposed elastic' || kind === 'Logo elastic';

export function waistbandStock(value: Waistband, edgeLengthMm: number, closed: boolean) {
  return { workingMm: edgeLengthMm / value.ratio, spliceMm: closed ? 20 as const : 0 as const };
}

const bandMaterials: Partial<Record<WaistbandKind, { label: string; preset: 'jersey' | 'stretch' }>> = {
  'Exposed elastic': { label: 'Elastic webbing', preset: 'stretch' },
  'Logo elastic': { label: 'Logo elastic webbing', preset: 'stretch' },
  'Rib band': { label: 'Rib knit', preset: 'jersey' },
  'Yoga band': { label: 'Stretch knit', preset: 'stretch' },
  'Self-fabric band': { label: 'Self fabric', preset: 'jersey' },
};

export function waistbandMaterial(kind: WaistbandKind) {
  return bandMaterials[kind];
}

export function knitWaistbandLength(value: Waistband, edgeLengthMm: number, waistMm?: number) {
  if (value.kind === 'Woven band' || waistbandElastic(value.kind)) return;
  return (
    value.knitCutMm ??
    (waistMm ? Math.min(edgeLengthMm, waistMm * waistbandTightness.Regular) : edgeLengthMm)
  );
}

type Edge = {
  pieceId: string;
  from: string;
  to: string;
  length: number;
  path: readonly ShirtPoint[];
};
export function casingSegments(fixture: ShirtFixture, edge: Edge, band: Waistband): ShirtEdgeFinish[] {
  const ring = fixture.pieces.find(({ pieceId }) => pieceId === edge.pieceId)?.contours[0].vertices;
  const from = ring?.findIndex(({ vertexId }) => vertexId === edge.from) ?? -1;
  const to = ring?.findIndex(({ vertexId }) => vertexId === edge.to) ?? -1;
  if (!ring || from < 0 || to < 0 || from === to) throw new Error('The waistband edge is no longer available.');
  const count = (to - from + ring.length) % ring.length;
  return Array.from({ length: count }, (_, step) => ({
    from: ring[(from + step) % ring.length]!.vertexId,
    to: ring[(from + step + 1) % ring.length]!.vertexId,
    kind: 'elastic-casing',
    widthMm: band.widthMm,
    foldIn3d: true,
    waistbandId: band.id,
  }));
}

export function casingFace(fixture: ShirtFixture, mark: PatternMark) {
  const { waistband, edges, pieceId } = mark;
  if (waistband?.construction !== 'cut-on' || !edges) return;
  const edge = { from: edges[0], to: edges[1] };
  const path = reinforcementPath(fixture, pieceId, edge);
  try {
    const outline = reinforcementShape(fixture, pieceId, {
      kind: 'Tape', edge, widthMm: waistband.widthMm, color: waistband.fabricColor ?? waistband.color,
    }, path);
    return { outline, path, waistband };
  } catch {
    return undefined;
  }
}

type End = 'from' | 'to';
const other = (end: End): End => (end === 'from' ? 'to' : 'from');

export function traceWaistband(fixture: ShirtFixture, selected: FinishEdge) {
  if (selected.hasJoins) throw new Error('Choose a free edge for the waistband.');
  const spans = fixture.seams
    .filter(({ id }) => !id.startsWith('layer:'))
    .map((seam) => ({ seam, sides: seamChains(seam) }));
  const edges = fixture.pieces.flatMap((piece): Edge[] => {
    const ring = piece.contours[0].vertices;
    const stops = seamEdgeStops(piece);
    return stops.flatMap((from, index) => {
      const to = stops[(index + 1) % stops.length]!;
      const low = ring[from]!.normalizedArc,
        high = ring[to]!.normalizedArc + (to <= from ? 1 : 0);
      if (
        spans.some(({ sides }) =>
          sides
            .flat()
            .some(
              ({ pieceId, range: [min, max] }) =>
                pieceId === piece.pieceId &&
                [-1, 0, 1].some(
                  (shift) => Math.min(high, max + shift) > Math.max(low, min + shift) + 1e-8,
                ),
            ),
        )
      )
        return [];
      const a = ring[from]!.vertexId,
        b = ring[to]!.vertexId;
      const span = previewShirtSeamSpan(
        fixture,
        { pieceId: piece.pieceId, from: a, to: b, crossesOrigin: to <= from },
        'sewing',
      );
      return span
        ? [{ pieceId: piece.pieceId, from: a, to: b, length: span.lengthMm, path: span.samples }]
        : [];
    });
  });
  const seed = edges.find(
    ({ pieceId, from, to }) =>
      pieceId === selected.pieceId && from === selected.segments[0] && to === selected.end,
  );
  if (!seed || seed.length < 20) throw new Error('Choose a longer open waistband edge.');
  const port = (side: (typeof fixture.seams)[number]['sideA'], end: End) => {
    const reversed = Boolean(side.walkBackward);
    const first = end === 'from' ? !reversed : reversed;
    if ((side.trim?.[first ? 0 : 1] ?? 0) > 1e-6) return;
    return {
      pieceId: side.pieceId,
      vertex: side.vertexIds[first ? 0 : side.vertexIds.length - 1]!,
    };
  };
  const endpoints = spans.flatMap(({ seam, sides: [a, b] }) =>
    (['from', 'to'] as const).flatMap((side) => {
      const opposite = seam.direction === 'reversed' ? other(side) : side;
      const left = port(side === 'from' ? a[0]! : a.at(-1)!, side);
      const right = port(opposite === 'from' ? b[0]! : b.at(-1)!, opposite);
      return left && right
        ? [
            [left, right],
            [right, left],
          ]
        : [];
    }),
  );
  function adjacent(current: Edge, end: End) {
    const candidates = endpoints.flatMap(([a, b]) =>
      a?.pieceId === current.pieceId && a.vertex === current[end] && b
        ? edges.flatMap((edge) =>
            edge.pieceId !== b.pieceId || edge.length < 20
              ? []
              : (['from', 'to'] as const)
                  .filter((side) => edge[side] === b.vertex)
                  .map((side) => ({ edge, side })),
          )
        : [],
    );
    return candidates.length === 1 ? candidates[0] : undefined;
  }
  const route = [{ edge: seed, reverse: false }];
  const taken = new Set([seed]);
  let closed = false;
  for (const dir of ['to', 'from'] as const) {
    if (closed) break;
    let current = seed,
      end = dir;
    while (route.length < 24) {
      const next = adjacent(current, end);
      if (!next) break;
      if (taken.has(next.edge)) {
        closed ||= next.edge === seed;
        break;
      }
      taken.add(next.edge);
      const entry = {
        edge: next.edge,
        reverse: dir === 'to' ? next.side === 'to' : next.side === 'from',
      };
      if (dir === 'to') route.push(entry);
      else route.unshift(entry);
      current = next.edge;
      end = other(next.side);
    }
  }
  return { route, closed, length: route.reduce((sum, { edge }) => sum + edge.length, 0) };
}
