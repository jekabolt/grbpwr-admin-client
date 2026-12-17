import {
  createTriangleRestFrame,
  evaluateTriangleStrain,
  maximumPrincipalEngineeringStrain,
  type Vec2,
  type Vec3,
} from 'components/managers/lekalo/vendor/lib/cloth/runtime/cpu/triangle-strain-oracle';

type Attachment = Readonly<{
  vertices: readonly [number, number, number];
  weights: readonly [number, number, number];
}>;

export type ShirtFitMapValues = Readonly<{
  strain?: Float32Array;
  pressurePa?: Float32Array;
}>;

const centroid = [1 / 3, 1 / 3, 1 / 3] as const;

/** Keep fitted fields tied to their native triangles, including cropped and welded preview faces. */
export function prepareShirtFitMap(
  vertices: readonly Readonly<{ flat: Vec2 }>[],
  corners: Uint32Array,
  sourceHit?: (cornerOffset: number, weights: Attachment['weights']) => Attachment,
) {
  const sources: Attachment[] = [];
  const restByFace = new Map<string, number>();
  const restFaces: { vertices: Attachment['vertices']; rest: ReturnType<typeof createTriangleRestFrame> }[] = [];
  const faceInDrawOrder: number[] = [];
  let strainSupported = true;
  for (let offset = 0; offset < corners.length; offset += 3) {
    const source = sourceHit?.(offset, centroid) ?? {
      vertices: [corners[offset]!, corners[offset + 1]!, corners[offset + 2]!],
      weights: centroid,
    };
    sources.push(source);
    if (!strainSupported) continue;
    const key = source.vertices.join(',');
    let index = restByFace.get(key);
    if (index === undefined) {
      const [a, b, c] = source.vertices;
      try {
        const rest = createTriangleRestFrame([vertices[a]!.flat, vertices[b]!.flat, vertices[c]!.flat], [1, 0], 1e-14);
        index = restFaces.length;
        restFaces.push({ vertices: source.vertices, rest });
        restByFace.set(key, index);
      } catch {
        strainSupported = false;
        continue;
      }
    }
    faceInDrawOrder.push(index);
  }

  return (positions: Float32Array, nativePressure: unknown): ShirtFitMapValues => {
    const point = (index: number): Vec3 => {
      const offset = index * 3;
      return [positions[offset]!, positions[offset + 1]!, positions[offset + 2]!];
    };
    const byFace = strainSupported ? restFaces.map(({ vertices: [a, b, c], rest }) =>
      maximumPrincipalEngineeringStrain(evaluateTriangleStrain([point(a), point(b), point(c)], rest)),
    ) : undefined;
    const strain = byFace?.every(Number.isFinite)
      ? Float32Array.from(faceInDrawOrder, (face) => byFace[face]!)
      : undefined;

    let pressurePa: Float32Array | undefined;
    if (
      Array.isArray(nativePressure) && nativePressure.length === positions.length / 3 &&
      nativePressure.every((value) => typeof value === 'number' && Number.isFinite(value) && value >= 0)
    ) {
      const samples = Float32Array.from(sources, ({ vertices: [a, b, c], weights: [wa, wb, wc] }) =>
        wa * nativePressure[a] + wb * nativePressure[b] + wc * nativePressure[c],
      );
      if (samples.every((value) => Number.isFinite(value) && value >= 0)) pressurePa = samples;
    }
    return { strain, pressurePa };
  };
}
