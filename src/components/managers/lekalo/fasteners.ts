import { wsLocal } from 'lib/workspace/storage';
import { z } from 'zod';
import { fastenerFinishSchema } from './button-finishing';
import { inside } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import { patternImportDxfPhaseECadTablePieceKeyV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import {
  shirtWorkspaceIdentity,
  type ShirtFixture,
  type ShirtPoint,
  type ShirtWorkspaceRef,
} from './fixture';
import { fromPieceFraction, toPieceFraction } from './pattern-marks';
import type { DrillFeature, InternalFeature } from 'lib/pattern-import/types';
import { distanceToPolyline } from 'lib/grade-map/geom';
import { segIntersect } from 'lib/pattern-import/pieces/geom';
import { shirtGeneratedCut } from './sewing';

const fraction = z.number().min(0).max(1);
const station = z.object({
  pieceId: z.string().min(1),
  point: z.object({ x: fraction, y: fraction }),
});
export const shirtFastenerSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(80),
  diameterMm: z.number().min(3).max(60),
  holeAngle: z.number().min(-360).max(360),
  finish: fastenerFinishSchema.optional(),
  initiallyOpen: z.literal(true).optional(),
  replacesPlacket: z.literal(true).optional(),
  a: station,
  b: station,
});
export type ShirtFastener = z.infer<typeof shirtFastenerSchema>;
export type ShirtFastenerStation = z.infer<typeof station>;

export const fastenersKey = (fixture: ShirtWorkspaceRef) =>
  'lekalo:shirt-fasteners:1:' + shirtWorkspaceIdentity(fixture);

export function readShirtFasteners(fixture: ShirtFixture): readonly ShirtFastener[] {
  try {
    const pieces = new Set(fixture.pieces.map(({ pieceId }) => pieceId));
    // A saved empty list is a deliberate removal, including after ZIP import.
    const saved = wsLocal.getItem(fastenersKey(fixture));
    const data =
      saved === null
        ? fixture.sheetLayers?.fasteners ?? []
        : z.array(shirtFastenerSchema).parse(JSON.parse(saved));
    return data.filter(({ a, b }) => pieces.has(a.pieceId) && pieces.has(b.pieceId));
  } catch {
    return [];
  }
}

export function fastenerPoint(fixture: ShirtFixture, { pieceId, point }: ShirtFastenerStation) {
  const piece = fixture.pieces.find((value) => value.pieceId === pieceId);
  if (!piece) throw new Error('Choose a pattern piece for each side of the button.');
  return fromPieceFraction(piece, point);
}

export function buttonholeLengthMm(fastener: ShirtFastener) {
  return fastener.finish?.holeLengthMm ?? fastener.diameterMm + (fastener.finish ? 3 : 2);
}

export function buttonholePoints(fastener: ShirtFastener, center: ShirtPoint) {
  return buttonholeOutline(
    fastener.finish?.hole,
    buttonholeLengthMm(fastener),
    fastener.holeAngle,
    center,
  );
}

export function buttonholeOutline(
  type: NonNullable<ShirtFastener['finish']>['hole'] | undefined,
  lengthMm: number,
  angle: number,
  center: ShirtPoint,
) {
  const half = lengthMm / 2;
  const radians = (angle / 180) * Math.PI;
  const dx = half * Math.cos(radians);
  const dy = half * Math.sin(radians);
  if (!type || type === 'straight')
    return [
      { x: center.x - dx, y: center.y - dy },
      { x: center.x + dx, y: center.y + dy },
    ];
  const width = Math.min(half / 2, type === 'bound' ? 2 : 1.4);
  const local =
    type === 'keyhole'
      ? [
          [-half, 0],
          [-half + width, width],
          [-half + width * 2, width / 2],
          [half, width / 2],
          [half, -width / 2],
          [-half + width * 2, -width / 2],
          [-half + width, -width],
          [-half, 0],
        ]
      : type === 'round-end'
        ? [
            [-half, 0],
            [-half + width, width],
            [half - width, width],
            [half, 0],
            [half - width, -width],
            [-half + width, -width],
            [-half, 0],
          ]
        : [
            [-half, -width],
            [half, -width],
            [half, width],
            [-half, width],
            [-half, -width],
          ];
  return local.map(([x, y]) => ({
    x: center.x + x! * Math.cos(radians) - y! * Math.sin(radians),
    y: center.y + x! * Math.sin(radians) + y! * Math.cos(radians),
  }));
}

