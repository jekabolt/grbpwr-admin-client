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

export const cottonSurfaceRoughnessV1 = 0.95;

const cottonSheen = 0.24;
const cottonSpecular = 0.3;
const cottonTileSize = 32;
const cottonYarnVariationScale = 1 / 19;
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

/** Mipmapped tangent-space maps are shared by all cuts on one rendered garment. */
export function createMeasurementSurfaceCottonMapsV1() {
  const size = cottonTileSize;
  const normal = new Uint8Array(size * size * 4);
  const roughness = new Uint8Array(normal.length);
  const occlusion = new Uint8Array(normal.length);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const du = cottonYarnHeightV1(u - 1 / size, v) - cottonYarnHeightV1(u + 1 / size, v);
      const dv = cottonYarnHeightV1(u, v - 1 / size) - cottonYarnHeightV1(u, v + 1 / size);
      const length = Math.hypot(du, dv, 0.48);
      const tone = Math.round(246 - 53 * cottonYarnHeightV1(u, v));
      const fiberDensity =
        Math.sin(2 * Math.PI * (u + 2 * v)) * Math.cos(2 * Math.PI * (4 * u - 3 * v)) +
        0.45 * Math.sin(2 * Math.PI * (7 * u + 2 * v));
      const fiberOcclusion = Math.round(245 + 6 * fiberDensity);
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
      occlusion.set([fiberOcclusion, fiberOcclusion, fiberOcclusion, 255], offset);
    }
  }
  const makeTexture = (data: Uint8Array<ArrayBuffer>) =>
    Object.assign(new DataTexture(data, size, size), {
      channel: 1,
      wrapS: RepeatWrapping,
      wrapT: RepeatWrapping,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: true,
      anisotropy: 4,
      needsUpdate: true,
    });
  const aoMap = makeTexture(occlusion);
  // The shorter normal tile describes the yarns. The longer tile varies the fiber density.
  aoMap.repeat.setScalar(cottonYarnVariationScale);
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
