import { Ray, Vector3 } from 'three';
import type { FashionCraftAttachment } from './fashioncraft-attachment';
import { closedHeadSizes } from './sheet-button-support';
import { coveredRow } from './sheet-covered-row';
import type { FashionCraftInput } from './fashioncraft-input';
import { initialFashionCraftPlacements } from './fashioncraft-input';
import type { ShirtFixture } from './fixture';
import { seamChains } from './seam-chain';
import { bandTurnEdges, seamTurnPlan } from './sheet-seam-turn';
import { SELF_GAP } from './gpu-fit/gpu-fit-shared';
import type { ShirtPlacement } from './simulation';
import { samePlacement } from './torso-placement';

type Mesh = Pick<FashionCraftInput, 'vertices' | 'panels' | 'triangles'>;
type Box = { left: number; right: number; bottom: number; top: number; near: number; far: number };
type LayerPair = {
  a: string[];
  b: string[];
  caps?: { id: string; radiusM: number; heightM: number; folded: true; above?: string[] }[];
};

// Prove a separating depth on the actual mesh at every overlap. A
// turned corner elsewhere on the panel does not set the order here.
export function sewingDepth(mesh: Mesh) {
  const boxes = new Map<string, Box[]>();
  const owners: string[] = [];
  for (const { id, vertexStart: start, vertexCount: n } of mesh.panels) {
    for (let i = start; i < start + n; i++) owners[i] = id;
    boxes.set(id, []);
  }
  for (const [i, j, k] of mesh.triangles) {
    const id = owners[i];
    if (!id || id !== owners[j] || id !== owners[k]) continue;
    const x = mesh.vertices[i]!.world,
      y = mesh.vertices[j]!.world,
      z = mesh.vertices[k]!.world;
    boxes.get(id)!.push({
      left: Math.min(x[0], y[0], z[0]),
      right: Math.max(x[0], y[0], z[0]),
      bottom: Math.min(x[1], y[1], z[1]),
      top: Math.max(x[1], y[1], z[1]),
      near: Math.min(x[2], y[2], z[2]),
      far: Math.max(x[2], y[2], z[2]),
    });
  }
  return (a: string, b: string, back: boolean) => {
    const inner = boxes.get(a),
      outer = boxes.get(b);
    if (!inner?.length || !outer?.length) return false;
    let covered = false;
    for (const q of outer) {
      if (back ? q.far >= 0 : q.near <= 0) return false;
      for (const p of inner) {
        if (p.right <= q.left || p.left >= q.right || p.top <= q.bottom || p.bottom >= q.top)
          continue;
        if (back ? p.near <= q.far : p.far >= q.near) return false;
        if (back ? p.far < 0 : p.near > 0) covered = true;
      }
    }
    return covered;
  };
}

// The fronts start in vertical planes. A layer order for the whole
// strip doesn't prove that a particular hole is underneath the cover.
// Test its material point again, including after local remeshing.
export function coversEye(mesh: Mesh, eye: string, cover: string, at: FashionCraftAttachment) {
  const has = (id: string) => {
    const panel = mesh.panels.find((p) => p.id === id);
    return (v: number) =>
      !!panel && v >= panel.vertexStart && v < panel.vertexStart + panel.vertexCount;
  };
  if (!at.vertices.every(has(eye))) return false;
  const center = new Vector3();
  const point = (i: number) => new Vector3().fromArray(mesh.vertices[i]!.world);
  at.vertices.forEach((v, k) => center.addScaledVector(point(v), at.weights[k]!));
  const ray = new Ray(center, new Vector3(0, 0, 1));
  const hit = new Vector3(),
    onCover = has(cover);
  return mesh.triangles.some(
    (t) =>
      t.every(onCover) &&
      !!ray.intersectTriangle(point(t[0]), point(t[1]), point(t[2]), false, hit) &&
      hit.z > center.z,
  );
}

// Verify both planes again on the final mesh. A manual move or wrap
// must never turn a stale guide into a contact against unrelated cloth.
function turnedPairs(f: ShirtFixture, scene: Mesh, placements: readonly ShirtPlacement[]) {
  const pairs: LayerPair[] = [];
  for (const mark of f.authoredPatternMarks ?? []) {
    if (!mark.foldAtSeam) continue;
    const { seamId, side } = mark.foldAtSeam;
    const seam = f.seams.find((s) => s.id === seamId);
    const move = seam && seamTurnPlan(f, seam, side)?.move;
    if (!move || mark.pieceId !== move.source.id) continue;
    const pose = placements.find((p) => p.pieceId === move.target.id);
    if (!pose) continue;
    const { rotationRowMajor: r, translationM: t, sourceOriginM: o } = pose;
    const atDepth = (id: string, depth: number) => {
      const panel = scene.panels.find((p) => p.id === id);
      if (!panel?.vertexCount) return false;
      for (let i = panel.vertexStart; i < panel.vertexStart + panel.vertexCount; i++) {
        const [x, y, z] = scene.vertices[i]!.world;
        const d = (x - t[0]) * r[2] + (y - t[1]) * r[5] + (z - t[2]) * r[8] + o[2];
        if (!(Math.abs(d - depth) < 1e-6)) return false;
      }
      return true;
    };
    if (atDepth(move.source.id, -2 * SELF_GAP) && atDepth(move.target.id, 0))
      pairs.push({ a: [move.source.id], b: [move.target.id] });
  }
  return pairs.length ? pairs : undefined;
}

