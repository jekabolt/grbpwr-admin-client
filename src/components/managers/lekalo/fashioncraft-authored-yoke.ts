import { patternImportDxfPhaseECadTablePieceKeyV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import { simplify } from 'lib/pattern-import/write/geom';
import { pairFacingToYoke, prepareAuthoredYoke } from './authored-yoke';
import { pleatCrownStitches } from './pleat-crown';
import type { NeedleStation, SewingLine } from './fashioncraft-sewing-line';
import { shirtStitchingContour } from './sewing';
import type { ShirtFixture, ShirtPoint, ShirtSeam } from './fixture';

export type AuthoredYokeRoles = Readonly<{ yoke: string; facing: string; back: string }>;

type Stitch = { a: NeedleStation; b: NeedleStation };
type ChainMetrics = Readonly<{ lengthsM: readonly [number, number]; weightsM: readonly number[] }>;
type Joint = { pairs: readonly Stitch[]; chainMetrics: ChainMetrics };
const distance = (a: ShirtPoint, b: ShirtPoint) => Math.hypot(a.x - b.x, a.y - b.y);

function run(points: readonly ShirtPoint[]) {
  const arcs = [0];
  for (let i = 1; i < points.length; i++)
    arcs.push(arcs[i - 1]! + distance(points[i - 1]!, points[i]!));
  function locate(point: ShirtPoint) {
    let best = { gap: Infinity, arc: 0 };
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!,
        b = points[i]!;
      const dx = b.x - a.x,
        dy = b.y - a.y,
        length = arcs[i]! - arcs[i - 1]!;
      if (length < 1e-8) continue;
      const t = Math.max(
        0,
        Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (length * length)),
      );
      const gap = Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
      if (gap < best.gap) best = { gap, arc: arcs[i - 1]! + t * length };
    }
    return best.arc;
  }
  return { locate };
}

function line(
  cut: readonly ShirtPoint[],
  source: readonly ShirtPoint[],
  stations: readonly NeedleStation[],
  outward = false,
): SewingLine {
  const walk = run(source);
  const unique = [...new Set(stations)];
  const outline = simplify(source, false, 0.1).filter((point) =>
    unique.every((station) => distance(station.point, point) > 0.7),
  );
  const path = [...unique, ...outline.map((point) => ({ point, node: -1 }))]
    .map((station) => ({ station, arc: walk.locate(station.point) }))
    .sort((a, b) => a.arc - b.arc)
    .map(({ station }) => station);
  return { path, cut, outward };
}

function extendCrease(from: ShirtPoint, through: ShirtPoint, cut: readonly ShirtPoint[]) {
  const dx = through.x - from.x,
    dy = through.y - from.y;
  let first = Infinity;
  for (let i = 0; i < cut.length; i++) {
    const a = cut[i]!,
      b = cut[(i + 1) % cut.length]!;
    const ex = b.x - a.x,
      ey = b.y - a.y;
    const determinant = dx * ey - dy * ex;
    if (Math.abs(determinant) < 1e-8) continue;
    const qx = a.x - from.x,
      qy = a.y - from.y;
    const ray = (qx * ey - qy * ex) / determinant;
    const side = (qx * dy - qy * dx) / determinant;
    if (ray > 1 + 1e-7 && side >= -1e-7 && side <= 1 + 1e-7) first = Math.min(first, ray);
  }
  if (!Number.isFinite(first)) throw new Error('The authored fold does not reach the cut.');
  return { x: from.x + first * dx, y: from.y + first * dy };
}

export function canonicalShirtYokePlan(fixture: ShirtFixture) {
  if ((!fixture.canonicalShirt && !fixture.gradedShirt) || !fixture.backYokePleat) return;
  try {
    const plan = planAuthoredYoke(fixture, { yoke: 'BP', back: 'BP_1', facing: 'BP_2' });
    if (plan?.finishedPattern) return plan;
  } catch {
    // Edited DXF marks no longer describe the original crease.
  }
}

