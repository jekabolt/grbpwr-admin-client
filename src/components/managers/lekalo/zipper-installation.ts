import { inside } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import { distanceToPolyline } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint, ShirtSeam } from './fixture';
import {
  zipPointAt,
  zipStamp,
  zipperOperationLength,
  zipperRenderPoints,
  type Zipper,
} from './zipper';

type Part = ReturnType<typeof zipperRenderPoints>[number];
type Lane = 'tape' | 'teeth' | 'cover' | 'topstitch' | 'bartack' | 'retainer' | 'pin';
type Section = Readonly<{ point: ShirtPoint; inward: ShirtPoint }>;
export type ZipVertex = Readonly<{ section: Section; at: ShirtPoint; heightMm: number }>;
type Face = Readonly<{ lane: Lane; vertices: readonly ZipVertex[] }>;
type Layout = Readonly<{
  key: string;
  faces: readonly Face[];
  folds: readonly Readonly<{ axis: readonly ZipVertex[]; endDistanceMm: readonly number[] }>[];
  lines: readonly Readonly<{
    lane: 'tape' | 'topstitch' | 'bartack';
    vertices: readonly ZipVertex[];
  }>[];
}>;

const epsilon = 1e-8;
const norm = ({ x, y }: ShirtPoint) => {
  const scale = Math.hypot(x, y);
  return scale > epsilon ? { x: x / scale, y: y / scale } : { x: 0, y: 1 };
};
const displaced = (a: ShirtPoint, direction: ShirtPoint, mm: number) => ({
  x: a.x + direction.x * mm,
  y: a.y + direction.y * mm,
});
export const zipLaneStyle = {
  tape: { name: 'Tape', roughness: 0.87, metalness: 0 },
  teeth: { name: 'Teeth', roughness: 0.48, metalness: 0.12 },
  cover: { name: 'Fabric cover', roughness: 0.76, metalness: 0 },
  topstitch: { name: 'Mounting stitches', roughness: 0.94, metalness: 0 },
  bartack: { name: 'Bartack', roughness: 0.9, metalness: 0 },
  retainer: { name: 'Retaining box', roughness: 0.48, metalness: 0.25 },
  pin: { name: 'Insertion pin', roughness: 0.44, metalness: 0.28 },
} as const;

export function zipperLaneColor(zip: Zipper, lane: Lane) {
  switch (lane) {
    case 'tape':
      return zip.settings.tapeColor;
    case 'teeth':
      return zip.settings.teethColor;
    case 'retainer':
    case 'pin':
      return zip.settings.hardwareColor;
    case 'topstitch':
    case 'bartack':
      return '#675950';
    case 'cover':
      return '#e7d9c8';
  }
}

function zipperProfile(zip: Zipper, side: boolean) {
  const halfTape = zip.settings.tapeMm / 2;
  const halfTeeth = zip.settings.teethMm / 2;
  const inset = Math.min(halfTape - 1, halfTeeth + 2.5);
  switch (zip.settings.installation) {
    case 'Hidden':
      return { exposed: false, lip: 0, stitch: 0 };
    case 'Exposed':
      return { exposed: true, lip: 0, stitch: Math.max(inset, halfTape - 1.8) };
    case 'Jacket front':
      return { exposed: true, lip: 0, stitch: Math.max(2, inset) };
    case 'Centred':
      return { exposed: false, lip: -0.22, stitch: Math.max(2, inset) };
    case 'Lapped':
      return {
        exposed: false,
        lip: side ? 0 : -halfTeeth - 1.6,
        stitch: side ? 0 : Math.max(3, inset),
      };
    case 'Fly':
      return {
        exposed: false,
        lip: side ? 0 : -halfTeeth - 2.4,
        stitch: side ? 0 : Math.max(4, halfTape * 0.9),
      };
  }
}

function toothShapes(
  teeth: Zipper['settings']['teeth'],
  start: number,
  step: number,
  width: number,
) {
  switch (teeth) {
    case 'Metal':
      return [
        [
          [start, 0.28],
          [start + step * 0.8, 0.28],
          [start + step * 0.73, -width],
          [start + step * 0.16, -width],
        ],
      ];
    case 'Moulded':
      return [
        [
          [start + step * 0.12, 0.48],
          [start + step * 0.93, 0.48],
          [start + step * 0.88, -width * 0.72],
          [start + step * 0.67, -width],
          [start + step * 0.19, -width],
          [start + step * 0.12, -width * 0.65],
        ],
      ];
    case 'Invisible':
      return [
        [
          [start, 0.6],
          [start + step * 0.84, 0.2],
          [start + step * 0.84, -width * 0.8],
          [start, -width * 0.6],
        ],
      ];
    case 'Coil':
      return [
        [
          [start, 0.45],
          [start + step * 0.26, 0.45],
          [start + step * 0.64, -width],
          [start + step * 0.39, -width],
        ],
        [
          [start + step * 0.64, -width],
          [start + step * 0.9, 0.45],
          [start + step * 0.68, 0.45],
          [start + step * 0.39, -width],
        ],
      ];
  }
}

