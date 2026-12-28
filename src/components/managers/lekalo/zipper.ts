import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { finishMaterialSchema } from './finish-material';
import { zipperSliders, zipperPullers, legacyZipperSliders, legacyZipperPullers, type ZipperHardware } from 'components/managers/lekalo/vendor/lib/cloth/material/zipper-hardware-v1';
import type { ShirtFixture, ShirtPoint, ShirtSeam, ShirtSide } from './fixture';
import { seamChains } from './seam-chain';
import { previewShirtStitchingSide } from './sewing';

export const zipperEnds = ['Closed end', 'Open end', 'Two way'] as const;
export const zipperInstallations = [
  'Centred',
  'Lapped',
  'Hidden',
  'Exposed',
  'Fly',
  'Jacket front',
] as const;
export const zipperTeeth = ['Coil', 'Invisible', 'Metal', 'Moulded'] as const;
export { zipperSliders, zipperPullers };
const hex = z.string().regex(/^#[0-9a-f]{6}$/i);
export const zipperSettingsSchema = z.object({
  article: finishMaterialSchema.optional(),
  end: z.enum(zipperEnds),
  installation: z.enum(zipperInstallations),
  teeth: z.enum(zipperTeeth),
  sliderType: z.enum([...zipperSliders, ...legacyZipperSliders]),
  puller: z.enum([...zipperPullers, ...legacyZipperPullers]),
  size: z.enum(['3', '4', '5', '7', '8', '10']),
  tapeMm: z.number().min(8).max(80),
  teethMm: z.number().min(1).max(16),
  hardwareColor: hex,
  tapeColor: hex,
  teethColor: hex,
  lengthMm: z.number().min(15).max(3000).optional(),
});
export type ZipperSettings = z.infer<typeof zipperSettingsSchema>;
export const defaultZipper: ZipperSettings = {
  end: 'Closed end',
  installation: 'Centred',
  teeth: 'Coil',
  size: '5',
  sliderType: 'Auto-lock',
  puller: 'Tab',
  tapeMm: 28,
  teethMm: 6.2,
  hardwareColor: '#b3a493',
  tapeColor: '#5c514b',
  teethColor: '#4c4542',
};
export function selectZipperInstallation(value: ZipperSettings, installation: ZipperSettings['installation']) {
  return {
    ...value,
    installation,
    end: installation === 'Jacket front' ? 'Open end' as const : value.end,
    teeth: installation === 'Hidden' ? 'Invisible' as const :
      value.teeth === 'Invisible' ? 'Coil' as const : value.teeth,
  };
}

export function selectZipperTeeth(value: ZipperSettings, teeth: ZipperSettings['teeth']) {
  return {
    ...value,
    teeth,
    installation: teeth === 'Invisible' ? 'Hidden' as const :
      value.installation === 'Hidden' ? 'Centred' as const : value.installation,
  };
}

export const zipperSchema = z
  .object({
    group: z.string().min(1).max(100),
    settings: zipperSettingsSchema,
    start: z.number().min(0).max(1),
    end: z.number().min(0).max(1),
    reverse: z.boolean(),
    swapSides: z.literal(true).optional(),
    opening: z.number().min(0).max(1),
    bottomOpening: z.number().min(0).max(1),
    upperStop: z.number().min(0).max(1),
    lowerStop: z.number().min(0).max(1),
    stockMm: z.number().positive(),
  })
  .refine(
    (value) =>
      value.end > value.start &&
      value.lowerStop > value.upperStop &&
      value.opening + value.bottomOpening <= 1,
  );
export type Zipper = z.infer<typeof zipperSchema>;

const incompatible = new Set(['french', 'flat-felled', 'piped', 'double-welt', 'bonded', 'bound', 'flatlock', 'butted-zigzag']);
export function zipperCompatible(seam: ShirtSeam) {
  return !seam.id.startsWith('layer:') && !incompatible.has(seam.finish?.kind ?? '');
}

type RouteItem = { seam: ShirtSeam; reverse: boolean; swapSides: boolean; length: number };
type FittedSeamHeights = (seamId: string) => readonly [startM: number, endM: number] | undefined;
function chainPoints(
  fixture: ShirtFixture,
  parts: readonly ShirtSide[],
  reverse = false,
  stitch: 'sewing' | 'cut' | false = 'sewing',
) {
  return (reverse ? [...parts].reverse() : parts).map((part) => {
    const points =
      (stitch && previewShirtStitchingSide(fixture, part, stitch)?.samples) || part.samples;
    return {
      pieceId: part.pieceId,
      points: Boolean(part.walkBackward) !== reverse ? [...points].reverse() : points,
    };
  });
}
const distance = (a: ShirtPoint, b: ShirtPoint) => Math.hypot(a.x - b.x, a.y - b.y);
function lengthOf(path: readonly ShirtPoint[]) {
  return path.slice(1).reduce((sum, point, index) => sum + distance(path[index]!, point), 0);
}
function anchorKey(pieceId: string, point: ShirtPoint) {
  return [pieceId, Math.round(point.x * 2), Math.round(point.y * 2)].join(':');
}

export function traceZipper(
  fixture: ShirtFixture,
  selected: ShirtSeam,
  fittedSeamHeights?: FittedSeamHeights,
) {
  if (!zipperCompatible(selected))
    throw new Error('Choose a seam with allowances that can take a zipper.');
  const topology = fixture.seams
    .filter(({ id }) => !id.startsWith('layer:'))
    .map((seam) => {
      const [a, b] = seamChains(seam);
      const paths = [
        chainPoints(fixture, a, false, false),
        chainPoints(fixture, b, seam.direction === 'reversed', false),
      ];
      const ends = paths.map((spans) => {
        const first = spans[0]!,
          last = spans.at(-1)!;
        return [
          anchorKey(first.pieceId, first.points[0]!),
          anchorKey(last.pieceId, last.points.at(-1)!),
        ];
      });
      return { seam, ends, length: zipperOperationLength(fixture, seam) };
    });
  const seed = topology.find(({ seam }) => seam.id === selected.id)!;
  // Continue when both sewn sides meet the same next operation. Do not follow a perpendicular cross seam.
  const follow = (current: typeof seed, at: 0 | 1, visited: Set<string>) => {
    const endpoints = current.ends.map((side) => side[at]!);
    const matching = topology.flatMap((next) => {
      if (visited.has(next.seam.id) || !zipperCompatible(next.seam) || next.seam.zipper) return [];
      return ([0, 1] as const).flatMap((side) => {
        const candidate = next.ends.map((end) => end[side]!);
        const connected = (from: string, to: string) =>
          from === to ||
          topology.some(
            (join) =>
              join !== current &&
              join !== next &&
              [0, 1].some((end) => {
                const ids = join.ends.map((ports) => ports[end]!);
                return ids.includes(from) && ids.includes(to);
              }),
          );
        const aligned = connected(endpoints[0]!, candidate[0]!) && connected(endpoints[1]!, candidate[1]!);
        const crossed = connected(endpoints[0]!, candidate[1]!) && connected(endpoints[1]!, candidate[0]!);
        return aligned || crossed ? [{ next, side, crossed: !aligned && crossed }] : [];
      });
    });
    return matching.length === 1 ? matching[0] : undefined;
  };
  const path: RouteItem[] = [{ seam: seed.seam, reverse: false, swapSides: false, length: seed.length }];
  const visited = new Set([selected.id]);
  for (const direction of [0, 1] as const) {
    let current = seed;
    let end = direction;
    let swapSides = false;
    while (path.length < 24) {
      const found = follow(current, end, visited);
      if (!found) break;
      swapSides = swapSides !== found.crossed;
      const item = {
        seam: found.next.seam,
        reverse: direction === 1 ? found.side === 1 : found.side === 0,
        swapSides,
        length: found.next.length,
      };
      if (direction === 1) path.push(item);
      else path.unshift(item);
      current = found.next;
      end = found.side === 0 ? 1 : 0;
      visited.add(current.seam.id);
    }
  }
  const first = path[0]!,
    last = path.at(-1)!;
  const openingY = (item: RouteItem, end: boolean) => {
    const chain = zipperRenderPaths(fixture, item.seam)[item.swapSides ? 1 : 0]!;
    if (item.reverse) {
      return end ? chain[0]!.points[0]!.y : chain.at(-1)!.points.at(-1)!.y;
    }
    return end ? chain.at(-1)!.points.at(-1)!.y : chain[0]!.points[0]!.y;
  };
  const fittedStart = fittedSeamHeights?.(first.seam.id)?.[first.reverse ? 1 : 0];
  const fittedEnd = fittedSeamHeights?.(last.seam.id)?.[last.reverse ? 0 : 1];
  const fittedDifference = (fittedEnd ?? NaN) - (fittedStart ?? NaN);
  const reverse = Math.abs(fittedDifference) >= 0.001
    ? fittedDifference > 0
    : openingY(last, true) > openingY(first, false);
  if (reverse)
    return path.reverse().map((entry) => ({
      ...entry,
      reverse: !entry.reverse,
    }));
  return path;
}

export function setZipperOnRoute(
  fixture: ShirtFixture,
  seam: ShirtSeam,
  settings: ZipperSettings,
  fittedSeamHeights?: FittedSeamHeights,
) {
  const prior = seam.zipper;
  const entries = prior
    ? fixture.seams
        .filter((item) => item.zipper?.group === prior.group)
        .sort((a, b) => a.zipper!.start - b.zipper!.start)
        .map((item) => ({
          seam: item,
          reverse: item.zipper!.reverse,
          swapSides: Boolean(item.zipper?.swapSides),
          length: zipperOperationLength(fixture, item),
        }))
    : traceZipper(fixture, seam, fittedSeamHeights);
  const total = entries.reduce((sum, item) => sum + item.length, 0);
  if (!(total > 10)) throw new Error('The zip needs a longer seam.');
  const sameLength = prior && prior.settings.lengthMm === settings.lengthMm;
  if (!sameLength && settings.lengthMm !== undefined && settings.lengthMm > total + 0.005)
    throw new Error('This route has ' + Number(total.toFixed(2)) +
      ' mm available. Set a shorter zipper or choose a longer seam.');
  const group = prior?.group ?? uuidv4();
  const length = Math.min(total, settings.lengthMm ?? total);
  const stockMm = sameLength ? prior.stockMm : zipperStockLengthMm(length);
  const span = length / total;
  // Measure from the upper stop, moving it back only if the new length needs more room.
  const upperStop = sameLength ? prior.upperStop : Math.min(prior?.upperStop ?? 0, 1 - span);
  const lowerStop = sameLength ? prior.lowerStop : Math.min(1, upperStop + span);
  let offset = 0;
  return entries.map(({ seam, reverse, swapSides, length: span }, index) => {
    const start = sameLength && seam.zipper ? seam.zipper.start : offset / total;
    offset += span;
    const end = sameLength && seam.zipper ? seam.zipper.end : index === entries.length - 1 ? 1 : offset / total;
    return [
      seam.id,
      zipperSchema.parse({
        group,
        settings,
        start,
        end,
        reverse,
        ...(swapSides ? { swapSides: true as const } : {}),
        stockMm,
        upperStop,
        lowerStop,
        opening: prior?.opening ?? 0,
        bottomOpening: settings.end === 'Two way' ? prior?.bottomOpening ?? 0 : 0,
      }),
    ] as const;
  });
}
export function zipperStockLengthMm(installedLengthMm: number) {
  return Math.ceil((installedLengthMm + 25 - 1e-8) / 25) * 25;
}

export function zipperInstalledLengthMm(
  fixture: ShirtFixture,
  route: readonly { seam: ShirtSeam; zipper: Zipper }[],
) {
  return route.reduce((sum, { seam, zipper }) => {
    const from = Math.max(zipper.start, zipper.upperStop);
    const to = Math.min(zipper.end, zipper.lowerStop);
    const coverage = Math.max(0, to - from) / (zipper.end - zipper.start);
    return sum + coverage * zipperOperationLength(fixture, seam);
  }, 0);
}

export function zipperOperationLength(fixture: ShirtFixture, seam: ShirtSeam) {
  return zipperRenderPaths(fixture, seam).flat()
    .reduce((sum, { points }) => sum + lengthOf(points), 0) / 2;
}
export function zipStamp(zip: Zipper, station: number) {
  return zip.reverse
    ? zip.end + (zip.start - zip.end) * station
    : zip.start + (zip.end - zip.start) * station;
}

export function zipIsClosedAt(zip: Zipper, station: number) {
  const fraction = zipStamp(zip, station);
  const span = zip.lowerStop - zip.upperStop;
  if (fraction < zip.upperStop - 1e-8 || fraction > zip.lowerStop + 1e-8) return true;
  if (zip.settings.end === 'Closed end' && fraction >= zip.lowerStop - 0.015) return true;
  return (
    fraction + 1e-8 >= zip.upperStop + zip.opening * span &&
    fraction - 1e-8 <= zip.lowerStop - zip.bottomOpening * span
  );
}

type ArcStation = readonly [number, number];
type StitchMetrics = Readonly<{ lengthsM: ArcStation; weightsM: readonly number[] }>;

/** The slider advances by arclength, including both rows at a junction of cut pieces. */
export function zipperClosedRuns(
  zip: Zipper,
  count: number,
  stations: readonly ArcStation[] | undefined,
  chainMetrics: StitchMetrics | undefined,
) {
  const end = stations?.at(-1);
  const total = end ? end[0] + end[1] : 0;
  const closed = (index: number) => {
    const arc = stations?.[index];
    return zipIsClosedAt(zip, arc && total > 0 ? (arc[0] + arc[1]) / total : index / (count - 1));
  };
  const groups: { from: number; to: number; metrics?: StitchMetrics }[] = [];
  let start: number | undefined;
  for (let index = 0; index <= count; index++) {
    if (index < count && closed(index)) {
      start ??= index;
      continue;
    }
    if (start === undefined) continue;
    let from = start;
    let to = index;
    start = undefined;
    if (to - from === 1 && zip.settings.end === 'Closed end' && (from === 0 || to === count)) {
      from = Math.max(0, Math.min(from, count - 2));
      to = Math.max(2, to);
    }
    if (stations && (from !== 0 || to !== count)) {
      const sameArc = (a: ArcStation, b: ArcStation) => a[0] === b[0] && a[1] === b[1];
      while (to - from >= 2 && sameArc(stations[from]!, stations[from + 1]!)) from++;
      while (to - from >= 2 && sameArc(stations[to - 1]!, stations[to - 2]!)) to--;
    }
    if (to - from < 2) continue;
    if (from === 0 && to === count) {
      groups.push({ from, to, metrics: chainMetrics });
    } else if (stations && chainMetrics) {
      const first = stations[from]!;
      const last = stations[to - 1]!;
      const weightsM = Array.from({ length: to - from }, (_, row) => {
        const before = stations[Math.max(from, from + row - 1)]!;
        const after = stations[Math.min(to - 1, from + row + 1)]!;
        return ((after[0] + after[1]) - (before[0] + before[1])) / 4;
      });
      groups.push({ from, to, metrics: {
        lengthsM: [last[0] - first[0], last[1] - first[1]],
        weightsM,
      } });
    } else if (chainMetrics) {
      const weightsM = chainMetrics.weightsM.slice(from, to);
      const scale = weightsM.reduce((sum, weight) => sum + weight, 0) /
        chainMetrics.weightsM.reduce((sum, weight) => sum + weight, 0);
      groups.push({ from, to, metrics: { lengthsM: [chainMetrics.lengthsM[0] * scale, chainMetrics.lengthsM[1] * scale], weightsM } });
    } else {
      groups.push({ from, to });
    }
  }
  return groups;
}

export function zipperRenderPaths(fixture: ShirtFixture, seam: ShirtSeam) {
  const [a, b] = seamChains(seam);
  const contour = seam.stitchOn ?? 'sewing';
  return [chainPoints(fixture, a, false, contour), chainPoints(fixture, b, seam.direction === 'reversed', contour)];
}

export function zipperRenderPoints(fixture: ShirtFixture, seam: ShirtSeam, pieceId: string) {
  return zipperRenderPaths(fixture, seam).flatMap((chain, side) => {
    const total = chain.reduce((sum, { points }) => sum + lengthOf(points), 0);
    let offset = 0;
    return chain.flatMap(({ pieceId: id, points }, index) => {
      const start = offset;
      offset += lengthOf(points);
      return id === pieceId && total > 0
        ? [{ key: side + ':' + index, points, from: start / total, to: offset / total }]
        : [];
    });
  });
}

export function zipPointAt(points: readonly ShirtPoint[], fraction: number) {
  let remain = fraction * lengthOf(points);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!,
      b = points[i]!,
      size = distance(a, b);
    if (remain <= size && size) {
      const t = remain / size;
      return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
    }
    remain -= size;
  }
  return points.at(-1)!;
}