// A sewing contact permits sliding and separation. Only pass known
// inside/outside pairs of a registered opening, never a global layer level.
export function sheetSewingLayers(
  f: ShirtFixture,
  scene: Mesh & {
    closures?: readonly { id: string; b: FashionCraftAttachment }[];
  },
  placements: readonly ShirtPlacement[],
) {
  const sheets = f.sheetLayers,
    rear = sheets?.rearJunction;
  const manual = turnedPairs(f, scene, placements);
  if (
    !sheets ||
    f.panelLayout ||
    f.layerByPiece?.size ||
    f.authoredLayers?.length ||
    f.pieceHolds ||
    f.authoredPins?.length ||
    f.authoredHems?.size
  )
    return manual;
  const row = coveredRow(f, f.authoredFasteners ?? []);
  if (!row && !rear?.units.size) return manual;
  const defaults = initialFashionCraftPlacements(f);
  if (
    placements.length !== defaults.length ||
    placements.some(
      (p) =>
        !samePlacement(
          p,
          defaults.find((d) => d.pieceId === p.pieceId),
        ),
    )
  )
    return manual;
  const rows = f.seams.filter((s) => !s.foldPly);
  if (
    rear &&
    (rows.length !== rear.seams.length ||
      rear.seams.some((s) => {
        const now = rows.find((t) => t.id === s.id);
        return (
          !now ||
          now.direction !== s.direction ||
          seamChains(s).some((chain, k) => {
            const current = seamChains(now)[k]!;
            return chain.length !== current.length || chain.some((side, j) => side !== current[j]);
          })
        );
      }))
  )
    return manual;
  const inside = sewingDepth(scene);
  const pairs: LayerPair[] = manual ?? [];
  if (row) {
    for (const [k, id] of row.stack.entries()) {
      const above = row.stack.slice(k + 1).filter((t) => inside(id, t, false));
      // Only a closed fastening can support the facing. The closure id
      // follows the remeshed material point even when its triangle changes.
      if (id === row.eye && above.includes(row.facing) && scene.closures?.length) {
        const outer = above.includes(row.cover) && inside(row.facing, row.cover, false);
        const eyes = new Map(
          scene.closures
            .filter((c) => coversEye(scene, row.eye, row.facing, c.b))
            .map((c) => [c.id, c.b] as const),
        );
        const caps = closedHeadSizes(f.authoredFasteners ?? [], new Set(eyes.keys())).map((c) => {
          const covered = outer && coversEye(scene, row.eye, row.cover, eyes.get(c.id)!);
          return { ...c, folded: true as const, ...(covered ? { above: [row.cover] } : {}) };
        });
        if (caps.length) {
          pairs.push({ a: [id], b: [row.facing], caps });
          above.splice(above.indexOf(row.facing), 1);
        }
      }
      if (above.length) pairs.push({ a: [id], b: above });
    }
  }
  if (!rear?.units.size) return pairs.length ? pairs : undefined;
  for (const [back, units] of [
    [true, [...rear.units.values()]],
    [false, rear.sides ?? []],
  ] as const) {
    for (const unit of units) {
      const [host, wall, inner, ...tops] = unit;
      if (
        !host ||
        !wall ||
        !inner ||
        !inside(inner, wall, back) ||
        !inside(inner, host, back) ||
        !inside(wall, host, back)
      )
        continue;
      pairs.push({ a: [inner], b: [wall] }, { a: [inner, wall], b: [host] });
      const shells = tops.filter((t) => inside(inner, t, back));
      if (shells.length) pairs.push({ a: [inner], b: shells });
      for (const stack of sheets.stackedEdges ?? []) {
        const seam = bandTurnEdges(f).find((row) => row.seam_key === stack.seamId)?.turnUnderAt;
        const edge = seam && rows.find((s) => s.id === seam);
        if (
          !edge ||
          !seamChains(edge)
            .flat()
            .some((x) => (tops.length ? tops : [host]).includes(x.pieceId))
        )
          continue;
        const turned = [stack.upper, stack.lower];
        const outside = unit.filter((id) => turned.every((a) => inside(a, id, back)));
        if (outside.length) pairs.push({ a: turned, b: outside });
      }
    }
  }
  return pairs.length ? pairs : undefined;
}
