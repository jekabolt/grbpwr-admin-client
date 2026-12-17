import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { readShirtDraftProject } from './draft-project';
import type { ShirtFixture } from './fixture';
import {
  initialFashionCraftPlacements,
  prepareFashionCraftInput,
  remapFashionCraftZipRails,
  type FashionCraftZipRail,
} from './fashioncraft-input';
import { prepareFashionCraftZippers } from './fashioncraft-zippers';
import {
  prepareFashionCraftZipSurfaces,
  projectFashionCraftZipSurfaces,
} from './fashioncraft-zip-surfaces';
import { applyShirtCustomSeams } from './sewing';
import { applyWorkspacePattern } from './workspace-pieces';
import { zipperInstallationLayout } from './zipper-installation';
import { zipperFoldConstruction } from './zipper-fold';
import { shirtTechPackData } from './tech-pack-data';
import {
  defaultZipper,
  setZipperOnRoute,
  selectZipperInstallation,
  zipperChange,
  zipperClosedRuns,
  zipperInstalledLengthMm,
  zipperSchema,
} from './zipper';

function piece(id: string) {
  return {
    id,
    name: id,
    outline: [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
      { x: 200, y: 260 },
      { x: 0, y: 260 },
    ],
  };
}

let fixture: ShirtFixture;
beforeAll(async () => {
  const { fixture: draft } = await readShirtDraftProject({
    kind: 'draft',
    id: '00000000-0000-0000-0000-000000000001',
    name: 'Zipper installation regression',
    size: 'M',
  });
  const base = applyWorkspacePattern(draft, {
    removed: [],
    pieces: [piece('left'), piece('right')],
  });
  fixture = applyShirtCustomSeams(base, [
    {
      id: 'zip-seam',
      name: 'Side seam',
      direction: 'same',
      stitchOn: 'sewing',
      a: { pieceId: 'left', from: 'left:cut:1', to: 'left:cut:2', walkBackward: true },
      b: { pieceId: 'right', from: 'right:cut:3', to: 'right:cut:0', crossesOrigin: true },
    },
  ]);
});

