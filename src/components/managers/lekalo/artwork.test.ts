import { readFile } from 'node:fs/promises';
import {
  updateMeasurementSurfaceAcceptedClothArtworkV1,
  type MeasurementSurfaceAcceptedClothV1,
} from 'components/managers/lekalo/vendor/components/shared/measurement-watertight-surface-v1-stage';
import { snapshotGarmentStagedSourceCutDisplayChartV1 } from 'components/managers/lekalo/vendor/lib/cloth/runtime/webgpu/garment-staged-source-cut-core-v1';
import { BufferAttribute, BufferGeometry, Mesh, MeshStandardMaterial, Texture } from 'three';
import { expect, it } from 'vitest';

import { attachShirtArtworkToCloth, getShirtArtworkPieces, prepareShirtArtworkUv } from './artwork';
import { prepareLekaloShirtFixture } from './fixture';
import { initialShirtPlacements, prepareShirtSimulation } from './simulation';

it('replaces and removes an artwork map without replacing the accepted geometry', () => {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(18), 3));
  const materials = [new MeshStandardMaterial(), new MeshStandardMaterial()];
  const mesh = new Mesh(geometry, materials);
  const texture = new Texture();
  const replacement = new Texture();
  const uvsInDrawOrder = Float32Array.of(0, 0, 0, 1, 1, 1, 0, 0, 0, 1, 1, 1);

  updateMeasurementSurfaceAcceptedClothArtworkV1(mesh, {
    uvsInDrawOrder,
    texturesInRangeOrder: [texture, undefined],
  });
  expect(geometry.getAttribute('uv').array).toBe(uvsInDrawOrder);
  expect(materials.map(({ map }) => map)).toEqual([texture, null]);

  updateMeasurementSurfaceAcceptedClothArtworkV1(mesh, {
    uvsInDrawOrder,
    texturesInRangeOrder: [replacement, undefined],
  });
  expect(materials.map(({ map }) => map)).toEqual([replacement, null]);

  updateMeasurementSurfaceAcceptedClothArtworkV1(mesh, undefined);
  expect(materials.every(({ map }) => map === null)).toBe(true);
  expect(geometry.getAttribute('uv')).toBeUndefined();
  expect(mesh.geometry).toBe(geometry);
});

const fixturePath = process.env.LEKALO_SHIRT_DXF;
it.runIf(Boolean(fixturePath))(
  'registers all nine original shirt cuts in native triangle draw order through deformation',
  async () => {
    const bytes = Uint8Array.from(await readFile(fixturePath!)).buffer;
    const fixture = await prepareLekaloShirtFixture(bytes);
    const prepared = prepareShirtSimulation(fixture, initialShirtPlacements(fixture), () => true);
    const { surface, material } = prepared;
    const chart = prepareShirtArtworkUv(fixture, prepared);
    const { carrierRestPositions2Mm } = snapshotGarmentStagedSourceCutDisplayChartV1(material);
    const rest = new Float32Array(carrierRestPositions2Mm.length * 2);
    const deformed = new Float32Array(rest.length);
    for (let i = 0; i < carrierRestPositions2Mm.length / 2; i++) {
      const x = carrierRestPositions2Mm[2 * i] / 1000;
      const y = carrierRestPositions2Mm[2 * i + 1] / 1000;
      rest.set([x, y, 0, 1], 4 * i);
      deformed.set([x + 0.1 * y, y, Math.sin(x) * 0.2, 1], 4 * i);
    }
    const cutRest = surface.project(rest);
    const cutDeformed = surface.project(deformed);
    expect(chart.ranges).toHaveLength(9);
    expect(cutDeformed).not.toEqual(cutRest);

    const pieces = getShirtArtworkPieces(fixture);
    let largestUvError = 0;
    for (const { pieceId, triangleCount, triangleOffset } of chart.ranges) {
      const { minX, minY, maxX, maxY } = pieces.find(
        (piece) => piece.pieceId === pieceId,
      )!.boundsMm;
      for (
        let corner = triangleOffset * 3;
        corner < 3 * (triangleOffset + triangleCount);
        corner++
      ) {
        const [u, v] = chart.uvsInDrawOrder.subarray(corner * 2, corner * 2 + 2);
        largestUvError = Math.max(
          largestUvError,
          Math.abs(u - (cutRest[3 * corner] * 1000 - minX) / (maxX - minX)),
          Math.abs(v - (cutRest[3 * corner + 1] * 1000 - minY) / (maxY - minY)),
        );
      }
    }
    expect(largestUvError).toBeLessThan(0.001);

    const piece = pieces.find(({ label }) => label === 'Right front')!;
    const texture = new Texture();
    const images = new Map([
      [piece.pieceId, { texture, fileName: 'test.png', bytes: new Blob(), imageUrl: '' }],
    ]);
    const ranges = surface.drawRanges.map(({ triangleOffset, triangleCount }) => ({
      triangleOffset,
      triangleCount,
      color: 0xe7d9c8,
    }));
    for (const [frameNumber, positionsM] of [cutRest, cutDeformed].entries()) {
      const cloth: MeasurementSurfaceAcceptedClothV1 = {
        positionsM,
        frameNumber,
        ranges,
        isCurrent: () => true,
      };
      const rendered = attachShirtArtworkToCloth(cloth, chart, images);
      expect(rendered.positionsM).toBe(positionsM);
      expect(rendered.artwork?.uvsInDrawOrder).toBe(chart.uvsInDrawOrder);
      expect(rendered.artwork?.texturesInRangeOrder).toEqual(
        chart.ranges.map(({ pieceId }) => (pieceId === piece.pieceId ? texture : undefined)),
      );
    }
  },
  30_000,
);
