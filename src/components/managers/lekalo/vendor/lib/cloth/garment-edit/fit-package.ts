/**
 * Н8 in the fitting screen: an edit becomes a new scene (`libraryEditInput`), the page packs it, and
 * the GPU solver goes on from the cloth it has. These helpers say whether the new package keeps the
 * old mesh (then the solver keeps its position buffer as is) and, when it does not, carry the old
 * positions onto the new mesh by pattern coordinates. Pure functions: no network, no solver.
 */
import type { SolverScene } from './library-input';
import type { GarmentPartMap } from './part-map';
import type { GarmentSnapshot } from './snapshot';

export type FitPackageMeshCheck =
  | Readonly<{
      sameMesh: true;
      /** Vertices whose flat point moved, ascending: their rest lengths change, nothing else. */
      changedVertices: Uint32Array;
    }>
  | Readonly<{ sameMesh: false; problem: string }>;

function flatNumbers(value: unknown, out: number[] = []): number[] {
  if (Array.isArray(value)) for (const item of value) flatNumbers(item, out);
  else if (typeof value === 'number') out.push(value);
  return out;
}

function sameNumbers(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  const left = flatNumbers(a);
  const right = flatNumbers(b);
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

/**
 * Same mesh = same vertex count and numbering (panel ids, order and ranges), same triangles and the
 * same seam pairs. Only then may the solver keep its positions; the flat points may differ.
 */
export function fitPackageMeshCheck(before: SolverScene, after: SolverScene): FitPackageMeshCheck {
  const count = before.vertices.length;
  if (after.vertices.length !== count)
    return { sameMesh: false, problem: `vertex count ${count} → ${after.vertices.length}` };
  if (after.panels.length !== before.panels.length)
    return { sameMesh: false, problem: 'panel count changed' };
  for (const [index, panel] of before.panels.entries()) {
    const next = after.panels[index];
    if (
      next.id !== panel.id ||
      next.vertexStart !== panel.vertexStart ||
      next.vertexCount !== panel.vertexCount
    )
      return { sameMesh: false, problem: `panel ${panel.id}: id or vertex range changed` };
  }
  if (!sameNumbers(before.triangles, after.triangles))
    return { sameMesh: false, problem: 'triangles changed' };
  if (after.seams.length !== before.seams.length)
    return { sameMesh: false, problem: 'seam count changed' };
  for (const [index, seam] of before.seams.entries()) {
    const next = after.seams[index];
    if (next.id !== seam.id || !sameNumbers(seam.pairs, next.pairs))
      return { sameMesh: false, problem: `seam ${seam.id}: pairs changed` };
  }
  const changed: number[] = [];
  for (let index = 0; index < count; index++) {
    const a = before.vertices[index].flat;
    const b = after.vertices[index].flat;
    if (a !== b && (a[0] !== b[0] || a[1] !== b[1])) changed.push(index);
  }
  return { sameMesh: true, changedVertices: Uint32Array.from(changed) };
}

/** Uniform grid over one panel's old flat points, for nearest-point lookups. */
function panelGrid(scene: SolverScene, start: number, count: number) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let index = start; index < start + count; index++) {
    const [x, y] = scene.vertices[index].flat;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  const span = Math.max(maxX - minX, maxY - minY, 1e-9);
  const side = Math.max(1, Math.ceil(Math.sqrt(count)));
  const cell = span / side;
  const cols = Math.max(1, Math.ceil((maxX - minX) / cell) + 1);
  const rows = Math.max(1, Math.ceil((maxY - minY) / cell) + 1);
  const cells: number[][] = Array.from({ length: cols * rows }, () => []);
  const column = (x: number) => Math.min(cols - 1, Math.max(0, Math.floor((x - minX) / cell)));
  const row = (y: number) => Math.min(rows - 1, Math.max(0, Math.floor((y - minY) / cell)));
  for (let index = start; index < start + count; index++) {
    const [x, y] = scene.vertices[index].flat;
    cells[row(y) * cols + column(x)].push(index);
  }
  return function nearest(x: number, y: number): number {
    const cx = column(x);
    const cy = row(y);
    let best = -1;
    let bestDistance = Infinity;
    for (let ring = 0; ring <= Math.max(cols, rows); ring++) {
      for (let gy = cy - ring; gy <= cy + ring; gy++) {
        if (gy < 0 || gy >= rows) continue;
        for (let gx = cx - ring; gx <= cx + ring; gx++) {
          if (gx < 0 || gx >= cols) continue;
          if (Math.max(Math.abs(gx - cx), Math.abs(gy - cy)) !== ring) continue;
          for (const index of cells[gy * cols + gx]) {
            const [px, py] = scene.vertices[index].flat;
            const distance = (px - x) ** 2 + (py - y) ** 2;
            if (distance < bestDistance || (distance === bestDistance && index < best)) {
              best = index;
              bestDistance = distance;
            }
          }
        }
      }
      // Every point of a farther ring is at least `ring * cell` away from the query's cell.
      if (best >= 0 && Math.sqrt(bestDistance) <= ring * cell) break;
    }
    return best;
  };
}