export function planAuthoredYoke(fixture: ShirtFixture, roles: AuthoredYokeRoles | undefined) {
  if (!roles) return;
  const seamFor = (first: string, second: string) =>
    fixture.seams.find(
      ({ sideA, sideB, sideATail, sideBTail }) =>
        !sideATail?.length &&
        !sideBTail?.length &&
        ((sideA.pieceId === first && sideB.pieceId === second) ||
          (sideA.pieceId === second && sideB.pieceId === first)),
    );
  const feature = (id: string) => {
    const piece = fixture.pieces.find(({ pieceId }) => pieceId === id);
    return (
      piece &&
      fixture.pieceFeatures.get(patternImportDxfPhaseECadTablePieceKeyV1(id, piece.pieceLineKey))
    );
  };
  const join = seamFor(roles.yoke, roles.back);
  const facingJoin = seamFor(roles.yoke, roles.facing);
  const back = feature(roles.back);
  const sewingContour = (id: string) => shirtStitchingContour(fixture, id) ??
    // Older imports may retain only the shared outline when no inset was provided.
    (fixture.exactShirtSource && fixture.backYokePleat
      ? fixture.pieces.find(({ pieceId }) => pieceId === id)?.contours[0].vertices.map(({ pointMm }) => pointMm)
      : undefined);
  const yokeSewing = sewingContour(roles.yoke);
  const facingSewing = sewingContour(roles.facing);
  if (
    !join ||
    !facingJoin ||
    join.stitchOn === 'cut' ||
    facingJoin.stitchOn === 'cut' ||
    !yokeSewing ||
    !back?.seamAllowance ||
    !facingSewing
  )
    return;
  const cuts = (seam: ShirtSeam, first: string) => {
    const a = seam.sideA.samples;
    const b =
      seam.direction === 'reversed' ? [...seam.sideB.samples].reverse() : seam.sideB.samples;
    return seam.sideA.pieceId === first ? ([a, b] as const) : ([b, a] as const);
  };
  const [cutYoke, cutBack] = cuts(join, roles.yoke);
  const [facingYoke, cutFacing] = cuts(facingJoin, roles.yoke);
  const backNotches = back.notches
    .map(({ at }) => at)
    .filter((point, index, all) =>
      all.slice(0, index).every((other) => distance(other, point) > 0.3),
    );
  if (backNotches.length < 3) return;
  const plan = prepareAuthoredYoke({
    yoke: { cutStations: cutYoke, sewingContour: yokeSewing },
    back: { cutStations: cutBack, sewingContour: back.seamAllowance.sewing },
    backNotches,
  });
  const stations = new Map<string, NeedleStation[]>();
  const needle = (piece: string, point: ShirtPoint) => {
    const list = stations.get(piece) ?? [];
    stations.set(piece, list);
    const existing = list.find((station) => distance(station.point, point) < 1e-5);
    if (existing) return existing;
    const station = { point, node: -1 };
    list.push(station);
    return station;
  };
  const order = (seam: ShirtSeam, a: NeedleStation, b: NeedleStation): Stitch =>
    seam.sideA.pieceId === roles.yoke ? { a, b } : { a: b, b: a };
  const first: Joint = {
    pairs: plan.stitchPairs.map(({ yoke, back }) =>
      order(join, needle(roles.yoke, yoke.sewing), needle(roles.back, back.sewing)),
    ),
    chainMetrics: orientedMetrics(join, plan.chainMetrics),
  };
  const turn = needle(roles.back, plan.pleat.turn.sewing);
  const root = needle(roles.back, plan.pleat.last.sewing);
  const guideFoot = (top: ShirtPoint) =>
    back.internal.flatMap(({ closed, pts }) => {
      if (closed || pts.length < 2) return [];
      const begin = pts[0]!;
      const end = pts.at(-1)!;
      const head = distance(begin, top) < distance(end, top) ? begin : end;
      const foot = head === begin ? end : begin;
      return distance(head, top) < 2 && foot.y < top.y - 100 ? [foot] : [];
    })[0];
  const outerFoot = guideFoot(root.point);
  const innerFoot = guideFoot(turn.point);
  const foldPaths =
    outerFoot && innerFoot && distance(outerFoot, innerFoot) < 2
      ? { outer: crease(root, outerFoot, innerFoot), inner: crease(turn, outerFoot, innerFoot) }
      : undefined;
  const knifePleat = foldPaths && {
    ...foldPaths,
    boundary: [foldPaths.outer.at(-1)!, foldPaths.inner.at(-1)!],
  };
  function crease(top: NeedleStation, outer: ShirtPoint, inner: ShirtPoint) {
    const foot = { x: (outer.x + inner.x) / 2, y: (outer.y + inner.y) / 2 };
    const count = Math.ceil(distance(foot, top.point) / 20);
    const edge = needle(roles!.back, extendCrease(foot, top.point, back!.seamAllowance!.cut));
    return [
      ...Array.from({ length: count }, (_, i) =>
        needle(roles!.back, {
          x: foot.x + ((top.point.x - foot.x) * i) / count,
          y: foot.y + ((top.point.y - foot.y) * i) / count,
        }),
      ),
      top,
      edge,
    ];
  }
  const flip = distance(facingYoke[0]!, cutYoke.at(-1)!) < distance(facingYoke[0]!, cutYoke[0]!);
  const facingCut = flip ? [...cutFacing].reverse() : cutFacing;
  const matchedFacing = pairFacingToYoke(
    plan.stitchPairs.map(({ yoke }) => yoke),
    facingCut,
    facingSewing,
  );
  const second: Joint = {
    pairs: matchedFacing.pairs.map(({ yoke, facing }) =>
      order(facingJoin, needle(roles.yoke, yoke.sewing), needle(roles.facing, facing.sewing)),
    ),
    chainMetrics: orientedMetrics(facingJoin, matchedFacing.chainMetrics),
  };
  function orientedMetrics(seam: ShirtSeam, chain: ChainMetrics): ChainMetrics {
    return seam.sideA.pieceId === roles!.yoke
      ? chain
      : { ...chain, lengthsM: [chain.lengthsM[1], chain.lengthsM[0]] };
  }

  const lines = new Map<string, SewingLine>([
    [roles.yoke, line(cutYoke, plan.yoke.sewingPath, stations.get(roles.yoke)!)],
    [
      roles.back,
      {
        ...line(
          cutBack,
          plan.back.sewingPath,
          stations
            .get(roles.back)!
            .filter(
              (station) =>
                station === root ||
                station === turn ||
                (!knifePleat?.outer.includes(station) && !knifePleat?.inner.includes(station)),
            ),
        ),
        knifePleat,
      },
    ],
    [
      roles.facing,
      line(facingCut, matchedFacing.facing.sewingPath, stations.get(roles.facing)!, true),
    ],
  ]);
  return {
    joints: new Map([
      [join.id, first],
      [facingJoin.id, second],
    ]),
    lines,
    finishedPattern: knifePleat && {
      joinId: join.id,
      facingId: facingJoin.id,
      joinBackSide: (join.sideA.pieceId === roles.back ? 0 : 1) as 0 | 1,
      facingBackingSide: (facingJoin.sideA.pieceId === roles.facing ? 0 : 1) as 0 | 1,
      plan,
      outer: [knifePleat.outer[0]!.point, root.point] as const,
      inner: [knifePleat.inner[0]!.point, turn.point] as const,
    },
    construction: knifePleat && {
      yoke: roles.yoke,
      facing: roles.facing,
      back: roles.back,
      operation: join.operationNumber,
      facingOperation: facingJoin.operationNumber,
      // Compensation for the take-up translates both outer wings toward the arranged center.
      offsetM: plan.pleat.intakeMm * 0.00044,
      footM: knifePleat.outer[0]!.point.y * 0.001,
      crownM: plan.pleat.last.sewing.y * 0.001,
      stitches: pleatCrownStitches(plan),
    },
  };
}