const zipperFields = ['upperStop', 'lowerStop', 'opening', 'bottomOpening'] as const;
export type ZipperField = (typeof zipperFields)[number];

export function zipperFieldLabel(field: ZipperField) {
  return {
    upperStop: 'Upper zipper stop',
    lowerStop: 'Lower zipper stop',
    opening: 'Zipper slider',
    bottomOpening: 'Lower zipper slider',
  }[field];
}

export function zipperHandleHardware(settings: ZipperSettings, field: string): ZipperHardware {
  switch (field) {
    case 'upperStop':
      return { kind: 'top-stop' };
    case 'lowerStop':
      return { kind: settings.end === 'Closed end' ? 'closed-stop' : 'split-stop' };
    default:
      return {
        kind: 'slider',
        slider: settings.sliderType,
        puller: settings.puller,
        reversed: field === 'bottomOpening',
      };
  }
}

export function zipperHandleRadiusMm(settings: ZipperSettings, hardware: ZipperHardware) {
  const scale = Math.sqrt(settings.teethMm / defaultZipper.teethMm);
  return (hardware.kind === 'slider' ? 6.5 : 3.5) * scale;
}

export function isZipField(value: string | undefined): value is ZipperField {
  return zipperFields.some((field) => field === value);
}

export function zipperHandlePosition(zip: Zipper, field: ZipperField): number {
  if (field === 'upperStop' || field === 'lowerStop') return zip[field];
  const span = zip.lowerStop - zip.upperStop;
  return field === 'opening'
    ? zip.upperStop + zip.opening * span
    : zip.lowerStop - zip.bottomOpening * span;
}

