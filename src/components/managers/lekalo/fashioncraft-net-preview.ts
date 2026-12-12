import { adaptFoldedAssemblyRails, type OriginalFoldSeam } from './authoritative-sewing-rails';
import {
  clipFoldedNetFace,
  prepareNetChart,
  type NetChartCorner,
  type NetChartFace,
  type NetChartFold,
  type NetChartIndices,
  type NetChartPoint,
} from './net-chart';
import {
  planAssemblyWeld,
  renderAssemblyWeld,
  type AssemblySeam,
  type ChartVertex,
  type WeldActivation,
} from './net-assembly-weld';

type NativePanels = readonly Readonly<{
  id: string;
  sourcePieceId?: string;
  vertexStart: number;
  vertexCount: number;
}>[];
type NativeChart = Readonly<{
  vertices: readonly Readonly<{ flat: NetChartPoint }>[];
  triangles: readonly NetChartIndices[];
  panels: NativePanels;
  artworkFold?: NetChartFold & Readonly<{ pieceId: string }>;
}>;

const nativeCorner = (
  vertices: NetChartIndices,
  flat: NetChartFace,
  i: number,
): NetChartCorner => ({
  vertices,
  weights: [Number(i === 0), Number(i === 1), Number(i === 2)],
  flat: flat[i]!,
});

function supportKey({ vertices, weights }: NetChartCorner): string {
  return vertices
    .map((vertex, i) => [vertex, Math.round(weights[i]! * 1e9)] as const)
    .filter(([, weight]) => weight !== 0)
    .sort(([a], [b]) => a - b)
    .map(([vertex, weight]) => `${vertex}:${weight}`)
    .join(',');
}