function partLayout(
  part: Part,
  ring: readonly ShirtPoint[],
  zip: Zipper,
  operationMm: number,
): Layout | undefined {
  const from = zipStamp(zip, part.from);
  const to = zipStamp(zip, part.to);
  const low = Math.max(Math.min(from, to), zip.upperStop);
  const high = Math.min(Math.max(from, to), zip.lowerStop);
  if (high - low <= epsilon || operationMm <= 0) return;
  const routeMm = operationMm / (zip.end - zip.start);
  const stockMm = (zip.lowerStop - zip.upperStop) * routeMm;
  const laidLength = (high - low) * routeMm;
  const second = part.key.startsWith('1:') !== Boolean(zip.swapSides);
  const profile = zipperProfile(zip, second);
  const halfTape = zip.settings.tapeMm / 2;
  const halfTeeth = zip.settings.teethMm / 2;
  const closedFrom = zip.upperStop + zip.opening * (zip.lowerStop - zip.upperStop);
  const closedTo = zip.lowerStop - zip.bottomOpening * (zip.lowerStop - zip.upperStop);
  const axes = new Map<number, Section>();
  const sections = (t: number): Section => {
    const fraction = Math.max(0, Math.min(1, (t - from) / (to - from)));
    const existing = axes.get(fraction);
    if (existing) return existing;
    const point = zipPointAt(part.points, fraction);
    const probe = Math.min(0.06, 1.7 / (Math.abs(to - from) * routeMm || 1));
    const a = zipPointAt(part.points, Math.max(0, fraction - probe));
    const b = zipPointAt(part.points, Math.min(1, fraction + probe));
    let inward = norm({ x: a.y - b.y, y: b.x - a.x });
    // The very end can lie exactly on a second edge. Judge the inward direction
    // slightly down the seam so projections there do not point out of the cut.
    const interiorFraction = Math.min(1 - probe / 2, Math.max(probe / 2, fraction));
    const directionPoint = zipPointAt(part.points, interiorFraction);
    // The local sewing line can be inside the cut by an allowance. Pick the side
    // with cloth behind it, even when the path or its traversal has been flipped.
    let score = 0;
    for (const mm of [0.8, 3, 8, 15, 26]) {
      const positive = displaced(directionPoint, inward, mm);
      const negative = displaced(directionPoint, inward, -mm);
      score += Number(inside(positive, ring)) - Number(inside(negative, ring));
    }
    if (score === 0) {
      score =
        distanceToPolyline(displaced(directionPoint, inward, 3), ring, true) -
        distanceToPolyline(displaced(directionPoint, inward, -3), ring, true);
    }
    if (score < 0) inward = { x: -inward.x, y: -inward.y };
    const section = { point, inward };
    axes.set(fraction, section);
    return section;
  };
  function sample(t: number, mm: number, heightMm: number): ZipVertex {
    const section = sections(t);
    return { section, at: displaced(section.point, section.inward, mm), heightMm };
  }
  const spans = Math.max(1, Math.ceil(laidLength / 5));
  const stableStations = Array.from(
    { length: spans + 1 },
    (_, index) => low + (index * (high - low)) / spans,
  );
  const stations = [...stableStations];
  for (const point of [closedFrom, closedTo]) if (point > low && point < high) stations.push(point);
  stations.sort((a, b) => a - b);
  const faces: Face[] = [];
  const lines: Layout['lines'][number][] = [];
  const isClosed = (t: number) => t >= closedFrom - epsilon && t <= closedTo + epsilon;
  const fly = zip.settings.installation === 'Fly';
  const taper = (t: number) => {
    const curveMm = Math.min(30, stockMm / 3);
    const left = (zip.lowerStop - t) * routeMm;
    const x = Math.max(0, Math.min(1, left / curveMm));
    return Math.sqrt(1 - (1 - x) ** 2);
  };
  function ribbon(lane: Lane, inner: number, outer: number, height: number) {
    for (let index = 1; index < stations.length; index++) {
      const a = stations[index - 1]!,
        b = stations[index]!;
      if (b - a <= epsilon) continue;
      faces.push({
        lane,
        vertices: [
          sample(a, inner, height),
          sample(a, outer, height),
          sample(b, outer, height),
          sample(b, inner, height),
        ],
      });
    }
  }

  ribbon(
    'tape',
    -halfTeeth * (profile.exposed ? 0.8 : 0.35),
    halfTape,
    profile.exposed ? 0.65 : -0.85,
  );
  lines.push({ lane: 'tape', vertices: stations.map((t) => sample(t, halfTape * 0.65, 0)) });
  if (profile.lip) {
    const depth = Math.max(2.5, profile.stitch);
    // The flap belongs to one side. It follows that side while the zip opens.
    ribbon('cover', profile.lip, depth, 0.63);
  }

  const size = Number(zip.settings.size);
  const pitchMm =
    zip.settings.teeth === 'Coil'
      ? 1.7 + size * 0.24
      : zip.settings.teeth === 'Invisible'
        ? 2 + size * 0.21
        : 2.15 + size * 0.32;
  const pitch = pitchMm / routeMm;
  const anchor = zip.upperStop + (second ? pitch * 0.5 : 0);
  const fromTooth = Math.max(0, Math.floor((low - anchor) / pitch));
  const toTooth = Math.ceil((high - anchor) / pitch);
  for (let index = fromTooth; index <= toTooth; index++) {
    const start = anchor + index * pitch;
    if (start + pitch < low || start > high) continue;
    const clamped = (a: number) => Math.min(high, Math.max(low, a));
    for (const polygon of toothShapes(zip.settings.teeth, start, pitch, halfTeeth)) {
      if (clamped(start + pitch) - clamped(start) <= epsilon) continue;
      const at = clamped(start + pitch / 2);
      const height = profile.exposed ? 1.75 : !isClosed(at) ? 0.25 : -0.8;
      faces.push({
        lane: 'teeth',
        vertices: polygon.map(([t, mm]) => sample(clamped(t!), mm!, height)),
      });
    }
  }

  if (profile.stitch) {
    const offset = (t: number) => (fly ? 0.8 + (profile.stitch - 0.8) * taper(t) : profile.stitch);
    lines.push({ lane: 'topstitch', vertices: stations.map((t) => sample(t, offset(t), 1.05)) });
    const stitchStride = 3.2 / routeMm;
    const origin = zip.upperStop + (second ? stitchStride * 0.25 : 0);
    for (let index = Math.max(0, Math.floor((low - origin) / stitchStride)); ; index++) {
      const begin = Math.max(low, origin + index * stitchStride);
      const end = Math.min(high, origin + (index + 0.62) * stitchStride);
      if (begin >= high) break;
      if (end <= begin) continue;
      faces.push({
        lane: 'topstitch',
        vertices: [
          sample(begin, offset(begin) - 0.21, 1.05),
          sample(begin, offset(begin) + 0.21, 1.05),
          sample(end, offset(end) + 0.21, 1.05),
          sample(end, offset(end) - 0.21, 1.05),
        ],
      });
    }
    if (fly && high >= zip.lowerStop - epsilon) {
      const t = Math.max(low, zip.lowerStop - Math.min(6, stockMm * 0.15) / routeMm);
      lines.push({
        lane: 'bartack',
        vertices: [sample(t, 0.4, 1.05), sample(t, profile.stitch + 0.5, 1.05)],
      });
      for (let index = 0; index < 3; index++) {
        const a = Math.min(high, t + (index * 0.65) / routeMm);
        const b = Math.min(high, a + 0.35 / routeMm);
        faces.push({
          lane: 'bartack',
          vertices: [
            sample(a, 0.4, 1.14),
            sample(a, profile.stitch + 0.5, 1.14),
            sample(b, profile.stitch + 0.5, 1.14),
            sample(b, 0.4, 1.14),
          ],
        });
      }
    }
  }

  if (zip.settings.end !== 'Closed end' && high >= zip.lowerStop - epsilon) {
    const length = (second ? 9 : 12) / routeMm;
    const a = Math.max(low, high - length);
    const width = second ? 0.83 : 2.65;
    faces.push({
      lane: second ? 'pin' : 'retainer',
      vertices: [
        sample(a, -width, 1.7),
        sample(a, width, 1.7),
        sample(high, width, 1.7),
        sample(high, -width, 1.7),
      ],
    });
  }
  const hidden = zip.settings.installation === 'Hidden';
  const foldLip = hidden || zip.settings.installation === 'Centred' ? 0 : profile.lip;
  const folds =
    profile.lip || hidden
      ? [
          {
            axis: stableStations.map((t) => sample(t, foldLip, 0)),
            endDistanceMm: stableStations.map((t) => Math.min(t - low, high - t) * routeMm),
          },
        ]
      : [];
  return { key: part.key, faces, lines, folds };
}

export function zipperInstallationLayout(
  fixture: ShirtFixture,
  seam: ShirtSeam,
  pieceId: string,
  zip: Zipper,
): readonly Layout[] {
  const piece = fixture.pieces.find((piece) => piece.pieceId === pieceId);
  if (!piece) return [];
  const ring = piece.contours[0].vertices.map(({ pointMm }) => pointMm);
  const paths = zipperRenderPoints(fixture, seam, pieceId);
  if (!paths.length) return [];
  // Length used to author start/end is the mean of both sewing paths.
  const length = zipperOperationLength(fixture, seam);
  return paths.flatMap((part) => {
    const layout = partLayout(part, ring, zip, length);
    return layout ? [layout] : [];
  });
}
