import { dist } from 'lib/grade-map/geom';
import assembly from './assembly.json';
import type { ShirtFixture, ShirtPoint, ShirtSeam, ShirtSide } from './fixture';
import type { SeamLengthDiagnostic } from './seam-length-check';
import { planSeamWalk, type SeamWalkPlan } from './seam-walk';
import { seamChains } from './seam-chain';

export type SleeveSide = 'right' | 'left';
export type SleeveRegion = 'front' | 'back';
export type CapReviewSelection = { side: SleeveSide; region?: SleeveRegion; section?: string };
type Run = { pieceId: string; points: readonly ShirtPoint[] };
type CapPlace = 'front' | 'yoke' | 'back';
type CapLengths = { cap: number; armhole: number; target?: number };

export type CapSector = CapLengths & {
  id: string;
  seam: ShirtSeam;
  title: string;
  runs: Run[];
  notchEnds: readonly boolean[];
  warning?: string;
};

type CapWarning = { message: string; seam?: ShirtSeam };
type CapRegion = {
  key: SleeveRegion;
  sum?: CapLengths;
  sectors: CapSector[];
  warnings: CapWarning[];
};
type CapReview = {
  side: SleeveSide;
  regions: readonly CapRegion[];
  sum?: CapLengths;
};

const assemblyIds = new Map(assembly.seams.map(({ id, label }) => [label, id]));
const armholes = new Map(assembly.seams.flatMap(({ id, label, sideA, sideB }) => {
  const match = /^([RL]) armhole ([123])$/.exec(label);
  if (!match) return [];
  const side: SleeveSide = match[1] === 'R' ? 'right' : 'left';
  const place: CapPlace = match[2] === '2' ? 'yoke' : match[2] === (side === 'right' ? '1' : '3') ? 'front' : 'back';
  return [[id, { side, place, sleeveId: String(sideA[0]).replace(/_M$/, ''), armholeId: String(sideB[0]).replace(/_M$/, '') }]] as const;
}));

export function sleeveCapSide(seamId: string) {
  return armholes.get(seamId)?.side;
}

export function sumCapLengths(rows: readonly CapLengths[]): CapLengths {
  const sum = (field: keyof CapLengths) => rows.reduce((total, row) => total + (row[field] ?? 0), 0);
  return {
    cap: sum('cap'),
    armhole: sum('armhole'),
    target: rows.every(({ target }) => target !== undefined) ? sum('target') : undefined,
  };
}

function measure(a: number, b: number, expectedB: number | undefined, sleeveIsA: boolean): CapLengths {
  return {
    cap: sleeveIsA ? a : b,
    armhole: sleeveIsA ? b : a,
    target: expectedB === undefined ? undefined : sleeveIsA ? a - expectedB : expectedB - a,
  };
}

function matchingStart(run: ShirtSide, adjoining: ShirtSide | undefined) {
  if (!adjoining) return;
  const [a, b] = [adjoining.samples[0], adjoining.samples.at(-1)];
  const [start, end] = [run.samples[0], run.samples.at(-1)];
  if (!a || !b || !start || !end) return;
  const startMatches = Math.min(dist(start, a), dist(start, b)) <= 0.1;
  const endMatches = Math.min(dist(end, a), dist(end, b)) <= 0.1;
  if (startMatches !== endMatches) return startMatches;
}

function overlaps(run: ShirtSide, adjoining: ShirtSide | undefined) {
  if (!adjoining) return false;
  const [a, b] = run.range;
  const [c, d] = adjoining.range;
  return [-1, 0, 1].some((shift) => Math.min(b, d + shift) - Math.max(a, c + shift) > 1e-6);
}

function sectionNames(place: CapPlace, count: number) {
  const from = place === 'back' ? 'Yoke join' : 'Shoulder';
  const to = place === 'yoke' ? 'yoke join' : 'underarm';
  const stops = [from, ...Array.from({ length: count - 1 }, (_, index) =>
    count === 2 ? 'notch' : 'notch ' + (index + 1)), to];
  return stops.slice(1).map((next, index) => {
    const prior = stops[index]!;
    return prior[0]!.toUpperCase() + prior.slice(1) + ' to ' + next;
  });
}

function sewingRuns(sections: SeamWalkPlan['sections'][number]) {
  return [...sections.a, ...sections.b].map(({ pieceId, stations }) => ({
    pieceId, points: stations.map(({ pointMm }) => pointMm),
  }));
}