export function fastenerFootprints(fastener: ShirtFastener, button: ShirtPoint, hole: ShirtPoint) {
  const radius = Math.max(fastener.diameterMm, fastener.finish?.underbutton?.diameterMm ?? 0) / 2;
  const circle = Array.from({ length: 16 }, (_, i) => ({
    x: button.x + radius * Math.cos((2 * Math.PI * i) / 16),
    y: button.y + radius * Math.sin((2 * Math.PI * i) / 16),
  }));
  return { a: circle, b: [hole, ...buttonholePoints(fastener, hole)] };
}

export function fastenerClearances(
  fixture: ShirtFixture,
  pair: ShirtFastener,
  cuts?: ReadonlyMap<string, readonly ShirtPoint[]>,
) {
  const panel = (side: 'a' | 'b') => {
    const station = pair[side];
    const center = fastenerPoint(fixture, station);
    const piece = fixture.pieces.find(({ pieceId }) => pieceId === station.pieceId)!;
    const [boundary, ...voids] = piece.contours
      .filter(({ closed }) => closed)
      .map(({ vertices }) => vertices.map(({ pointMm }) => pointMm));
    const cut =
      cuts?.get(station.pieceId) ??
      fixture.authoredDartCuts?.get(station.pieceId) ??
      fixture.finishingCuts?.get(station.pieceId) ??
      shirtGeneratedCut(fixture, station.pieceId) ??
      boundary!;
    const rings = [cut, ...voids];
    const onCloth = (point: ShirtPoint) =>
      inside(point, cut) && !voids.some((ring) => inside(point, ring));
    const pointClearance = (point: ShirtPoint) =>
      (onCloth(point) ? 1 : -1) *
      Math.min(...rings.map((ring) => distanceToPolyline(point, ring, true)));
    return { center, rings, pointClearance };
  };
  const button = panel('a');
  const hole = panel('b');
  const radius = Math.max(pair.diameterMm, pair.finish?.underbutton?.diameterMm ?? 0) / 2;
  const aMm = button.pointClearance(button.center) - radius;
  const line = buttonholePoints(pair, hole.center);
  const segments = line.slice(1).map((end, i) => [line[i]!, end] as const);
  let bMm = Math.min(hole.pointClearance(hole.center), ...line.map(hole.pointClearance));
  if (bMm > 0) {
    for (const [index, ring] of hole.rings.entries()) {
      if (index && line.length > 2 && inside(ring[0]!, line)) {
        bMm = 0;
        break;
      }
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!;
        const b = ring[(i + 1) % ring.length]!;
        if (segments.some(([start, end]) => segIntersect(start, end, a, b))) {
          bMm = 0;
          break;
        }
        bMm = Math.min(bMm, distanceToPolyline(a, line, false));
      }
      if (bMm <= 0) break;
    }
  }
  return { aMm, bMm, holeLengthMm: buttonholeLengthMm(pair) };
}

export function checkFastenerFit(
  fixture: ShirtFixture,
  pair: ShirtFastener,
  cuts?: ReadonlyMap<string, readonly ShirtPoint[]>,
) {
  const clearance = fastenerClearances(fixture, pair, cuts);
  if (Math.min(clearance.aMm, clearance.bMm) < 1e-6)
    throw new Error('Keep the entire button and buttonhole inside their pieces.');
  if (clearance.holeLengthMm + 1e-6 < pair.diameterMm)
    throw new Error('The buttonhole needs to be at least as long as the button is wide.');
}

