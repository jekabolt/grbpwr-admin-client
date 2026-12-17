/**
 * Display only: the extra lift that keeps the mannequin from showing through a drawn cloth face.
 *
 * The solver keeps every cloth vertex outside the body, and the display lift raises each one a little
 * more; but a flat face between such vertices still cuts a convex part of the body (the shoulder, the
 * upper arm) wherever the face is wider than the body is flat. There the mannequin is drawn in front of
 * the cloth and reads as a hole. For every body vertex that lies outside a cloth face it should be
 * under, apply only shallow corrections consistent with the local side of the body.
 * A sewn group (the two sides of a seam pair) takes its largest raise, so a seam does not part.
 */

type Vec3 = readonly [number, number, number];

const BODY_CELL_M = 0.03;

// The 27-cell search always contains the nearest point within one cell's
// width. Beyond that radius a neighbour can disappear at any cell boundary.
// Ease out the existing offset before that can reverse overlapping layers.
export function displayLiftWeight(distanceM: number) {
  // Keep the full correction in the inner third nearest the body.
  const t = Math.max(0, Math.min(1, (BODY_CELL_M - distanceM) / ((BODY_CELL_M * 2) / 3)));
  return t * t * (3 - 2 * t);
}

/** Candidate points in the existing 3 cm neighbourhood, in the same order as
 * visiting the 27 cells for every cloth vertex. The body is fixed for one fit.
 * Keep the order, including ties on a plane of symmetry. */
export function nearestBodyVertex(body: { vertices: readonly Vec3[] }) {
  const cell = BODY_CELL_M;
  const key = (x: number, y: number, z: number) => `${x},${y},${z}`;
  const grid = new Map<string, { x: number; y: number; z: number; points: Vec3[] }>();
  for (const point of body.vertices) {
    const x = Math.floor(point[0] / cell);
    const y = Math.floor(point[1] / cell);
    const z = Math.floor(point[2] / cell);
    const at = key(x, y, z);
    const bucket = grid.get(at);
    if (bucket) bucket.points.push(point);
    else grid.set(at, { x, y, z, points: [point] });
  }
  const nearby = new Map<string, Vec3[]>();
  for (let dx = -1; dx <= 1; dx++)
    for (let dy = -1; dy <= 1; dy++)
      for (let dz = -1; dz <= 1; dz++)
        for (const { x, y, z, points } of grid.values()) {
          const at = key(x - dx, y - dy, z - dz);
          const list = nearby.get(at);
          if (list) {
            for (const point of points) list.push(point);
          } else nearby.set(at, points.slice());
        }

  return (x: number, y: number, z: number) => {
    const points = nearby.get(
      key(Math.floor(x / cell), Math.floor(y / cell), Math.floor(z / cell)),
    );
    if (!points) return;
    let best: Vec3 | undefined;
    let bestDistance = Infinity;
    for (const point of points) {
      const distance = (x - point[0]) ** 2 + (y - point[1]) ** 2 + (z - point[2]) ** 2;
      if (distance < bestDistance) {
        best = point;
        bestDistance = distance;
      }
    }
    return best;
  };
}

export type BodyClearance = (
  /** The drawn cloth, xyz per vertex, its display lift already in. */
  positions: Float32Array,
  triangles: readonly (readonly number[])[],
  /** Unit directions each vertex is lifted along (either way: the side off the body is taken). */
  liftNormals: Float32Array,
  sewnPairs: readonly { readonly pairs: readonly (readonly [number, number])[] }[],
  /** Existing signed display offset at each vertex, before this correction. */
  liftSide?: Float32Array,
) => Float32Array | undefined;

/** Area-weighted vertex normals of the body, outward as its triangles wind. */
function bodyVertexNormals(vertices: readonly Vec3[], triangles: readonly Vec3[]) {
  const normals = new Float32Array(vertices.length * 3);
  for (const [a, b, c] of triangles) {
    const p = vertices[a]!,
      q = vertices[b]!,
      r = vertices[c]!;
    const e1 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
    const e2 = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
    const n = [
      e1[1]! * e2[2]! - e1[2]! * e2[1]!,
      e1[2]! * e2[0]! - e1[0]! * e2[2]!,
      e1[0]! * e2[1]! - e1[1]! * e2[0]!,
    ];
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) normals[v * 3 + k]! += n[k]!;
  }
  for (let v = 0; v < vertices.length; v++) {
    const length = Math.hypot(normals[v * 3]!, normals[v * 3 + 1]!, normals[v * 3 + 2]!);
    if (length) for (let k = 0; k < 3; k++) normals[v * 3 + k]! /= length;
  }
  return normals;
}

