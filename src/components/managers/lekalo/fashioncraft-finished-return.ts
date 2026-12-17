import { fashionCraftAttachment, type FashionCraftAttachment } from './fashioncraft-attachment';
import type { FashionCraftInput } from './fashioncraft-input';

type Vec2 = readonly [number, number];
type Face = readonly [number, number, number];
export type FoldGuide = readonly [Vec2, Vec2];
type PleatRole = 'root' | 'outside' | 'inside' | 'turn';
type PleatVertex = Readonly<{
  /** Coordinates on the fitted shell, before lifting the material into its own layer. */
  flat: Vec2;
  /** Original DXF coordinates for the cloth rest lengths and artwork. */
  sourceFlat: Vec2;
  role: PleatRole;
  depthLevel: 0 | 1 | 2;
  /** Position along the authored taper, from the common hem foot to the yoke. */
  t: number;
  host: FashionCraftAttachment;
}>;

export type BackPleatData = Readonly<{
  vertices: readonly PleatVertex[];
  triangles: readonly Face[];
  outerRoot: readonly number[];
  innerRoot: readonly number[];
  turn: readonly number[];
  top: readonly number[];
  foldLengthM: number;
  foldedWidthM: number;
  axis: Readonly<{ outer: FoldGuide; inner: FoldGuide; land: FoldGuide; exposed: FoldGuide }>;
}>;

const rowSpacingM = 0.018;
const hostProjectionToleranceM = 0.0002;
const sub = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
const dot = (a: Vec2, b: Vec2) => a[0] * b[0] + a[1] * b[1];
const cross = (a: Vec2, b: Vec2) => a[0] * b[1] - a[1] * b[0];
const distance = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mix = (a: Vec2, b: Vec2, t: number): Vec2 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
];

export function reflectFold(point: Vec2, [base, end]: FoldGuide): Vec2 {
  const axis = sub(end, base);
  const offset = sub(point, base);
  const scale = (2 * dot(axis, offset)) / dot(axis, axis);
  return [base[0] + scale * axis[0] - offset[0], base[1] + scale * axis[1] - offset[1]];
}

function shellEmbedding(input: FashionCraftInput, pieceId: string) {
  const panel = input.panels.find(({ id }) => id === pieceId);
  if (!panel) throw new Error('The fitted shirt has no back panel for the pleat.');
  const end = panel.vertexStart + panel.vertexCount;
  const faces = input.triangles.filter(([a]) => a >= panel.vertexStart && a < end);
  if (!faces.length) throw new Error('The fitted back panel has no usable cloth faces.');
  const edges = new Map<string, { vertices: Face; i: number; j: number; count: number }>();
  for (const vertices of faces) {
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      const a = vertices[i]!,
        b = vertices[j]!;
      const key = `${Math.min(a, b)}:${Math.max(a, b)}`;
      const old = edges.get(key);
      if (old) old.count++;
      else edges.set(key, { vertices, i, j, count: 1 });
    }
  }
  const boundary = [...edges.values()].filter(({ count }) => count === 1);
  return (point: Vec2): FashionCraftAttachment => {
    try {
      return fashionCraftAttachment(input, pieceId, point);
    } catch {
      // A reflected top point may lie a small fraction of a millimetre past
      // the discretized yoke stitch row. Only project onto the cut boundary.
    }
    let nearest: FashionCraftAttachment | undefined;
    let bestDistance = hostProjectionToleranceM;
    for (const { vertices, i, j } of boundary) {
      const a = input.vertices[vertices[i]!]!.flat,
        b = input.vertices[vertices[j]!]!.flat;
      const span = sub(b, a);
      const length2 = dot(span, span);
      if (length2 <= 1e-14) continue;
      const t = Math.max(0, Math.min(1, dot(sub(point, a), span) / length2));
      const offset = distance(point, mix(a, b, t));
      if (offset >= bestDistance) continue;
      const weights: [number, number, number] = [0, 0, 0];
      weights[i] = 1 - t;
      weights[j] = t;
      nearest = { vertices, weights };
      bestDistance = offset;
    }
    if (!nearest) throw new Error('The authored fold falls outside the fitted back panel.');
    return nearest;
  };
}