/**
 * Positions for a new mesh from the cloth on the old one (`positions`: xyz per old vertex): each new
 * vertex takes the position of the old vertex nearest to it in pattern coordinates, in the panel
 * with the same id. A panel the old scene lacks starts at the new scene's `world`.
 */
export function carryFitPositions(
  before: SolverScene,
  positions: Float32Array,
  after: SolverScene,
): Float32Array {
  if (positions.length !== before.vertices.length * 3)
    throw new TypeError('positions must hold xyz for every old vertex');
  const out = new Float32Array(after.vertices.length * 3);
  after.vertices.forEach(({ world }, index) => out.set(world, index * 3));
  const old = new Map(before.panels.map((panel) => [panel.id, panel]));
  for (const panel of after.panels) {
    const source = old.get(panel.id);
    if (!source || source.vertexCount <= 0) continue;
    const nearest = panelGrid(before, source.vertexStart, source.vertexCount);
    for (let index = panel.vertexStart; index < panel.vertexStart + panel.vertexCount; index++) {
      const [x, y] = after.vertices[index].flat;
      const from = nearest(x, y);
      out.set(positions.subarray(from * 3, from * 3 + 3), index * 3);
    }
  }
  return out;
}

export type PartMapSceneFit = Readonly<{
  panel: string;
  /** Farthest placed cut point from the panel's nearest mesh point, mm; Infinity when missing. */
  cutOnMeshMaxMm: number;
}>;

/**
 * Does a part map land on this scene's mesh? The map holds no vertex numbers — panel ids, cut
 * points and placements only — so one map serves any mesh density of the same pattern layout. This
 * places each panel's editor outline with the map and measures how far its points fall from the
 * panel's mesh. Cut points are mesh points of the boundary, so a fitting map gives well under 1 mm.
 */
export function partMapSceneFit(
  map: GarmentPartMap,
  snapshot: GarmentSnapshot,
  scene: SolverScene,
): PartMapSceneFit[] {
  const outlines = new Map(snapshot.panels.map((panel) => [panel.id, panel.outline]));
  const panels = new Map(scene.panels.map((panel) => [panel.id, panel]));
  return map.panels.map(({ panel, placement }) => {
    const outline = outlines.get(panel);
    const range = panels.get(panel);
    if (!outline?.length || !range || range.vertexCount <= 0)
      return { panel, cutOnMeshMaxMm: Infinity };
    const nearest = panelGrid(scene, range.vertexStart, range.vertexCount);
    const { a, b, c, d, e, f } = placement;
    let worst = 0;
    for (const [x, y] of outline) {
      const px = a * x + c * y + e;
      const py = b * x + d * y + f;
      const [mx, my] = scene.vertices[nearest(px, py)].flat;
      worst = Math.max(worst, Math.hypot(mx - px, my - py) * 1000);
    }
    return { panel, cutOnMeshMaxMm: worst };
  });
}