export function bodyClearance(body: {
  vertices: readonly Vec3[];
  triangles: readonly Vec3[];
}): BodyClearance {
  const normals = bodyVertexNormals(body.vertices, body.triangles);
  const insideBody = (x: number, y: number, z: number) => {
    let best = -1;
    let bestDistance = Infinity;
    for (let index = 0; index < body.vertices.length; index++) {
      const point = body.vertices[index]!;
      const dy = (y - point[1]) ** 2;
      if (dy >= bestDistance) continue;
      const distance = (x - point[0]) ** 2 + dy + (z - point[2]) ** 2;
      if (distance < bestDistance) {
        best = index;
        bestDistance = distance;
      }
    }
    if (best < 0) return false;
    const [bx, by, bz] = body.vertices[best]!;
    return (
      (x - bx) * normals[best * 3]! +
        (y - by) * normals[best * 3 + 1]! +
        (z - bz) * normals[best * 3 + 2]! <
      0
    );
  };
  // Store the origin and two edges of each triangle once per frame. Use
  // doubles to keep the same ray intersections, including exact edge hits.
  let edges = new Float64Array(0);
  return (positions, triangles, liftNormals, sewnPairs, liftSide) => {
    if (edges.length < triangles.length * 9) edges = new Float64Array(triangles.length * 9);
    const vertexCount = positions.length / 3;
    // the grid's cell is the longest drawn edge: a face then spans at most two cells per axis
    let cell = 0;
    for (const face of triangles)
      for (let k = 0; k < 3; k++) {
        const a = face[k]! * 3,
          b = face[(k + 1) % 3]! * 3;
        cell = Math.max(
          cell,
          Math.hypot(
            positions[a]! - positions[b]!,
            positions[a + 1]! - positions[b + 1]!,
            positions[a + 2]! - positions[b + 2]!,
          ),
        );
      }
    if (!(cell > 0) || !Number.isFinite(cell)) return;
    // Pack the three signed cell coordinates into one exact integer for
    // normal-sized charts. Outside that range keep distinct string keys.
    const key = (x: number, y: number, z: number) =>
      x >= -512 && x < 512 && y >= -512 && y < 512 && z >= -512 && z < 512
        ? (x * 1024 + y) * 1024 + z
        : `${x},${y},${z}`;
    const grid = new Map<number | string, number[]>();
    for (let index = 0; index < triangles.length; index++) {
      const face = triangles[index]!;
      const a = face[0]! * 3,
        b = face[1]! * 3,
        c = face[2]! * 3;
      const base = index * 9;
      for (let k = 0; k < 3; k++) {
        const coordinate = positions[a + k]!;
        edges[base + k] = coordinate;
        edges[base + 3 + k] = positions[b + k]! - coordinate;
        edges[base + 6 + k] = positions[c + k]! - coordinate;
      }
      const x0 = Math.floor(Math.min(positions[a]!, positions[b]!, positions[c]!) / cell);
      const x1 = Math.floor(Math.max(positions[a]!, positions[b]!, positions[c]!) / cell);
      const y0 = Math.floor(
        Math.min(positions[a + 1]!, positions[b + 1]!, positions[c + 1]!) / cell,
      );
      const y1 = Math.floor(
        Math.max(positions[a + 1]!, positions[b + 1]!, positions[c + 1]!) / cell,
      );
      const z0 = Math.floor(
        Math.min(positions[a + 2]!, positions[b + 2]!, positions[c + 2]!) / cell,
      );
      const z1 = Math.floor(
        Math.max(positions[a + 2]!, positions[b + 2]!, positions[c + 2]!) / cell,
      );
      for (let x = x0; x <= x1; x++)
        for (let y = y0; y <= y1; y++)
          for (let z = z0; z <= z1; z++) {
            const at = key(x, y, z);
            const list = grid.get(at);
            if (list) list.push(index);
            else grid.set(at, [index]);
          }
    }

    const raise = new Float32Array(vertexCount);
    let raised = false;
    for (let v = 0; v < body.vertices.length; v++) {
      const q = body.vertices[v]!;
      const faces = grid.get(
        key(Math.floor(q[0] / cell), Math.floor(q[1] / cell), Math.floor(q[2] / cell)),
      );
      if (!faces) continue;
      // inward from the body vertex: a face met there lies under the body's surface
      const dx = -normals[v * 3]!,
        dy = -normals[v * 3 + 1]!,
        dz = -normals[v * 3 + 2]!;
      if (!dx && !dy && !dz) continue;
      for (const index of faces) {
        const at = index * 9;
        const ax = edges[at]!,
          ay = edges[at + 1]!,
          az = edges[at + 2]!;
        const ux = edges[at + 3]!,
          uy = edges[at + 4]!,
          uz = edges[at + 5]!;
        const vx = edges[at + 6]!,
          vy = edges[at + 7]!,
          vz = edges[at + 8]!;
        const hx = dy * vz - dz * vy,
          hy = dz * vx - dx * vz,
          hz = dx * vy - dy * vx;
        const det = ux * hx + uy * hy + uz * hz;
        if (!det) continue;
        const sx = q[0] - ax,
          sy = q[1] - ay,
          sz = q[2] - az;
        const u = (sx * hx + sy * hy + sz * hz) / det;
        if (u < 0 || u > 1) continue;
        const rx = sy * uz - sz * uy,
          ry = sz * ux - sx * uz,
          rz = sx * uy - sy * ux;
        const w = (dx * rx + dy * ry + dz * rz) / det;
        if (w < 0 || u + w > 1) continue;
        const depth = (vx * rx + vy * ry + vz * rz) / det;
        if (!(depth > 0) || depth > cell) continue;
        // Exclude the far side of the limb.
        if (!insideBody(q[0] + depth * dx, q[1] + depth * dy, q[2] + depth * dz)) continue;
        // A ray nearly tangent to the cloth can meet the other side of a
        // narrow part of the body. The broad-phase cell is sized by the
        // longest edge anywhere in the garment, not by this face. Reserve
        // at least half the shortest edge if both ends move toward each other.
        const limitSq =
          Math.min(
            ux * ux + uy * uy + uz * uz,
            vx * vx + vy * vy + vz * vz,
            (ux - vx) ** 2 + (uy - vy) ** 2 + (uz - vz) ** 2,
          ) / 16;
        for (const vertex of triangles[index]!) {
          // the raise along the vertex's own lift direction that moves it `depth` off the body
          let along = 0;
          for (let k = 0; k < 3; k++) along += liftNormals[vertex * 3 + k]! * normals[v * 3 + k]!;
          if (!along || (liftSide && liftSide[vertex]! * along < 0)) continue;
          const need = depth / Math.abs(along);
          if (need * need > limitSq) continue;
          if (need > Math.abs(raise[vertex]!)) {
            raise[vertex] = along < 0 ? -need : need;
            raised = true;
          }
        }
      }
    }
    if (!raised) return;
    // both sides of a seam take the larger raise, the same way, so the seam does not part
    for (let pass = 0; pass < 2; pass++)
      for (const { pairs } of sewnPairs)
        for (const [a, b] of pairs) {
          if (a >= vertexCount || b >= vertexCount) continue;
          let dot = 0;
          for (let k = 0; k < 3; k++) dot += liftNormals[a * 3 + k]! * liftNormals[b * 3 + k]!;
          const fromA = dot < 0 ? -raise[a]! : raise[a]!;
          const fromB = dot < 0 ? -raise[b]! : raise[b]!;
          if (Math.abs(fromA) > Math.abs(raise[b]!)) raise[b] = fromA;
          else if (Math.abs(fromB) > Math.abs(raise[a]!)) raise[a] = fromB;
        }
    return raise;
  };
}
