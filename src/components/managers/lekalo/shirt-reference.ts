import { z } from 'zod';
import { shirtWorkspaceIdentity, type ShirtFixture } from './fixture';
import { backYokePleatPairs, type FashionCraftInput } from './fashioncraft-input';
import { distanceToPolyline } from 'lib/grade-map/geom';
import type { ShirtPlacement } from './simulation';

const roles = ['BP', 'FP_R', 'SL_R', 'SL_L', 'BP_1', 'CLR_3', 'FP_L', 'BP_2', 'CLR_4'] as const;
const role = z.enum(roles);
export const shirtReferenceSchema = z
  .array(z.object({ role, pieceId: z.string().min(1) }))
  .length(roles.length)
  .refine(
    (value) =>
      new Set(value.map(({ role }) => role)).size === roles.length &&
      new Set(value.map(({ pieceId }) => pieceId)).size === roles.length,
  );
export type ShirtReference = z.infer<typeof shirtReferenceSchema>;
export type ShirtReferenceRole = (typeof roles)[number];
export const shirtReferenceRoles: readonly Readonly<{ role: ShirtReferenceRole; label: string }>[] =
  [
    { role: 'FP_R', label: 'Right front' },
    { role: 'FP_L', label: 'Left front' },
    { role: 'BP_1', label: 'Back' },
    { role: 'BP', label: 'Back yoke' },
    { role: 'BP_2', label: 'Yoke facing' },
    { role: 'SL_R', label: 'Right sleeve' },
    { role: 'SL_L', label: 'Left sleeve' },
    { role: 'CLR_3', label: 'Collar facing' },
    { role: 'CLR_4', label: 'Outer collar' },
  ];

export const shirtReferenceKey = (fixture: ShirtFixture) =>
  'lekalo:shirt-reference-pose:1:' + shirtWorkspaceIdentity(fixture);

export function readShirtReference(fixture: ShirtFixture): ShirtReference | undefined {
  try {
    const saved = shirtReferenceSchema.parse(
      JSON.parse(localStorage.getItem(shirtReferenceKey(fixture)) ?? 'null'),
    );
    return saved.every(({ pieceId }) => fixture.pieces.some((piece) => piece.pieceId === pieceId))
      ? saved
      : undefined;
  } catch {
    return undefined;
  }
}

type Vec3 = readonly [number, number, number];
type Vertex = FashionCraftInput['vertices'][number];
type Triangle = readonly [Vertex, Vertex, Vertex];

function inFrame(point: Vec3, pose: ShirtPlacement): Vec3 {
  const [a, b, c, d, e, f, g, h, i] = pose.rotationRowMajor;
  const x = point[0] - pose.translationM[0];
  const y = point[1] - pose.translationM[1];
  const z = point[2] - pose.translationM[2];
  return [a * x + d * y + g * z, b * x + e * y + h * z, c * x + f * y + i * z];
}

function fromFrame([x, y, z]: Vec3, pose: ShirtPlacement): Vec3 {
  const [a, b, c, d, e, f, g, h, i] = pose.rotationRowMajor;
  const [px, py, pz] = pose.translationM;
  return [px + a * x + b * y + c * z, py + d * x + e * y + f * z, pz + g * x + h * y + i * z];
}

function sourcePose(triangles: readonly Triangle[], x: number, y: number, depth: number) {
  let nearest: { triangle: Triangle; weights: Vec3; quality: number } | undefined;
  for (const triangle of triangles) {
    const [[ax, ay], [bx, by], [cx, cy]] = triangle.map(({ flat }) => flat) as [
      Vertex['flat'],
      Vertex['flat'],
      Vertex['flat'],
    ];
    const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(det) < 1e-14) continue;
    const a = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / det;
    const b = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / det;
    const c = 1 - a - b;
    const quality = Math.min(a, b, c);
    if (!nearest || quality > nearest.quality) nearest = { triangle, weights: [a, b, c], quality };
    if (quality >= -1e-8) break;
  }
  if (!nearest) throw new Error('The reference panel has no usable chart triangles.');
  const weights = nearest.weights.map((value) => Math.max(0, value));
  const sum = weights[0]! + weights[1]! + weights[2]!;
  const [a, b, c] = nearest.triangle.map(({ world }) => world) as [Vec3, Vec3, Vec3];
  const axis = (i: 0 | 1 | 2) =>
    (a[i] * weights[0]! + b[i] * weights[1]! + c[i] * weights[2]!) / sum;
  const output: Vec3 = [axis(0), axis(1), axis(2)];
  if (Math.abs(depth) < 1e-8) return output;
  const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  const scale = depth / Math.hypot(nx, ny, nz);
  return [output[0] + nx * scale, output[1] + ny * scale, output[2] + nz * scale] as Vec3;
}