export function isPlacketFastener(fixture: ShirtFixture, pair: ShirtFastener) {
  const row = fixture.panelLayout?.buttonRow;
  return (
    !!row &&
    pair.a.pieceId === row.button &&
    pair.b.pieceId === row.hole &&
    (Boolean(pair.replacesPlacket) || /^placket-button-[1-9]\d*$/.test(pair.id))
  );
}

export function replacesCanonicalPlacket(fasteners: readonly ShirtFastener[]) {
  return fasteners.some((pair) => pair.replacesPlacket);
}

export function applyShirtFasteners(
  fixture: ShirtFixture,
  fasteners: readonly ShirtFastener[],
): ShirtFixture {
  if (!fasteners.length) return fixture;
  const pieceFeatures = new Map(fixture.pieceFeatures);
  const projectedFastenerMarks = new Set<DrillFeature | InternalFeature>();
  const row = fixture.panelLayout?.buttonRow;
  const placketPieces = row ? [row.button, row.hole] : [];
  const sourcePlacketDrills = new Map(
    placketPieces.map((id) => [id, canonicalPlacketMarks(fixture, id)]),
  );
  const canonicalPairs = canonicalPlacketFasteners(fixture);
  const key = (pieceId: string) => {
    const piece = fixture.pieces.find((piece) => piece.pieceId === pieceId)!;
    return patternImportDxfPhaseECadTablePieceKeyV1(piece.pieceId, piece.pieceLineKey);
  };
  const replacesPlacket = replacesCanonicalPlacket(fasteners);
  if (replacesPlacket && canonicalPairs.length) {
    for (const pieceId of placketPieces) {
      const station = key(pieceId);
      const features = pieceFeatures.get(station)!;
      const originalDrills = new Set(sourcePlacketDrills.get(pieceId));
      pieceFeatures.set(station, {
        ...features,
        drills: features.drills.filter((mark) => !originalDrills.has(mark)),
      });
    }
  }
  for (const fastener of fasteners) {
    const button = fastenerPoint(fixture, fastener.a);
    const hole = fastenerPoint(fixture, fastener.b);
    if (
      fastener.a.pieceId === fastener.b.pieceId &&
      Math.hypot(button.x - hole.x, button.y - hole.y) <=
        (fastener.initiallyOpen ? 0.5 : fastener.diameterMm)
    )
      throw new Error('Place the button and buttonhole at different positions.');
    const footprints = fastenerFootprints(fastener, button, hole);
    for (const [part, points] of [
      [fastener.a, footprints.a],
      [fastener.b, footprints.b],
    ] as const) {
      const piece = fixture.pieces.find(({ pieceId }) => pieceId === part.pieceId)!;
      const ring = piece.contours[0].vertices.map(({ pointMm }) => pointMm);
      if (!points.every((point) => inside(point, ring)))
        throw new Error('Keep the entire button and buttonhole inside their pieces.');
    }
    const index = canonicalPairs.findIndex(({ id }) => id === fastener.id);
    if (!replacesPlacket && index >= 0) {
      const original = canonicalPairs[index]!;
      for (const [pieceId, part] of [
        [original.a.pieceId, original.a],
        [original.b.pieceId, original.b],
      ] as const) {
        const station = key(part.pieceId);
        const features = pieceFeatures.get(station)!;
        const oldMark = sourcePlacketDrills.get(pieceId)?.[index];
        pieceFeatures.set(station, {
          ...features,
          drills: features.drills.filter((mark) => mark !== oldMark),
        });
      }
    }
    const stationA = key(fastener.a.pieceId);
    const featuresA = pieceFeatures.get(stationA)!;
    const sameDrill = featuresA.drills.find(
      ({ at, form, sizeMm }) =>
        form === 'circle' &&
        Math.abs((sizeMm ?? 0) - fastener.diameterMm) < 0.02 &&
        Math.hypot(at.x - button.x, at.y - button.y) < 0.35,
    );
    const buttonMark: DrillFeature = sameDrill ?? {
      kind: 'drill',
      at: button,
      form: 'circle',
      sizeMm: fastener.diameterMm,
      origin: 'operator',
      ranges: [],
      confidence: 1,
    };
    if (!sameDrill)
      pieceFeatures.set(stationA, { ...featuresA, drills: [...featuresA.drills, buttonMark] });
    const stationB = key(fastener.b.pieceId);
    const featuresB = pieceFeatures.get(stationB)!;
    const holeMark: InternalFeature = {
      kind: 'internal',
      pts: footprints.b.slice(1),
      label: fastener.name + ' buttonhole',
      closed: false,
      origin: 'operator',
      ranges: [],
      confidence: 1,
    };
    pieceFeatures.set(stationB, { ...featuresB, internal: [...featuresB.internal, holeMark] });
    projectedFastenerMarks.add(buttonMark);
    projectedFastenerMarks.add(holeMark);
  }
  return {
    ...fixture,
    pieceFeatures,
    authoredFasteners: fasteners,
    sourcePlacketDrills,
    projectedFastenerMarks,
  };
}