export function sleeveCapReviews(fixture: ShirtFixture, measured: readonly SeamLengthDiagnostic[]): CapReview[] {
  return (['right', 'left'] as const).flatMap((side) => {
    const expected = [...armholes].filter(([, definition]) => definition.side === side);
    const entries = new Map(expected.flatMap(([id, definition]) => {
      const seam = fixture.seams.find((value) => value.id === id);
      if (!seam) return [];
      const sleeveIsA = seam.sideA.pieceId === definition.sleeveId && seam.sideB.pieceId === definition.armholeId;
      const sleeveIsB = seam.sideB.pieceId === definition.sleeveId && seam.sideA.pieceId === definition.armholeId;
      const confirmed = (sleeveIsA || sleeveIsB) && !seam.sideATail?.length && !seam.sideBTail?.length;
      return [[definition.place, {
        seam, sleeveIsA, run: confirmed ? (sleeveIsA ? seam.sideA : seam.sideB) : undefined,
        body: sleeveIsA ? seam.sideB : seam.sideA,
      }]] as const;
    }));
    if (!entries.size) return [];
    const front = entries.get('front')?.run;
    const yoke = entries.get('yoke')?.run;
    const back = entries.get('back')?.run;
    const shirtSide = side === 'right' ? 'Right' : 'Left';
    const around = (label: string) => {
      const seam = fixture.seams.find(({ id }) => id === assemblyIds.get(label));
      return seam ? seamChains(seam).flat() : [];
    };
    const shoulder = around(shirtSide + ' shoulder');
    const sideSeam = around(shirtSide + ' side');
    const yokeJoin = around('Back yoke');
    const underarm = around(shirtSide[0] + ' sleeve underarm');

    function getRegion(key: SleeveRegion): CapRegion {
      const places: CapPlace[] = key === 'front' ? ['front'] : ['yoke', 'back'];
      const warnings: CapWarning[] = [];
      const sectors = places.flatMap<CapSector>((place) => {
        const operation = entries.get(place);
        const area = place === 'front' ? 'Front' : place === 'yoke' ? 'Yoke' : 'Lower back';
        if (!operation?.run) {
          warnings.push({ message: area + ': check the sleeve and armhole connection.' });
          return [];
        }
        const { seam, sleeveIsA, run, body } = operation;
        const row = measured.find((value) => value.seam.id === seam.id);
        if (!row) {
          warnings.push({ message: area + ': verify the stitch lines in Sewing lengths.' });
          return [];
        }
        const adjoining = place === 'yoke' ? front : yoke;
        const startsAtJoint = matchingStart(run, adjoining);
        const otherYokeEnd = place === 'yoke' ? matchingStart(run, back) : undefined;
        const opposite = place === 'back' ? front : back;
        if (startsAtJoint === undefined || (place === 'yoke' && (otherYokeEnd === undefined || startsAtJoint === otherYokeEnd)) ||
            overlaps(run, adjoining) || overlaps(run, opposite) ||
            (place !== 'yoke' && !underarm.some((edge) => edge.pieceId === run.pieceId &&
              matchingStart(run, edge) === !startsAtJoint))) {
          warnings.push({ message: area + ': check the adjoining sleeve cap spans.', seam });
          return [];
        }
        const backward = Boolean(run.walkBackward) !== (!sleeveIsA && seam.direction === 'reversed');
        const bodyFirstJoint = (place === 'back' ? yokeJoin : shoulder).find(({ pieceId }) => pieceId === body.pieceId);
        const bodyLastJoint = (place === 'yoke' ? yokeJoin : sideSeam).find(({ pieceId }) => pieceId === body.pieceId);
        const bodyStartsAtJoint = matchingStart(body, bodyFirstJoint);
        if (bodyStartsAtJoint === undefined || matchingStart(body, bodyLastJoint) !== !bodyStartsAtJoint) {
          warnings.push({ message: area + ': check the armhole ends at adjoining seams.', seam });
          return [];
        }
        const bodyBackward = Boolean(body.walkBackward) !== (sleeveIsA && seam.direction === 'reversed');
        if ((startsAtJoint !== backward) !== (bodyStartsAtJoint !== bodyBackward)) {
          warnings.push({ message: area + ': reverse the seam to pair the corresponding ends.', seam });
          return [];
        }

        const walk = planSeamWalk(fixture, seam);
        if (walk.status === 'blocked') {
          const warning = walk.message;
          return [{
            ...measure(row.a, row.b, row.notches?.message ? undefined : row.expectedB, sleeveIsA),
            id: seam.id, seam, title: area + ' seam', warning, notchEnds: [],
            runs: row.sides.flat().map(({ pieceId, samples }) => ({ pieceId, points: samples })),
          }];
        }
        const warning = walk.staleEase ? 'Review the saved ease targets for these notch pairs.'
          : place === 'front' && walk.sections.length === 1 ? 'No paired notches on the front seam.' : undefined;
        const sections = walk.sections.map((sector, i) => ({
          ...measure(sector.aMm, sector.bMm,
            sector.easeMm !== undefined ? sector.aMm + sector.easeMm : walk.staleEase ? undefined : sector.aMm * walk.ratio,
            sleeveIsA),
          id: seam.id + ':' + sector.key, seam, runs: sewingRuns(sector),
          notchEnds: [Boolean(walk.stops[i]?.notch), Boolean(walk.stops[i + 1]?.notch)],
          warning,
        }));
        if (startsAtJoint === backward) sections.reverse();
        const titles = sectionNames(place, sections.length);
        return sections.map((section, index) => ({ ...section, title: titles[index]! }));
      });
      return { key, sectors, warnings, sum: !warnings.length && sectors.length ? sumCapLengths(sectors) : undefined };
    }
    const regions = [getRegion('front'), getRegion('back')];
    const totals = regions.flatMap(({ sum }) => sum ? [sum] : []);
    return [{ side, regions, sum: totals.length === regions.length ? sumCapLengths(totals) : undefined }];
  });
}

export function capReviewSelection(reviews: readonly CapReview[], selection: CapReviewSelection) {
  const review = reviews.find(({ side }) => side === selection.side);
  const picked = review?.regions.find(({ key }) => key === selection.region);
  const all = (picked ? [picked] : review?.regions ?? []).flatMap(({ sectors }) => sectors);
  const sector = selection.section && all.find(({ id }) => id === selection.section);
  return sector ? [sector] : all;
}