// Display triangles retain piece-local UVs and attachments in the original native
// triangle. No material vertices, collision surfaces, or rest lengths are changed.
export function prepareFashionCraftNetPreview(
  input: NativeChart,
  activeVertices: number,
  sewingRings: ReadonlyMap<string, readonly NetChartPoint[]>,
  assemblySeams: readonly AssemblySeam[],
  foldedSource?: OriginalFoldSeam,
) {
  const charts = new Map(Array.from(sewingRings, ([id, ring]) => [id, prepareNetChart(ring)]));
  const native: ChartVertex[] = new Array(input.vertices.length);
  const pieceForId = new Map<string, string>();
  const panels = input.panels.filter(({ vertexStart }) => vertexStart < activeVertices);
  for (const { id, sourcePieceId, vertexStart, vertexCount } of input.panels) {
    pieceForId.set(id, sourcePieceId ?? id);
    for (let i = vertexStart; i < vertexStart + vertexCount; i++) {
      native[i] = { panelId: id, flat: input.vertices[i]!.flat };
    }
  }

  const nativeFaces: NetChartIndices[] = [];
  const faceCorners: NetChartCorner[][] = [];
  const displayCorners: NetChartCorner[] = [];
  const base: ChartVertex[] = [];
  const physical: NetChartPoint[] = [];
  const indices: number[] = [];
  const indexBySupport = new Map<string, number>();
  for (const vertices of input.triangles) {
    if (vertices[0] >= activeVertices) continue;
    const owner = native[vertices[0]]!.panelId;
    if (vertices.some((i) => i >= activeVertices || native[i]?.panelId !== owner))
      throw new Error('Invalid FashionCraft display triangle.');
    const flat = vertices.map((i) => native[i]!.flat) as unknown as NetChartFace;
    const chart = charts.get(pieceForId.get(owner)!);
    const fold = input.artworkFold?.pieceId === owner ? input.artworkFold : undefined;
    const faces = chart
      ? fold
        ? clipFoldedNetFace(chart, vertices, flat, fold)
        : chart.clipFace(vertices, flat)
      : [
          [
            nativeCorner(vertices, flat, 0),
            nativeCorner(vertices, flat, 1),
            nativeCorner(vertices, flat, 2),
          ],
        ];
    for (const face of faces) {
      // Work in the original sewing and artwork chart. At the fold, two distinct
      // original material points may have the same physical barycentric carrier.
      const ids = face.map((corner) => {
        const [u, v] = corner.flat;
        const key = `${supportKey(corner)}/${Math.round(u * 1e9)}:${Math.round(v * 1e9)}`;
        const old = indexBySupport.get(key);
        if (old !== undefined) return old;
        const nativeFlat = ([0, 1] as const).map((axis) =>
          corner.weights.reduce((sum, weight, i) => sum + weight * flat[i]![axis], 0),
        ) as unknown as NetChartPoint;
        const endpoint = corner.weights.findIndex((weight) => weight >= 1 - 1e-8);
        const id =
          base.push({
            panelId: owner,
            flat: corner.flat,
            ...(endpoint >= 0 && { nativeEndpoint: corner.vertices[endpoint] }),
          }) - 1;
        physical.push(nativeFlat);
        displayCorners.push(corner);
        indexBySupport.set(key, id);
        return id;
      });
      if (new Set(ids).size < 3) continue;
      indices.push(...ids);
      faceCorners.push([...face]);
      nativeFaces.push(vertices);
    }
  }

  const outlines = new Map(
    Array.from(pieceForId).flatMap(([panel, piece]) => {
      const ring = sewingRings.get(piece);
      return ring ? [[panel, ring] as const] : [];
    }),
  );
  const adapted = adaptFoldedAssemblyRails(
    native,
    outlines,
    assemblySeams,
    input.artworkFold,
    foldedSource,
  );
  const plan = planAssemblyWeld(base, Uint32Array.from(indices), adapted.native, adapted.seams);
  for (const generated of plan.generated) {
    const mix = (axis: 0 | 1) =>
      generated.vertices.reduce(
        (sum, vertex, i) => sum + generated.weights[i]! * physical[vertex]![axis],
        0,
      );
    physical.push([mix(0), mix(1)]);
  }
  const weightsInNativeFace = new Float32Array(plan.indices.length * 3);
  const nativeForDisplayFace: NetChartIndices[] = [];
  for (let start = 0; start < plan.indices.length; start += 3) {
    const parent = plan.parentTriangle[start / 3]!;
    nativeForDisplayFace.push(nativeFaces[parent]!);
    for (let corner = 0; corner < 3; corner++) {
      const vertex = plan.indices[start + corner]!;
      const blend = plan.generated[vertex - plan.baseVertexCount];
      const sourceVertices = blend?.vertices ?? [vertex];
      for (let j = 0; j < sourceVertices.length; j++) {
        const parentStart = parent * 3;
        const ownerCorner =
          indices[parentStart] === sourceVertices[j]
            ? 0
            : indices[parentStart + 1] === sourceVertices[j]
              ? 1
              : indices[parentStart + 2] === sourceVertices[j]
                ? 2
                : -1;
        const source = faceCorners[parent]![ownerCorner]!;
        if (!source) throw new Error('A display vertex has no triangle attachment.');
        for (let k = 0; k < 3; k++) {
          const i = (start + corner) * 3 + k;
          weightsInNativeFace[i] =
            weightsInNativeFace[i]! + source.weights[k]! * (blend?.weights[j] ?? 1);
        }
      }
    }
  }

  const byPanel = new Map(panels.map(({ id }) => [id, [] as number[]]));
  for (let i = 0; i < plan.indices.length; i += 3) {
    const id = plan.vertices[plan.indices[i]!]!.panelId;
    byPanel.get(id)!.push(i / 3);
  }
  const drawTriangles: number[] = [];
  const ranges = panels.flatMap(({ id, sourcePieceId }) => {
    const triangles = byPanel.get(id)!;
    if (!triangles.length) return [];
    const triangleOffset = drawTriangles.length;
    drawTriangles.push(...triangles);
    return [
      {
        panelId: id,
        pieceId: sourcePieceId ?? id,
        triangleOffset,
        triangleCount: triangles.length,
      },
    ];
  });
  const corners = Uint32Array.from(
    drawTriangles.flatMap((face) => [
      plan.indices[face * 3]!,
      plan.indices[face * 3 + 1]!,
      plan.indices[face * 3 + 2]!,
    ]),
  );
  const baseWorld = new Float32Array(displayCorners.length * 3);

  return {
    corners,
    ranges,
    seamCoverage: { checks: adapted.checks, rejected: adapted.rejected, skipped: plan.skipped },
    flat(vertex: number) {
      return plan.vertices[vertex]!.flat;
    },
    physicalFlat(vertex: number) {
      return physical[vertex]!;
    },
    sourceHit(triangleOffset: number, picked: readonly [number, number, number]) {
      const triangle = drawTriangles[triangleOffset / 3]!;
      const vertices = nativeForDisplayFace[triangle]!;
      const at = (i: number) =>
        picked.reduce(
          (sum, weight, k) => sum + weight * weightsInNativeFace[(triangle * 3 + k) * 3 + i]!,
          0,
        );
      const weights = [at(0), at(1), at(2)] as const;
      const total = weights[0] + weights[1] + weights[2];
      return {
        vertices,
        weights: [weights[0] / total, weights[1] / total, weights[2] / total] as const,
      };
    },
    render(
      getWorld: (vertex: number, axis: number) => number,
      activation: WeldActivation,
      frozenPanels?: ReadonlyMap<string, Float32Array>,
    ) {
      for (const [i, { vertices, weights }] of displayCorners.entries()) {
        const out = i * 3;
        for (let axis = 0; axis < 3; axis++)
          baseWorld[out + axis] =
            weights[0] * getWorld(vertices[0], axis) +
            weights[1] * getWorld(vertices[1], axis) +
            weights[2] * getWorld(vertices[2], axis);
      }
      return renderAssemblyWeld(plan, baseWorld, activation, frozenPanels);
    },
  };
}
