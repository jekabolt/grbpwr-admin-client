import { patternImportDxfPhaseECadTablePieceKeyV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import type { FashionCraftAttachment } from './fashioncraft-attachment';
import type { FashionCraftInput } from './fashioncraft-input';
import type { ShirtFixture } from './fixture';
import { defaultCollarOuterSeam } from './collar-layers';

export { defaultCollarOuterSeam };

type Triple = FashionCraftAttachment['vertices'];
type Piece = ShirtFixture['pieces'][number];

export type FashionCraftFacingStitch = Readonly<{
  id: string;
  a: FashionCraftAttachment;
  b: FashionCraftAttachment;
}>;

function ringWinding(piece: Piece) {
  const ring = piece.contours[0].vertices;
  return Math.sign(
    ring.reduce((area, { pointMm: a }, i) => {
      const b = ring[(i + 1) % ring.length]!.pointMm;
      return area + a.x * b.y - a.y * b.x;
    }, 0),
  );
}

// Endpoints and direction come from the existing sewing line. Only
// use the physical mesh boundary, including when a cut has an allowance.
function freeEdge(input: FashionCraftInput, seam: string, panel: string) {
  const part = input.panels.find((p) => p.id === panel);
  const pairs = input.seams.find((s) => s.id === seam)?.pairs;
  if (!part || !pairs?.length) throw Error('missing paired seam ' + seam);
  const own = (v: number) => v >= part.vertexStart && v < part.vertexStart + part.vertexCount;
  const stations = pairs.map((pair) => pair.find(own));
  const first = stations[0],
    last = stations.at(-1);
  if (first === undefined || last === undefined || first === last)
    throw Error('missing seam ends on ' + panel);
  const used = new Set(stations);
  type Edge = { from: number; to: number; face: Triple };
  const border = new Map<number, Edge>();
  for (const face of input.triangles) {
    if (!own(face[0])) continue;
    for (let k = 0; k < 3; k++) {
      const from = face[k]!,
        to = face[(k + 1) % 3]!;
      const id = Math.min(from, to) * input.vertices.length + Math.max(from, to);
      if (!border.delete(id)) border.set(id, { from, to, face });
    }
  }
  const adjacent = new Map<number, Edge[]>();
  for (const { from, to, face } of border.values()) {
    for (const [a, b] of [
      [from, to],
      [to, from],
    ] as const) {
      const row = adjacent.get(a) ?? [];
      row.push({ from: a, to: b, face });
      adjacent.set(a, row);
    }
  }
  const routes: Edge[][] = [];
  for (const start of adjacent.get(last) ?? []) {
    const route = [start];
    let edge = start;
    while (edge.to !== first && !used.has(edge.to) && route.length < border.size) {
      const next = adjacent.get(edge.to)?.filter((e) => e.to !== edge.from);
      if (next?.length !== 1) break;
      edge = next[0]!;
      route.push(edge);
    }
    if (edge.to === first) routes.push(route);
  }
  if (routes.length !== 1) throw Error('missing free edge on ' + panel);
  let length = 0;
  const points = routes[0]!.map((edge) => {
    const [x, y] = input.vertices[edge.from]!.flat;
    const [u, v] = input.vertices[edge.to]!.flat;
    const start = length;
    length += Math.hypot(u - x, v - y);
    return { ...edge, start, end: length };
  });
  return (fraction: number): FashionCraftAttachment => {
    const distance = length * fraction;
    const edge = points.find(({ start, end }) => end > start && distance <= end);
    if (!edge || !(fraction > 0 && fraction < 1)) throw Error('invalid stitch on ' + panel);
    const { face, from, to, start, end } = edge;
    const t = (distance - start) / (end - start);
    const weight = (v: number) => (v === from ? 1 - t : v === to ? t : 0);
    return { vertices: face, weights: [weight(face[0]), weight(face[1]), weight(face[2])] };
  };
}

export function prepareFashionCraftCollarFacing(
  fixture: ShirtFixture,
  input: FashionCraftInput,
): readonly FashionCraftFacingStitch[] {
  const stage = fixture.panelLayout?.stage;
  if (!stage?.returnStitches?.length) return [];
  // Removing the parent seam in the editor also removes its return.
  if (!defaultCollarOuterSeam(fixture)) return [];
  const a = freeEdge(input, stage.seam, stage.first);
  const b = freeEdge(input, stage.seam, stage.second);
  return stage.returnStitches.map(([u, v], i) => ({
    id: `${stage.seam}-return-${i + 1}`,
    a: a(u),
    b: b(v),
  }));
}

/** The collar's free neck edge and its marked roll guides, on the upper collar's chart (mm). */
export function collarNeckAndGuides(fixture: ShirtFixture) {
  const outer = defaultCollarOuterSeam(fixture);
  if (!outer) return;
  const shellId = outer.sideA.pieceId;
  const facingId = outer.sideB.pieceId;
  const shell = fixture.pieces.find(({ pieceId }) => pieceId === shellId);
  if (!shell) return;
  const paths = new Set(fixture.panelLayout?.stage?.guidePaths);
  const ring = shell.contours[0].vertices;
  const neck = [
    ...ring
      .filter(({ normalizedArc }) => normalizedArc >= outer.sideA.range[1])
      .map(({ pointMm }) => pointMm),
    ring[0]!.pointMm,
  ];
  const key = patternImportDxfPhaseECadTablePieceKeyV1(shell.pieceId, shell.pieceLineKey);
  const guides = (fixture.pieceFeatures.get(key)?.internal ?? [])
    .filter((line) => line.pts.length > 1 && line.ranges.some(({ path }) => paths.has(path)))
    .map(({ pts }) => pts);
  return {
    pieceId: shellId,
    featureKey: key,
    plies: [shellId, facingId] as const,
    winding: ringWinding(shell) as 1 | -1,
    neck,
    outline: ring.map(({ pointMm }) => pointMm),
    guides,
  };
}