describe('zipper profile and installation', () => {
  it('lets 3D stops extend past the mounted length and bounds each two-way slider', () => {
    const seam = fixture.seams[0]!;
    const zip = setZipperOnRoute(fixture, seam, {
      ...defaultZipper, installation: 'Exposed', end: 'Two way',
    })[0]![1];
    const zipper = { ...zip, upperStop: 0.2, lowerStop: 0.7, opening: 0.3, bottomOpening: 0.2 };
    const withZip = { ...fixture, seams: [{ ...seam, zipper }] };
    const body = { bodyPositionsM: new Float32Array(48), bodyTriangles: new Uint32Array(12) };
    const input = prepareFashionCraftInput(withZip, initialFashionCraftPlacements(withZip), body);
    const handles = prepareFashionCraftZippers(withZip, input);
    const upperStop = handles.find(({ id }) => id.endsWith(':upperStop'))!;
    const lowerStop = handles.find(({ id }) => id.endsWith(':lowerStop'))!;
    const upper = handles.find(({ id }) => id.endsWith(':opening'))!;
    const lower = handles.find(({ id }) => id.endsWith(':bottomOpening'))!;
    expect(upperStop.path[0]?.fraction).toBe(0);
    expect(upperStop.at.fraction).toBe(0.2);
    expect(lowerStop.path.at(-1)?.fraction).toBe(1);
    expect(lowerStop.at.fraction).toBe(0.7);
    expect(upper.path[0]?.fraction).toBe(0.2);
    expect(upper.path.at(-1)?.fraction).toBeCloseTo(0.6);
    expect(lower.path[0]?.fraction).toBeCloseTo(0.35);
    expect(lower.path.at(-1)?.fraction).toBe(0.7);
    expect(zipperChange(zipper, 'opening', 1)).toEqual({ opening: 0.8 });
    expect(zipperChange(zipper, 'lowerStop', 1)).toEqual({ lowerStop: 1 });
  });

  it.each([
    ['Centred', 2, 2, 0],
    ['Lapped', 1, 1, 0],
    ['Hidden', 0, 0, 0],
    ['Exposed', 0, 2, 0],
    ['Fly', 1, 1, 1],
    ['Jacket front', 0, 2, 0],
  ] as const)('builds the physical chart for %s', (preset, covers, rows, bartacks) => {
    const seam = fixture.seams[0]!;
    const zip = setZipperOnRoute(
      fixture,
      seam,
      selectZipperInstallation(defaultZipper, preset),
    )[0]![1];
    const layouts = ['left', 'right'].flatMap((pieceId) =>
      zipperInstallationLayout(fixture, seam, pieceId, zip),
    );
    expect(layouts).toHaveLength(2);
    for (const [index, layout] of layouts.entries()) {
      const tape = layout.lines.find(({ lane }) => lane === 'tape')!;
      const piece = fixture.pieces[index]!;
      for (const { at } of [tape.vertices[0]!, tape.vertices.at(-1)!]) {
        expect(at.x).toBeGreaterThan(piece.cameraMm.minX + 1);
        expect(at.x).toBeLessThan(piece.cameraMm.maxX - 1);
      }
    }
    expect(
      layouts.filter((layout) => layout.faces.some(({ lane }) => lane === 'cover')),
    ).toHaveLength(covers);
    expect(
      layouts.flatMap(({ lines }) => lines).filter(({ lane }) => lane === 'topstitch'),
    ).toHaveLength(rows);
    expect(
      layouts.flatMap(({ lines }) => lines).filter(({ lane }) => lane === 'bartack'),
    ).toHaveLength(bartacks);
    const supports = layouts.flatMap(({ faces }) =>
      faces.filter(({ lane }) => lane === 'retainer' || lane === 'pin'),
    );
    expect(supports).toHaveLength(preset === 'Jacket front' ? 2 : 0);
    if (preset === 'Fly') {
      const row = layouts.flatMap(({ lines }) => lines).find(({ lane }) => lane === 'topstitch')!;
      const widths = row.vertices.map(({ at, section }) =>
        Math.hypot(at.x - section.point.x, at.y - section.point.y),
      );
      expect(Math.max(...widths)).toBeGreaterThan(10);
      expect(Math.min(...widths)).toBeCloseTo(0.8);
    }
  });

  it('keeps an asymmetric cover on the same logical side when authored seam sides cross', () => {
    const seam = fixture.seams[0]!;
    const base = setZipperOnRoute(
      fixture,
      seam,
      selectZipperInstallation(defaultZipper, 'Lapped'),
    )[0]![1];
    const zip = zipperSchema.parse({ ...base, swapSides: true });
    const covers = (pieceId: string) =>
      zipperInstallationLayout(fixture, seam, pieceId, zip).some(({ faces }) =>
        faces.some(({ lane }) => lane === 'cover'),
      );
    expect([covers('left'), covers('right')]).toEqual([false, true]);
  });

  it('keeps the continuous flap on the same piece through oppositely authored joins', async () => {
    const { fixture: draft } = await readShirtDraftProject({
      kind: 'draft',
      id: '00000000-0000-0000-0000-000000000002',
      name: 'Crossed zipper seams',
      size: 'M',
    });
    const left = piece('left');
    left.outline.splice(2, 0, { x: 200, y: 130 });
    const right = piece('right');
    right.outline.push({ x: 0, y: 130 });
    const base = applyWorkspacePattern(draft, { removed: [], pieces: [left, right] });
    const sewn = applyShirtCustomSeams(base, [
      {
        id: 'lower',
        name: 'Lower seam',
        direction: 'reversed',
        stitchOn: 'sewing',
        a: { pieceId: 'left', from: 'left:cut:1', to: 'left:cut:2' },
        b: { pieceId: 'right', from: 'right:cut:4', to: 'right:cut:0', crossesOrigin: true },
      },
      {
        id: 'upper',
        name: 'Upper seam',
        direction: 'reversed',
        stitchOn: 'sewing',
        a: { pieceId: 'right', from: 'right:cut:3', to: 'right:cut:4' },
        b: { pieceId: 'left', from: 'left:cut:2', to: 'left:cut:3' },
      },
    ]);
    const mounted = setZipperOnRoute(sewn, sewn.seams[0]!, selectZipperInstallation(defaultZipper, 'Lapped'));
    expect(mounted).toHaveLength(2);
    expect(mounted.filter(([, zip]) => zip.swapSides)).toHaveLength(1);
    const coversBySide = (pieceId: string) => mounted.filter(([id, zip]) => {
      const seam = sewn.seams.find((item) => item.id === id)!;
      return zipperInstallationLayout(sewn, seam, pieceId, zip)
        .some(({ faces }) => faces.some(({ lane }) => lane === 'cover'));
    });
    expect(coversBySide('left')).toHaveLength(2);
    expect(coversBySide('right')).toHaveLength(0);
  });

  it.each([
    ['Centred', 2], ['Lapped', 1], ['Hidden', 2], ['Fly', 1],
    ['Exposed', 0], ['Jacket front', 0],
  ] as const)('uses continuous folded cloth for %s', (preset, foldedPieces) => {
    const seam = fixture.seams[0]!;
    const zipper = setZipperOnRoute(fixture, seam, selectZipperInstallation(defaultZipper, preset))[0]![1];
    const fittedFixture = { ...fixture, seams: [{ ...seam, zipper }] };
    const openFixture = { ...fixture, seams: [{ ...seam, zipper: { ...zipper, opening: 0.41 } }] };
    const placements = initialFashionCraftPlacements(fittedFixture);
    const body = { bodyPositionsM: new Float32Array(48), bodyTriangles: new Uint32Array(12) };
    const input = prepareFashionCraftInput(fittedFixture, placements, body);
    expect(input.zipperClothFolds ?? []).toHaveLength(foldedPieces);
    const open = prepareFashionCraftInput(openFixture, placements, body);
    expect(open.vertices.map(({ flat }) => flat)).toEqual(input.vertices.map(({ flat }) => flat));
    expect(open.triangles).toEqual(input.triangles);
    expect(open.seams[0]?.pairs.length).toBeLessThan(input.seams[0]!.pairs.length);
    const mount = input.seams.filter(({ id }) => id.startsWith('zipper-return:'));
    expect(mount).toHaveLength(foldedPieces);
    expect(open.seams.filter(({ id }) => id.startsWith('zipper-return:'))).toEqual(mount);
    expect(mount.every(({ pairs }) => pairs.length > 10)).toBe(true);
    if (mount.length) {
      const finish = mount[0]!.operation;
      expect(finish).toBeGreaterThan(seam.operationNumber);
      expect(mount.every(({ operation }) => operation === finish)).toBe(true);
      const phases = input.options?.sewingApproachByOperation?.[finish];
      expect(phases?.map(({ stiffnessScale }) => stiffnessScale)).toEqual([0.08, 0.26, 0.57]);
    }
    const creases = input.options?.hemCreases ?? [];
    if (!foldedPieces) {
      expect(creases).toHaveLength(0);
      return;
    }
    expect(creases.length).toBeGreaterThan(20);
    const bent = new Set<number>();
    for (const [a, b] of creases) {
      const joined = input.triangles.filter((face) => face.includes(a) && face.includes(b));
      expect(joined).toHaveLength(2);
      const restDepth = input.vertices[a]!.world[2];
      for (const face of joined) {
        const other = face.find((vertex) => vertex !== a && vertex !== b)!;
        if (input.vertices[other]!.world[2] < restDepth - 0.0007) bent.add(other);
      }
    }
    expect(bent.size).toBeGreaterThan(5);
    const folds = fixture.pieces.flatMap(({ pieceId, contours }) => {
      const outline = contours[0].vertices.map(({ pointMm }) => pointMm);
      const project = zipperFoldConstruction(fittedFixture, pieceId, outline);
      expect(project.outline).toEqual(zipperFoldConstruction(openFixture, pieceId, outline).outline);
      return project.folds;
    });
    expect(folds).toHaveLength(foldedPieces);
    const positions = Float32Array.from(input.vertices.flatMap(({ world }) => world));
    const surfaces = projectFashionCraftZipSurfaces(
      prepareFashionCraftZipSurfaces(fittedFixture, input), positions, (_vertex, axis) => axis === 2 ? 1 : 0,
    );
    expect(surfaces.some(({ part }) => part === 'cover')).toBe(false);
  });

  it('forms a short lapped allowance and leaves the rest of the sewn edge as cut', () => {
    const seam = fixture.seams[0]!;
    const zipper = setZipperOnRoute(fixture, seam, {
      ...selectZipperInstallation(defaultZipper, 'Lapped'),
      lengthMm: 15,
    })[0]![1];
    const fittedFixture = { ...fixture, seams: [{ ...seam, zipper }] };
    const piece = fixture.pieces[0]!;
    const outline = piece.contours[0].vertices.map(({ pointMm }) => pointMm);
    const construction = zipperFoldConstruction(fittedFixture, piece.pieceId, outline);
    expect(construction.folds).toHaveLength(1);
    const extensions = construction.outline.filter(({ x }) => x > 200.01);
    expect(extensions.length).toBeGreaterThan(1);
    expect(extensions.every(({ y }) => y > 244.9)).toBe(true);
    const input = prepareFashionCraftInput(fittedFixture, initialFashionCraftPlacements(fittedFixture), {
      bodyPositionsM: new Float32Array(48), bodyTriangles: new Uint32Array(12),
    });
    expect(input.options?.pressedAllowanceCreases?.length).toBeGreaterThan(0);
  });

  it('locates the slider by arclength and weights only the closed part of a compound seam', () => {
    const zip = zipperSchema.parse({
      group: 'uneven', settings: { ...defaultZipper, end: 'Open end' },
      start: 0, end: 1, upperStop: 0, lowerStop: 1,
      opening: 0.3, bottomOpening: 0, reverse: false, stockMm: 125,
    });
    const stations = [[0, 0], [0.010, 0.012], [0.015, 0.019], [0.015, 0.019],
      [0.035, 0.040], [0.040, 0.049], [0.070, 0.085], [0.090, 0.110]] as const;
    const metrics = { lengthsM: [0.090, 0.110] as const, weightsM: stations.map(() => 0.1 / stations.length) };
    const run = zipperClosedRuns(zip, stations.length, stations, metrics)[0]!;
    expect([run.from, run.to]).toEqual([4, 8]);
    expect(run.metrics?.lengthsM[0]).toBeCloseTo(0.055);
    expect(run.metrics?.lengthsM[1]).toBeCloseTo(0.070);
    expect(run.metrics?.weightsM.reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(0.0625);
    expect(zipperClosedRuns({ ...zip, opening: 0.17 }, stations.length, stations, metrics)[0]?.from).toBe(3);
    const crossing = zipperClosedRuns({ ...zip, opening: 0.1 }, stations.length, stations, metrics)[0]!;
    expect(crossing.from).toBe(1);
    expect(crossing.metrics?.weightsM.every((weight) => weight > 0)).toBe(true);
  });

  it('remaps complete zipper groups and preserves their material stations', () => {
    const first: FashionCraftZipRail = {
      id: 'rail', group: 'paired', operation: 10,
      pairs: [[0, 5], [1, 6]], arcs: [[0, 0], [0.2, 0.21]],
      chainMetrics: { lengthsM: [0.2, 0.21], weightsM: [0.1025, 0.1025] },
    };
    const reflected: FashionCraftZipRail = {
      ...first, id: 'rail:fold-copy', pairs: [[2, 7], [3, 8]],
    };
    const separate: FashionCraftZipRail = { ...first, id: 'other', group: 'independent' };
    const rails = [first, reflected, separate];
    const shifted = remapFashionCraftZipRails(rails, (i) => i + 20);
    expect(shifted?.[1]).toEqual({ ...reflected, pairs: [[22, 27], [23, 28]] });
    expect(remapFashionCraftZipRails(rails, (i) => i === 8 ? undefined : i)).toEqual([separate]);
    expect(remapFashionCraftZipRails(rails, (i) => i === 3 ? 2 : i === 8 ? 7 : i))
      .toEqual([separate]);
  });

  it('installs a new zipper with its upper stop toward the higher fitted end', () => {
    const seam = fixture.seams[0]!;
    const onTable = setZipperOnRoute(fixture, seam, defaultZipper)[0]![1];
    const height: readonly [number, number] = onTable.reverse ? [1.5, 1.2] : [1.2, 1.5];
    const mounted = setZipperOnRoute(fixture, seam, defaultZipper, (id) =>
      id === seam.id ? height : undefined,
    )[0]![1];
    expect(mounted.reverse).toBe(!onTable.reverse);
    expect(mounted.stockMm).toBe(onTable.stockMm);
    const almostLevel = setZipperOnRoute(fixture, seam, defaultZipper, () => [1.2, 1.2002])[0]![1];
    expect(almostLevel.reverse).toBe(onTable.reverse);
    const saved = { ...fixture, seams: [{ ...seam, zipper: mounted }] };
    const edited = setZipperOnRoute(saved, saved.seams[0]!, defaultZipper, () => [height[1], height[0]]);
    expect(edited[0]![1]).toEqual(mounted);
  });

  it('retains the saved compound zipper fractions when its colour changes', () => {
    const first = fixture.seams[0]!;
    const full = setZipperOnRoute(fixture, first, defaultZipper)[0]![1];
    const firstZip = { ...full, start: 0, end: 0.67, opening: 0.42 };
    const secondZip = { ...full, start: 0.67, end: 1, opening: 0.42, reverse: true };
    const saved = { ...fixture, seams: [{ ...first, zipper: firstZip }, { ...first, id: 'continued', zipper: secondZip }] };
    const changed = setZipperOnRoute(saved, saved.seams[0]!, { ...defaultZipper, tapeColor: '#eb2146' });
    for (const [index, [, zipper]] of changed.entries()) {
      const previous = saved.seams[index]!.zipper;
      expect(zipper).toEqual({ ...previous, settings: { ...previous.settings, tapeColor: '#eb2146' } });
    }
  });

  it.each([
    [65, 0.2, 0.45, 100],
    [240, 1 - 240 / 260, 1, 275],
    [undefined, 0, 1, 300],
  ] as const)('measures an edited zipper length of %s between the stops', (lengthMm, upper, lower, stock) => {
    const seam = fixture.seams[0]!;
    const settings = { ...defaultZipper, end: 'Two way' as const, lengthMm: 130 };
    const installed = setZipperOnRoute(fixture, seam, settings)[0]![1];
    const zipper = { ...installed, upperStop: 0.2, lowerStop: 0.7, opening: 0.4, bottomOpening: 0.25 };
    const sewn = { ...seam, zipper };
    const fitted = { ...fixture, seams: [sewn] };
    const edited = setZipperOnRoute(fitted, sewn, { ...settings, lengthMm, sliderType: 'Pin-lock' })[0]![1];

    expect(edited.upperStop).toBeCloseTo(upper);
    expect(edited.lowerStop).toBeCloseTo(lower);
    expect(edited.stockMm).toBe(stock);
    expect(edited.group).toBe(zipper.group);
    expect(edited.opening).toBe(0.4);
    expect(edited.bottomOpening).toBe(0.25);
    expect(zipperInstalledLengthMm(fitted, [{ seam: sewn, zipper: edited }])).toBeCloseTo(lengthMm ?? 260);
  });

  it('rejects a custom length that exceeds the available zipper route', () => {
    const seam = fixture.seams[0]!;
    expect(() => setZipperOnRoute(fixture, seam, { ...defaultZipper, lengthMm: 2999 }))
      .toThrow('This route has 260 mm available.');
    const saved = setZipperOnRoute(fixture, seam, defaultZipper)[0]![1];
    const placedSeam = { ...seam, zipper: saved };
    expect(() => setZipperOnRoute({ ...fixture, seams: [placedSeam] }, placedSeam,
      { ...defaultZipper, lengthMm: 2999 })).toThrow('This route has 260 mm available.');
  });

  it('lists one complete production specification in route order for a compound zipper', () => {
    const seam = fixture.seams[0]!;
    const settings = { ...defaultZipper, tapeColor: '#c83267', teethColor: '#2154a0', hardwareColor: '#884421' };
    const original = setZipperOnRoute(fixture, seam, settings)[0]![1];
    const first = { ...original, start: 0, end: 0.5, upperStop: 0.25, lowerStop: 0.75 };
    const second = { ...first, start: 0.5, end: 1 };
    const sewn = {
      ...fixture,
      seams: [
        { ...seam, id: 'later', name: 'Underarm', operationNumber: 40, zipper: second },
        { ...seam, name: 'Side seam', operationNumber: 20, zipper: first },
      ],
    };
    const data = shirtTechPackData(sewn, { placements: initialFashionCraftPlacements(sewn) }, 'mm');
    expect(data.zippers).toHaveLength(1);
    expect(data.zippers[0]).toMatchObject({
      name: 'Side seam / Underarm',
      installation: 'Centred',
      dimensions: '260.0 mm between stops · 6.2 mm teeth width',
      operations: 'Operations 20 → 40',
      colors: 'Tape #c83267 · Teeth #2154a0 · Hardware #884421',
    });
    expect(data.finishRows.filter(({ id }) => id === original.group)).toHaveLength(1);
  });

  it('projects finite mounting faces on the deformed body without replacing the sewing operation', () => {
    const seam = fixture.seams[0]!;
    const zipper = setZipperOnRoute(
      fixture,
      seam,
      selectZipperInstallation(defaultZipper, 'Exposed'),
    )[0]![1];
    const fittedFixture = { ...fixture, seams: [{ ...seam, zipper }] };
    const placement = initialFashionCraftPlacements(fittedFixture);
    const input = prepareFashionCraftInput(fittedFixture, placement, {
      bodyPositionsM: new Float32Array(48),
      bodyTriangles: new Uint32Array(12),
    });
    const positions = Float32Array.from(input.vertices.flatMap(({ world }) => world));
    const surfaces = prepareFashionCraftZipSurfaces(fittedFixture, input);
    const geometry = projectFashionCraftZipSurfaces(surfaces, positions, (_vertex, axis) =>
      axis === 2 ? 1 : 0,
    );
    expect(input.seams.map(({ id }) => id)).toEqual([seam.id]);
    expect(geometry).toHaveLength(6);
    expect(
      geometry.every(
        ({ positionsM }) => positionsM.length % 9 === 0 && positionsM.every(Number.isFinite),
      ),
    ).toBe(true);
    expect(
      geometry
        .filter(({ part }) => part === 'teeth')
        .every(({ positionsM }) => positionsM.length > 200),
    ).toBe(true);
  });
});

const originalShirtPath = process.env.LEKALO_SHIRT_TEST_DXF;
it.skipIf(!originalShirtPath)(
  'keeps a fully open sleeve zipper in the solver without scheduling its absent stitches',
  async () => {
    const { prepareLekaloShirtFixture } = await import('./fixture');
    const original = await prepareLekaloShirtFixture(
      new Uint8Array(await readFile(originalShirtPath!)).buffer,
    );
    const underarm = original.seams.find(({ operationNumber }) => operationNumber === 90)!;
    const zippers = new Map(
      setZipperOnRoute(original, underarm, selectZipperInstallation(defaultZipper, 'Lapped')),
    );
    const placements = initialFashionCraftPlacements(original);
    const positions: number[] = [];
    for (let station = 0; station <= 75; station++) {
      for (let i = 0; i < 24; i++) {
        const angle = (2 * Math.PI * i) / 24;
        positions.push(0.17 * Math.cos(angle), 0.02 * station, 0.1 * Math.sin(angle));
        if (station > 60) continue;
        for (const sign of [-1, 1]) {
          positions.push(
            sign * (0.23 + 0.006 * station + 0.04 * Math.cos(angle)),
            1.2 - 0.008 * station + 0.03 * Math.cos(angle),
            0.01 + 0.05 * Math.sin(angle),
          );
        }
      }
    }
    const body = {
      bodyPositionsM: Float32Array.from(positions),
      bodyTriangles: new Uint32Array(12),
    };
    for (const opening of [0, 1]) {
      const fixture = {
        ...original,
        seams: original.seams.map((seam) => {
          const zipper = zippers.get(seam.id);
          return zipper ? { ...seam, zipper: { ...zipper, opening } } : seam;
        }),
      };
      const input = prepareFashionCraftInput(fixture, placements, body, {
        useDefaultTorso: true,
        stageDefaultCollar: true,
      });
      const sleeveRail = input.zipperRails?.find(({ operation }) => operation === 90);
      expect(sleeveRail?.pairs.length).toBeGreaterThan(0);
      expect(input.seams.some(({ operation }) => operation === 90)).toBe(opening === 0);
      expect(input.options?.sewingFramesByOperation?.[90]).toBe(opening === 0 ? 6 : undefined);
      expect(input.options?.sewingFramesByOperation?.[100]).toBe(6);
    }
  },
  30_000,
);