export function isFastenerClosed(
  buttoned: boolean,
  exceptions: readonly string[] | undefined,
  item: { id: string; initiallyOpen?: boolean },
) {
  return buttoned && Boolean(item.initiallyOpen) === Boolean(exceptions?.includes(item.id));
}

export function canonicalPlacketMarks(fixture: ShirtFixture, pieceId: string) {
  const row = fixture.panelLayout?.buttonRow;
  if (!row || (pieceId !== row.button && pieceId !== row.hole)) return [];
  const original = fixture.sourcePlacketDrills?.get(pieceId);
  if (original) return original;
  const piece = fixture.tableProjection.pieces.find((value) => value.pieceId === pieceId);
  if (!piece) return [];
  const key = patternImportDxfPhaseECadTablePieceKeyV1(piece.pieceId, piece.pieceLineKey);
  const drills = fixture.pieceFeatures.get(key)?.drills ?? [];
  return drills
    .filter(
      ({ origin, form, sizeMm }) => origin === 'detected' && form === 'circle' && (sizeMm ?? 0) > 0,
    )
    .sort((a, b) => b.at.y - a.at.y);
}

export function canonicalPlacketFasteners(fixture: ShirtFixture): ShirtFastener[] {
  const row = fixture.panelLayout?.buttonRow;
  if (!row) return [];
  const right = fixture.pieces.find(({ pieceId }) => pieceId === row.button);
  const left = fixture.pieces.find(({ pieceId }) => pieceId === row.hole);
  const buttons = canonicalPlacketMarks(fixture, row.button);
  const holes = canonicalPlacketMarks(fixture, row.hole);
  if (!right || !left || !buttons.length || holes.length !== buttons.length) return [];
  return buttons.map(({ at, sizeMm }, index) => ({
    id: 'placket-button-' + (index + 1),
    name: 'Placket button',
    diameterMm: sizeMm!,
    holeAngle: (left.grainDegrees ?? 90) - 90,
    a: { pieceId: right.pieceId, point: toPieceFraction(right, at) },
    b: { pieceId: left.pieceId, point: toPieceFraction(left, holes[index]!.at) },
  }));
}

export function effectiveShirtFasteners(fixture: ShirtFixture): readonly ShirtFastener[] {
  const authored = fixture.authoredFasteners ?? [];
  const canonical = canonicalPlacketFasteners(fixture);
  if (!canonical.length) return authored;
  if (replacesCanonicalPlacket(authored))
    return [
      ...authored.filter((pair) => isPlacketFastener(fixture, pair)),
      ...authored.filter((pair) => !isPlacketFastener(fixture, pair)),
    ];
  const byId = new Map(canonical.map((pair) => [pair.id, pair]));
  for (const pair of authored) byId.set(pair.id, pair);
  return [...byId.values()];
}