export function applyShirtReferencePose(
  input: FashionCraftInput,
  reference: FashionCraftInput,
  binding: ShirtReference,
  targetFixture: ShirtFixture,
  sourceFixture: ShirtFixture,
  placements: readonly ShirtPlacement[],
  sourcePlacements: readonly ShirtPlacement[],
  signal: AbortSignal,
): FashionCraftInput {
  const vertices = [...input.vertices];
  for (const { role, pieceId } of binding) {
    const target = targetFixture.pieces.find((piece) => piece.pieceId === pieceId)!;
    const source = sourceFixture.pieces.find((piece) => piece.pieceId === role)!;
    const targetPlacement = placements.find((placement) => placement.pieceId === pieceId)!;
    const sourcePlacement = sourcePlacements.find((placement) => placement.pieceId === role)!;
    const targetRange = input.panels.find((panel) => panel.id === pieceId)!;
    const sourceRange = reference.panels.find((panel) => panel.id === role)!;
    const triangles = reference.triangles.flatMap((face): Triangle[] =>
      face[0] >= sourceRange.vertexStart &&
      face[0] < sourceRange.vertexStart + sourceRange.vertexCount
        ? [
            [
              reference.vertices[face[0]]!,
              reference.vertices[face[1]]!,
              reference.vertices[face[2]]!,
            ],
          ]
        : [],
    );
    const bounds = target.cameraMm;
    const chart = source.cameraMm;
    const sx = (chart.maxX - chart.minX) / (bounds.maxX - bounds.minX);
    const sy = (chart.maxY - chart.minY) / (bounds.maxY - bounds.minY);
    for (
      let i = targetRange.vertexStart;
      i < targetRange.vertexStart + targetRange.vertexCount;
      i++
    ) {
      if (i % 64 === 0) signal.throwIfAborted();
      const entry = vertices[i]!;
      const [x, y, z] = inFrame(entry.world, targetPlacement);
      const at = (u: number, v: number, depth: number) => {
        const chartX = chart.minX * 0.001 + (u - bounds.minX * 0.001) * sx;
        const chartY = chart.minY * 0.001 + (v - bounds.minY * 0.001) * sy;
        return fromFrame(
          inFrame(sourcePose(triangles, chartX, chartY, depth), sourcePlacement),
          targetPlacement,
        );
      };
      const position = at(
        x + targetPlacement.sourceOriginM[0],
        y + targetPlacement.sourceOriginM[1],
        z + targetPlacement.sourceOriginM[2],
      );
      const yoke = input.yokeConstruction;
      if (yoke?.back === pieceId) {
        const fraction = Math.max(
          0,
          Math.min(1, (entry.flat[1] - yoke.footM) / (yoke.crownM - yoke.footM)),
        );
        const shift = yoke.offsetM * fraction;
        const rotation = targetPlacement.rotationRowMajor;
        vertices[i] = {
          ...entry,
          world: [
            position[0] - shift * rotation[0],
            position[1] - shift * rotation[3],
            position[2] - shift * rotation[6],
          ],
        };
      } else if (yoke?.facing === pieceId && Math.abs(z) > 1e-8) {
        // The narrow facing enters the seam with a shallow turn to give both
        // allowance layers clearance while the shoulders and yoke settle.
        const open = at(entry.flat[0], entry.flat[1], 0);
        vertices[i] = {
          ...entry,
          world: [
            open[0] + (position[0] - open[0]) * 0.17,
            open[1] + (position[1] - open[1]) * 0.17,
            open[2] + (position[2] - open[2]) * 0.17,
          ],
        };
      } else {
        vertices[i] = { ...entry, world: position };
      }
    }
  }
  const idFor = (role: ShirtReferenceRole) => binding.find((entry) => entry.role === role)!.pieceId;
  const torsoIds = new Set((['FP_R', 'FP_L', 'BP_1', 'BP', 'BP_2'] as const).map(idFor));
  const torsoOperations = targetFixture.seams.filter(
    ({ sideA, sideB }) => torsoIds.has(sideA.pieceId) && torsoIds.has(sideB.pieceId),
  );
  const yokeId = idFor('BP');
  const backId = idFor('BP_1');
  const back = targetFixture.pieces.find(({ pieceId }) => pieceId === backId)!;
  const sourceBack = sourceFixture.pieces.find(({ pieceId }) => pieceId === 'BP_1')!;
  const backJoin = torsoOperations.find(
    ({ sideA, sideB }) =>
      (sideA.pieceId === yokeId && sideB.pieceId === backId) ||
      (sideB.pieceId === yokeId && sideA.pieceId === backId),
  );
  const seams = input.seams.map((seam) => {
    if (!backJoin || seam.id !== backJoin.id || !sourceFixture.backYokePleat || seam.chainMetrics)
      return seam;
    const swapped = backJoin.sideA.pieceId === backId;
    const backSide = swapped ? backJoin.sideA : backJoin.sideB;
    const map = (axis: 'X' | 'Y', value: number) => {
      const source = sourceBack.cameraMm;
      const target = back.cameraMm;
      return (
        target[`min${axis}`] +
        ((value - source[`min${axis}`]) / (source[`max${axis}`] - source[`min${axis}`])) *
          (target[`max${axis}`] - target[`min${axis}`])
      );
    };
    const notches = sourceFixture.backYokePleat.notches.map(({ x, y }) => ({
      x: map('X', x),
      y: map('Y', y),
    }));
    const intake = Math.hypot(notches[0]!.x - notches[2]!.x, notches[0]!.y - notches[2]!.y);
    const excess = backSide.lengthMm - (swapped ? backJoin.sideB : backJoin.sideA).lengthMm;
    if (
      Math.abs(excess - intake) > 10 ||
      notches.some((mark) => distanceToPolyline(mark, backSide.samples, false) > 2)
    )
      return seam;
    const transpose = ([a, b]: readonly [number, number]) => [b, a] as const;
    const ordered = swapped ? seam.pairs.map(transpose) : seam.pairs;
    const pairs = backYokePleatPairs(ordered, input.vertices, notches);
    return { ...seam, pairs: swapped ? pairs.map(transpose) : pairs };
  });
  return {
    ...input,
    vertices,
    seams,
    options: {
      ...input.options,
      closureAfterOperation: torsoOperations.length
        ? Math.max(...torsoOperations.map(({ operationNumber }) => operationNumber))
        : undefined,
      holdPanelsUntilFirstSeam: [idFor('SL_R'), idFor('SL_L')],
      iterations: 16,
      maxSubsteps: 12,
      drapeFrames: 65,
    },
  };
}
