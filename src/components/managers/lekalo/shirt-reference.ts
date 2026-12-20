import { wsLocal } from 'lib/workspace/storage';
import { z } from 'zod';
import assembly from './assembly.json';
import { shirtWorkspaceIdentity, type ShirtFixture } from './fixture';
import type { FashionCraftInput } from './fashioncraft-input';
import type { ShirtPlacement } from './simulation';
import { layoutSchema } from './torso-placement';

// The menu maps the pieces of the selected reference, not a second
// hand-written list of roles. Existing archives store the source id
// under "role" and the target id under "pieceId".
const labels = assembly.panelLayout.labels;
export type ShirtReferenceRole = keyof typeof labels;
export const shirtReferenceRoles = Object.entries(labels).map(([role, label]) => ({
  role: role as ShirtReferenceRole,
  label,
}));
const role = z.enum(Object.keys(labels) as ShirtReferenceRole[]);
export const shirtReferenceSchema = z
  .array(z.object({ role, pieceId: z.string().min(1) }))
  .length(shirtReferenceRoles.length)
  .refine(
    (value) =>
      new Set(value.map(({ role }) => role)).size === value.length &&
      new Set(value.map(({ pieceId }) => pieceId)).size === value.length,
  );
export type ShirtReference = z.infer<typeof shirtReferenceSchema>;

// Same-panel rails are restricted to the pieces that the source
// project wraps around the arms. The target IDs can be entirely new.
export function referenceSleeves(binding?: ShirtReference) {
  const arms = new Set(assembly.panelLayout.arms.map(({ piece }) => piece));
  return new Set(binding?.filter(({ role }) => arms.has(role)).map(({ pieceId }) => pieceId));
}

// A saved reference can supply names for inspection groups, but has no
// authority over the target's layer levels or its closure settings.
export function referenceViews(binding: ShirtReference) {
  const layout = layoutSchema.parse(assembly.panelLayout);
  const mapped = new Map<string, string>(binding.map(({ role, pieceId }) => [role, pieceId]));
  const mapPieces = (ids: string[]) => ids.flatMap((id) => mapped.get(id) ?? []);
  const inspections = layout.inspections?.flatMap((group) => {
    const stack = mapPieces(group.stack);
    if (stack.length !== group.stack.length) return [];
    return [{ ...group, stack, context: group.context && mapPieces(group.context) }];
  });
  const button = layout.buttonRow && mapped.get(layout.buttonRow.button);
  const hole = layout.buttonRow && mapped.get(layout.buttonRow.hole);
  return { inspections, buttonRow: button && hole ? { button, hole } : undefined };
}

export const shirtReferenceKey = (fixture: ShirtFixture) =>
  'lekalo:shirt-reference-pose:1:' + shirtWorkspaceIdentity(fixture);

export function readShirtReference(fixture: ShirtFixture): ShirtReference | undefined {
  try {
    const saved = shirtReferenceSchema.parse(
      JSON.parse(wsLocal.getItem(shirtReferenceKey(fixture)) ?? 'null'),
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
    const targetRange = input.panels.find((panel) => panel.id === pieceId);
    if (!targetRange) continue; // An explicitly skipped piece has no fitted vertices.
    const target = targetFixture.pieces.find((piece) => piece.pieceId === pieceId);
    const source = sourceFixture.pieces.find((piece) => piece.pieceId === role);
    const targetPlacement = placements.find((placement) => placement.pieceId === pieceId);
    const sourcePlacement = sourcePlacements.find((placement) => placement.pieceId === role);
    const sourceRange = reference.panels.find((panel) => panel.id === role);
    if (!source || !target || !sourceRange || !sourcePlacement || !targetPlacement)
      throw new Error(`Missing reference placement for ${labels[role]}.`);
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
      vertices[i] = { ...entry, world: position };
    }
  }
  // Transferring a pose does not change the target's construction,
  // supports, timing, material or solver settings.
  return { ...input, vertices };
}