export function zipperTravelRange(zip: Zipper, field: ZipperField): readonly [number, number] {
  // Preserve the closer stops of an older project when moving either stop outward.
  const gap = Math.min(0.005, zip.lowerStop - zip.upperStop);
  switch (field) {
    case 'upperStop': return [0, Math.max(zip.upperStop, zip.lowerStop - gap)];
    case 'lowerStop': return [Math.min(zip.lowerStop, zip.upperStop + gap), 1];
    case 'opening': return [zip.upperStop, Math.max(zipperHandlePosition(zip, field), zipperHandlePosition(zip, 'bottomOpening'))];
    case 'bottomOpening': return [Math.min(zipperHandlePosition(zip, field), zipperHandlePosition(zip, 'opening')), zip.lowerStop];
  }
}

export function zipperChange(zip: Zipper, field: ZipperField, position: number): Partial<Pick<Zipper, ZipperField>> {
  const [min, max] = zipperTravelRange(zip, field);
  const at = Math.max(min, Math.min(max, position));
  if (field === 'upperStop' || field === 'lowerStop') return { [field]: at };
  const span = zip.lowerStop - zip.upperStop;
  return field === 'opening'
    ? { opening: Math.min(1 - zip.bottomOpening, (at - zip.upperStop) / span) }
    : { bottomOpening: Math.min(1 - zip.opening, (zip.lowerStop - at) / span) };
}
