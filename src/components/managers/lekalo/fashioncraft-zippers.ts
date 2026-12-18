import { sampleClothSlider } from 'components/managers/lekalo/vendor/components/shared/measurement-surface-zip-hardware-v1';
import type { ZipperHardware } from 'components/managers/lekalo/vendor/lib/cloth/material/zipper-hardware-v1';
import type { MeasurementSurfaceClothButtonV1 } from 'components/managers/lekalo/vendor/components/shared/measurement-watertight-surface-v1-stage';
import type { ShirtFixture } from './fixture';
import { fashionCraftAttachment, type FashionCraftAttachment } from './fashioncraft-attachment';
import type { FashionCraftInput } from './fashioncraft-input';
import {
  zipPointAt,
  zipStamp,
  zipperHandleHardware,
  zipperHandleRadiusMm,
  zipperRenderPoints,
  zipperHandlePosition,
  zipperTravelRange,
} from './zipper';

type Anchor = FashionCraftAttachment;
type Station = { fraction: number; anchor: Anchor; span: number };
type Marker = {
  id: string;
  color: number;
  at: Station;
  path: Station[];
  hardware: ZipperHardware;
  radiusM: number;
};

const markerId = (group: string, field: string) => 'zip:' + group + ':' + field;

export function prepareFashionCraftZippers(fixture: ShirtFixture, input: FashionCraftInput) {
  const tracks = new Map<string, Station[]>();
  const handles = new Map<
    string,
    {
      fraction: number;
      color: number;
      group: string;
      hardware: ZipperHardware;
      radiusM: number;
      range: readonly [number, number];
    }
  >();
  let spanCount = 0;
  for (const seam of fixture.seams) {
    const zip = seam.zipper;
    if (!zip) continue;
    const metal = Number.parseInt(zip.settings.hardwareColor.slice(1), 16);
    const suffix = seam.foldReflection ? ':fold-copy' : '';
    const trackId = zip.group + suffix;
    const fields = ['upperStop', 'lowerStop', 'opening', 'bottomOpening'] as const;
    const importantStations: number[] = [];
    for (const field of fields) {
      if (field === 'bottomOpening' && zip.settings.end !== 'Two way') continue;
      const hardware = zipperHandleHardware(zip.settings, field);
      const fraction = zipperHandlePosition(zip, field);
      const range = zipperTravelRange(zip, field);
      importantStations.push(fraction, ...range);
      handles.set(markerId(zip.group, field) + suffix, {
        fraction,
        range,
        color: metal,
        group: trackId,
        hardware,
        radiusM: zipperHandleRadiusMm(zip.settings, hardware) / 1000,
      });
    }
    for (const { pieceId } of fixture.pieces) {
      for (const part of zipperRenderPoints(fixture, seam, pieceId)) {
        const mountingSide = part.key.startsWith('0:') !== Boolean(zip.swapSides);
        if (!mountingSide) continue;
        const beginning = zipStamp(zip, part.from);
        const ending = zipStamp(zip, part.to);
        if (Math.abs(beginning - ending) < 1e-8) continue;
        const low = Math.min(beginning, ending);
        const high = Math.max(beginning, ending);
        const stations = Array.from(
          { length: 33 },
          (_, index) => low + ((high - low) * index) / 32,
        );
        stations.push(...importantStations.filter((value) => value > low && value < high));
        const span = spanCount++;
        const sampled = [...new Set(stations)]
          .sort((a, b) => a - b)
          .flatMap((fraction) => {
            const point = zipPointAt(
              part.points,
              Math.min(1, Math.max(0, (fraction - beginning) / (ending - beginning))),
            );
            try {
              return [
                {
                  fraction,
                  span,
                  anchor: fashionCraftAttachment(input, pieceId, [
                    point.x * 0.001,
                    point.y * 0.001,
                  ]),
                },
              ];
            } catch {
              // Simplified native cut may omit some intermediate stations on imported curves.
              return [];
            }
          });
        const route = tracks.get(trackId) ?? [];
        route.push(...sampled);
        tracks.set(trackId, route);
      }
    }
  }
  const markers: Marker[] = [];
  for (const route of tracks.values()) route.sort((a, b) => a.fraction - b.fraction);
  for (const [
    id,
    {
      fraction,
      color,
      group,
      hardware,
      radiusM,
      range: [min, max],
    },
  ] of handles) {
    const path = tracks
      .get(group)
      ?.filter((station) => station.fraction >= min && station.fraction <= max);
    if (!path?.length) continue;
    const at = path.reduce((best, item) =>
      Math.abs(item.fraction - fraction) < Math.abs(best.fraction - fraction) ? item : best,
    );
    markers.push({ id, color, at, path, hardware, radiusM });
  }
  return markers;
}

export function projectZipperHandles(
  markers: readonly Marker[],
  positions: Float32Array,
  normalAt: (vertex: number, axis: number) => number,
): MeasurementSurfaceClothButtonV1[] {
  const read = (
    { vertices, weights }: Anchor,
    sample: (vertex: number, axis: number) => number,
  ) => {
    const component = (axis: number) =>
      vertices.reduce((sum, vertex, corner) => sum + weights[corner]! * sample(vertex, axis), 0);
    return [component(0), component(1), component(2)] as const;
  };
  const lookup = (vertex: number, axis: number) => positions[vertex * 3 + axis]!;
  return markers.flatMap(({ id, color, at, path, hardware, radiusM }) => {
    if (at.anchor.vertices.some((vertex) => vertex * 3 >= positions.length)) return [];
    const marker: MeasurementSurfaceClothButtonV1 = {
      id,
      color,
      radiusM,
      style: 'zip-slider',
      zipperHardware: hardware,
      normal: read(at.anchor, normalAt),
      positionM: read(at.anchor, lookup),
      slidePath: path
        .filter(({ anchor }) => anchor.vertices.every((vertex) => vertex * 3 < positions.length))
        .map(({ anchor, fraction, span }) => ({
          positionM: read(anchor, lookup),
          fraction,
          span,
          normal: read(anchor, normalAt),
        })),
    };
    return [{ ...marker, ...sampleClothSlider(marker, at.fraction) }];
  });
}