/**
 * Restore the take-up of the authored Shirt M knife pleat as two cloth leaves.
 * The visible flap turns into the inner return along guide 58. Their two roots
 * follow the shell, while the top participates in the existing yoke join.
 */
export function prepareFinishedReturn(
  input: FashionCraftInput,
  pieceId: string,
  outer: FoldGuide,
  inner: FoldGuide,
): BackPleatData {
  const [foot] = outer;
  const land: FoldGuide = [foot, reflectFold(outer[1], inner)];
  const foldFlap = (point: Vec2) => reflectFold(reflectFold(point, inner), outer);
  const foldReturn = (point: Vec2) => reflectFold(point, outer);
  const exposed: FoldGuide = [foot, foldReturn(inner[1])];

  const attach = shellEmbedding(input, pieceId);
  const vertices: PleatVertex[] = [];
  const triangles: Face[] = [];
  function addPoint(
    sourceFlat: Vec2,
    flat: Vec2,
    role: PleatRole,
    depthLevel: 0 | 1 | 2,
    t: number,
  ) {
    const index = vertices.length;
    vertices.push({ flat, sourceFlat, role, depthLevel, t, host: attach(flat) });
    return index;
  }
  function addTriangle(a: number, b: number, c: number) {
    const origin = vertices[a]!.sourceFlat;
    const area = cross(sub(vertices[b]!.sourceFlat, origin), sub(vertices[c]!.sourceFlat, origin));
    if (Math.abs(area) <= 1e-10) throw new Error('The back pleat has a degenerate cloth face.');
    triangles.push(area > 0 ? [a, b, c] : [a, c, b]);
  }
  function joinRows(lower: readonly number[], upper: readonly number[]) {
    let a = 0,
      b = 0;
    while (a + 1 < lower.length || b + 1 < upper.length) {
      const canMoveAlongLower = a + 1 < lower.length;
      const nextLowerFirst = (a + 1) / (lower.length - 1) < (b + 1) / (upper.length - 1);
      if (b + 1 === upper.length || (canMoveAlongLower && nextLowerFirst)) {
        addTriangle(lower[a]!, lower[a + 1]!, upper[b]!);
        a++;
      } else {
        addTriangle(lower[a]!, upper[b]!, upper[b + 1]!);
        b++;
      }
    }
  }

  const start = addPoint(foot, foot, 'turn', 0, 0);
  const outerRoot = [start],
    innerRoot = [start],
    turn = [start];
  let previousOutside = [start],
    previousInside = [start];
  const foldLengthM = distance(...outer);
  const foldedWidthM = distance(outer[1], exposed[1]);
  const rowCount = Math.ceil(foldLengthM / rowSpacingM);
  for (let row = 1; row <= rowCount; row++) {
    const t = row / rowCount;
    const root = mix(...outer, t);
    const left = mix(...land, t);
    const rawTurn = mix(...inner, t);
    const foldedTurn = foldReturn(rawTurn);
    const width = distance(root, foldedTurn);
    const sections = width > 0.019 ? 3 : width > 0.01 ? 2 : 1;
    const outside: number[] = [],
      inside: number[] = [];
    for (let column = 0; column < sections; column++) {
      const across = column / sections;
      const rawOutside = mix(left, rawTurn, across);
      const rawInside = mix(root, rawTurn, across);
      outside.push(
        addPoint(rawOutside, foldFlap(rawOutside), column === 0 ? 'root' : 'outside', 2, t),
      );
      inside.push(
        addPoint(rawInside, foldReturn(rawInside), column === 0 ? 'root' : 'inside', 1, t),
      );
    }
    const edge = addPoint(rawTurn, foldedTurn, 'turn', 2, t);
    outside.push(edge);
    inside.push(edge);
    outerRoot.push(outside[0]!);
    innerRoot.push(inside[0]!);
    turn.push(edge);
    joinRows(previousOutside, outside);
    joinRows(previousInside, inside);
    previousOutside = outside;
    previousInside = inside;
  }
  return {
    vertices,
    triangles,
    outerRoot,
    innerRoot,
    turn,
    top: [...new Set([...previousOutside, ...previousInside])],
    foldLengthM,
    foldedWidthM,
    axis: { outer, inner, land, exposed },
  };
}
