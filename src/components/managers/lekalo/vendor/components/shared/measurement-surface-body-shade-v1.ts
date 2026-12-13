// Average the clipped cosine over the same broad source on the mannequin
// and its garment. Only the transition into shade changes.
export function fittedLighting(source: string) {
  return (
    `
    const float fittingSourceRadius = 0.30;
    float fabricCosine(float cosine) {
      #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0 && !defined(USE_COLOR)
        if (receiveShadow) {
          const float radius = fittingSourceRadius;
          float u = max(0.0, 1.0 - abs(cosine) / radius);
          return saturate(cosine) + radius * u * u * u * (4.0 - u) / 16.0;
        }
      #endif
      return saturate(cosine);
    }
  ` +
    source.replace(
      'saturate( dot( geometryNormal, directLight.direction ) )',
      'fabricCosine( dot( geometryNormal, directLight.direction ) )',
    )
  );
}

/** Fraction of ambient light blocked by nearby parts of the visible form.
 * Each vertex represents a disc with one third of the incident face areas.
 * Exchange light only between facing discs, once per pair. Positions and
 * normals stay untouched, including the ones read back for fitting. */
export function mannequinOcclusion(
  points: ArrayLike<number>,
  normals: ArrayLike<number>,
  indices: ArrayLike<number>,
  radius: number,
) {
  const size = points.length / 3;
  const shade = new Float32Array(size);
  const reach = 0.06 * radius;
  if (!(reach > 0) || !Number.isFinite(reach) || !size) return shade;

  const area = new Float32Array(size);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]! * 3,
      b = indices[i + 1]! * 3,
      c = indices[i + 2]! * 3;
    const x = points[b]! - points[a]!,
      y = points[b + 1]! - points[a + 1]!,
      z = points[b + 2]! - points[a + 2]!;
    const u = points[c]! - points[a]!,
      v = points[c + 1]! - points[a + 1]!,
      w = points[c + 2]! - points[a + 2]!;
    const share = Math.hypot(y * w - z * v, z * u - x * w, x * v - y * u) / (6 * Math.PI);
    area[a / 3]! += share;
    area[b / 3]! += share;
    area[c / 3]! += share;
  }

  // The bounding sphere spans at most this many cells, plus a cell
  // on either side for neighbouring buckets.
  const stride = Math.ceil((2 * radius) / reach) + 3;
  const key = (x: number, y: number, z: number) => x + stride * (y + stride * z);
  const grid = new Map<number, number[]>();
  const limit = reach * reach;
  for (let a = 0; a < points.length; a += 3) {
    if (!area[a / 3]) continue;
    const x = points[a]!,
      y = points[a + 1]!,
      z = points[a + 2]!;
    const cell = key(Math.floor(x / reach), Math.floor(y / reach), Math.floor(z / reach));
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (let k = -1; k <= 1; k++) {
          const bucket = grid.get(cell + key(i, j, k));
          if (!bucket) continue;
          for (const b of bucket) {
            const dx = points[b]! - x,
              dy = points[b + 1]! - y,
              dz = points[b + 2]! - z;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (!d2 || d2 >= limit) continue;
            const left = dx * normals[a]! + dy * normals[a + 1]! + dz * normals[a + 2]!;
            const right = -(dx * normals[b]! + dy * normals[b + 1]! + dz * normals[b + 2]!);
            if (left <= 0 || right <= 0) continue;
            const facing = ((left * right) / d2) * (1 - d2 / limit) ** 2;
            shade[a / 3]! += (facing * area[b / 3]!) / (area[b / 3]! + d2);
            shade[b / 3]! += (facing * area[a / 3]!) / (area[a / 3]! + d2);
          }
        }
    const bucket = grid.get(cell);
    if (bucket) bucket.push(a);
    else grid.set(cell, [a]);
  }

  // Filter the estimate along the surface so small facets cannot
  // leave a row of dark dots along the rim of a recess.
  const total = new Float32Array(size);
  const count = new Uint32Array(size);
  for (let i = 0; i < indices.length; i++) count[indices[i]!]! += 1;
  for (let pass = 0; pass < 4; pass++) {
    total.fill(0);
    for (let i = 0; i < indices.length; i++) {
      const a = indices[i]!,
        b = indices[i % 3 === 2 ? i - 2 : i + 1]!;
      total[a]! += shade[b]!;
      total[b]! += shade[a]!;
    }
    for (let i = 0; i < size; i++)
      if (count[i]) shade[i] = 0.5 * shade[i]! + (0.25 * total[i]!) / count[i]!;
  }
  return shade;
}
