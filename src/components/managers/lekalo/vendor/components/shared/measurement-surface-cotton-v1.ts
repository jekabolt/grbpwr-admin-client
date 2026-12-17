import {
  Color,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshPhysicalMaterial,
  RepeatWrapping,
  Vector2,
} from 'three';

/** One two-by-two over/under repeat in the source cut's millimetre chart. */
export const cottonWeaveRepeatMmV1 = 1.3;

/** On the source cut in metres, V runs along the grain and U across the warp.
 * Only rotate the weave chart. Artwork stays in the original drawing coordinates. */
export function cottonWeaveChartV1(grainDegrees = 90) {
  const turn = ((grainDegrees - 90) * Math.PI) / 180;
  const cosine = Math.cos(turn);
  const sine = Math.sin(turn);
  const repeats = 1000 / cottonWeaveRepeatMmV1;
  return (uv: Float32Array, corner: number, x: number, y: number) => {
    uv[2 * corner] = (x * cosine + y * sine) * repeats;
    uv[2 * corner + 1] = (y * cosine - x * sine) * repeats;
  };
}

export const cottonSurfaceRoughnessV1 = 0.95;

const cottonSheen = 0.24;
const cottonSpecular = 0.3;
const cottonTileSize = 32;
const cottonYarnRepeats = 19;
const cottonMaterialMaps = new WeakMap<
  MeshPhysicalMaterial,
  ReturnType<typeof createMeasurementSurfaceCottonMapsV1>
>();

function cottonYarnHeightV1(u: number, v: number) {
  const acrossWarp = Math.cos(4 * Math.PI * u);
  const acrossWeft = Math.cos(4 * Math.PI * v);
  const warpOver = Math.cos(2 * Math.PI * u) * Math.cos(2 * Math.PI * v);
  const warp = (0.32 + 0.2 * warpOver) * Math.pow((1 + acrossWarp) / 2, 1.8);
  const weft = (0.32 - 0.2 * warpOver) * Math.pow((1 + acrossWeft) / 2, 1.8);
  return Math.max(warp, weft);
}

function cottonPixels() {
  const size = cottonTileSize;
  const normal = new Uint8Array(size * size * 4);
  const roughness = new Uint8Array(normal.length);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const du = cottonYarnHeightV1(u - 1 / size, v) - cottonYarnHeightV1(u + 1 / size, v);
      const dv = cottonYarnHeightV1(u, v - 1 / size) - cottonYarnHeightV1(u, v + 1 / size);
      const length = Math.hypot(du, dv, 0.48);
      const tone = Math.round(246 - 53 * cottonYarnHeightV1(u, v));
      const offset = (y * size + x) * 4;
      normal.set(
        [
          Math.round(127.5 * (1 + du / length)),
          Math.round(127.5 * (1 + dv / length)),
          Math.round(127.5 * (1 + 0.48 / length)),
          255,
        ],
        offset,
      );
      roughness.set([tone, tone, tone, 255], offset);
    }
  }
  // Red shades the valleys and green resolves individual fibers. In blue,
  // each texel covers an entire yarn crossing on the same grain chart.
  const width = 256;
  const occlusion = new Uint8Array(width * width * 4);
  const yarns = 2 * cottonYarnRepeats;
  const variation = (i: number) => {
    const seed = Math.sin(i * 83.31) * 43758.5453;
    return seed - Math.floor(seed) - 0.5;
  };
  for (let y = 0; y < width; y++) {
    for (let x = 0; x < width; x++) {
      const u = ((x + 0.5) * cottonYarnRepeats) / width;
      const v = ((y + 0.5) * cottonYarnRepeats) / width;
      const warp = Math.round(u * 2) % yarns;
      const weft = Math.round(v * 2) % yarns;
      const over = (warp + weft) % 2 ? yarns + weft : warp;
      const height = cottonYarnHeightV1(u, v);
      const density = variation(over) + variation(warp * yarns + weft);
      // Follow each fiber along the top yarn. Wrap the last interval back to
      // its first sample so the fine strands continue across the tile boundary.
      const vertical = over === warp;
      const along = vertical ? v : u;
      const across = vertical ? x : width + y;
      const row = Math.floor(along);
      const t = along - row;
      const thread = across * cottonYarnRepeats;
      const start = variation(thread + row);
      const end = variation(thread + ((row + 1) % cottonYarnRepeats));
      const fiber = start + (end - start) * t * t * (3 - 2 * t);
      const shade = Math.round(232 + 44 * height);
      const yarn = Math.round(128 + 145 * (height - 0.22) + 35 * density + 142 * fiber);
      // Keep just a hint of continuity along each thread over this longer repeat.
      const crossing = variation(y * width + x) + 0.21 * (variation(x) + variation(width + y));
      const threadTone = Math.round(128 + 170 * crossing);
      occlusion.set(
        [shade, Math.max(0, Math.min(255, yarn)), threadTone, 255],
        (y * width + x) * 4,
      );
    }
  }
  return { size, normal, roughness, width, occlusion };
}

let weave: ReturnType<typeof cottonPixels> | undefined;

/** Only the source weave is immutable. Each garment owns and disposes its own GPU maps. */
export function createMeasurementSurfaceCottonMapsV1() {
  const { size, normal, roughness, width, occlusion } = (weave ??= cottonPixels());
  const makeTexture = (data: Uint8Array<ArrayBuffer>, edge = size) =>
    Object.assign(new DataTexture(data, edge, edge), {
      channel: 1,
      wrapS: RepeatWrapping,
      wrapT: RepeatWrapping,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: true,
      anisotropy: 4,
      needsUpdate: true,
    });
  const aoMap = makeTexture(occlusion, width);
  // The shorter normal tile describes the yarns. The longer tile varies the fiber density.
  aoMap.repeat.setScalar(1 / cottonYarnRepeats);
  return { normalMap: makeTexture(normal), roughnessMap: makeTexture(roughness), aoMap };
}

export function createMeasurementSurfaceCottonMaterialV1(
  color: number,
  maps: ReturnType<typeof createMeasurementSurfaceCottonMapsV1>,
  roughness = cottonSurfaceRoughnessV1,
) {
  const material = new MeshPhysicalMaterial({
    color,
    roughness,
    aoMapIntensity: 0.55,
    ior: 1.38,
    specularIntensity: cottonSpecular,
    sheen: cottonSheen,
    sheenColor: new Color(color),
    sheenRoughness: 0.72,
    normalScale: new Vector2(0.28, 0.28),
    ...maps,
  });
  cottonMaterialMaps.set(material, maps);
  return material;
}

/** A separate dyed surface can borrow the same yarns, even while the cut
 * displays a strain map. The original cut still owns all three textures. */
export function cottonCoverV1(source: MeshPhysicalMaterial, color: number) {
  const maps = cottonMaterialMaps.get(source);
  return maps && createMeasurementSurfaceCottonMaterialV1(color, maps, source.roughness);
}

/** Keep the dyed fibers when recoloring, and the scalar legend when showing strain. */
export function syncMeasurementSurfaceCottonColorV1(
  material: MeshPhysicalMaterial,
  color: number,
  strain: boolean,
) {
  const maps = cottonMaterialMaps.get(material);
  if (!maps) return;
  material.sheenColor.setHex(color);
  material.sheen = strain ? 0 : cottonSheen;
  material.specularIntensity = strain ? 0 : cottonSpecular;
  material.normalMap = strain ? null : maps.normalMap;
  material.roughnessMap = strain ? null : maps.roughnessMap;
  material.aoMap = strain ? null : maps.aoMap;
}
