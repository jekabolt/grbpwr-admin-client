import { describe, expect, it } from 'vitest';
import { dist, pathOf, project } from 'lib/grade-map/geom';
import { ringSelfIntersects, ringStrictlyInside } from 'components/managers/lekalo/vendor/lib/fusing-dxf/spline';
import { evenlySpacedSlashes, openSlashes, spreadCrossesPath, type Slash } from './fullness';

import { authoredQuadraticGrid, sampleAuthoredQuadratic } from 'components/managers/lekalo/vendor/lib/pattern-import/manifest/authored-internal';
import { readShirtDraftProject } from './draft-project';
import { mapShirtPieceFeatures } from './piece-edits';
import { applyWorkspacePattern, saveWorkspaceBoundaries } from './workspace-pieces';
import { assertSpreadSewing, rebaseSpreadSeams } from './fullness-seams';
import { applyShirtCustomSeams, type ShirtCustomSeam } from './sewing';

const outline = [{ x: 0, y: 0 }, { x: 180, y: 0 }, { x: 180, y: 150 }, { x: 0, y: 150 }];
const slash = (x: number): Slash => [{ x, y: 0 }, { x, y: 150 }];

describe('slash and spread', () => {
  it.each([{ x: 20, y: 50 }, { x: 150, y: 50 }])('keeps the selected panel and opens the fan exactly', (stationary) => {
    const result = openSlashes(outline, [slash(80)], 22, 'fan', undefined, { stationary });
    expect(result.map(stationary)).toEqual(stationary);
    expect(result.map({ x: stationary.x < 80 ? 150 : 20, y: 100 })).not.toEqual({ x: stationary.x < 80 ? 150 : 20, y: 100 });
    const opening = result.additions[0]!;
    expect(dist(opening.from, opening.returnFrom)).toBeCloseTo(0, 9);
    expect(dist(opening.to, opening.returnTo)).toBeCloseTo(22, 9);
    expect(ringSelfIntersects(result.outline)).toBe(false);
    const moving = { x: stationary.x < 80 ? 155 : 18, y: 80 };
    const control = { x: moving.x, y: 165 };
    expect(dist(result.map(moving), result.mapWithAnchor(control, moving))).toBeCloseTo(dist(moving, control), 9);
  });

  it('opens both ends equally and keeps the fold axis in place', () => {
    const fold: Slash = [{ x: 0, y: 0 }, { x: 0, y: 150 }];
    const result = openSlashes(outline, [slash(65), slash(125)], 18, 'parallel', undefined, { fold });
    expect(result.map(fold[0])).toEqual(fold[0]);
    expect(result.map(fold[1])).toEqual(fold[1]);
    expect(result.additions.map(({ from, returnFrom }) => dist(from, returnFrom))).toEqual([18, 18]);
    expect(result.additions.map(({ to, returnTo }) => dist(to, returnTo))).toEqual([18, 18]);
    expect(Math.max(...result.outline.map(({ x }) => x))).toBe(216);
  });

  it('spaces slashes by full curved-edge arclength, using both directions of the curve', () => {
    const fixed = [{ x: 0, y: 0 }, { x: 55, y: -8 }, { x: 180, y: 0 }];
    const moving = [{ x: 180, y: 150 }, { x: 150, y: 157 }, { x: 40, y: 164 }, { x: 0, y: 150 }];
    const slashes = evenlySpacedSlashes(fixed, moving, 5);
    const fixedPath = pathOf(fixed, false)!;
    const movingPath = pathOf([...moving].reverse(), false)!;
    expect(slashes).toHaveLength(5);
    for (const [index, [from, to]] of slashes.entries()) {
      expect(project(fixedPath, from).s / fixedPath.total).toBeCloseTo((index + 1) / 6, 8);
      expect(project(movingPath, to).s / movingPath.total).toBeCloseTo((index + 1) / 6, 8);
    }
  });

  it('keeps an opposite-wound imported sewing line inside the new cutting outline', () => {
    const sewing = [{ x: 10, y: 10 }, { x: 10, y: 140 }, { x: 170, y: 140 }, { x: 170, y: 10 }];
    const result = openSlashes(outline, [slash(80)], 15, 'fan', sewing, { stationary: { x: 20, y: 50 } });
    expect(ringStrictlyInside(result.sewing!, result.outline)).toBe(true);
    expect(result.sewing).toContainEqual({ x: 10, y: 140 });
  });

  it('blocks crossing slashes, fold ends and attached paths spanning a slash', () => {
    const fold: Slash = [{ x: 0, y: 0 }, { x: 0, y: 150 }];
    expect(() => openSlashes(outline, [slash(80), [{ x: 60, y: 0 }, { x: 120, y: 150 }]], 20, 'fan'))
      .toThrow('cannot cross');
    expect(() => openSlashes(outline, [[{ x: 0, y: 40 }, { x: 120, y: 150 }]], 20, 'fan', undefined, { fold }))
      .toThrow('fold line');
    expect(spreadCrossesPath([slash(80)], [{ x: 40, y: 65 }, { x: 120, y: 65 }])).toBe(true);
    expect(spreadCrossesPath([slash(80)], [{ x: 111, y: 65 }, { x: 120, y: 65 }])).toBe(false);
  });
});


async function spreadSeamFixture(opening: 'fan' | 'parallel', shape = outline, path = slash(65)) {
  const { fixture } = await readShirtDraftProject({
    kind: 'draft', id: '00000000-0000-0000-0000-000000000035', name: 'Spread QA', size: 'M',
  });
  const state = { removed: [], pieces: [{ id: 'a', name: 'A', outline: shape }] };
  const before = applyWorkspacePattern(fixture, state);
  const result = openSlashes(shape, [path], 18, opening, undefined, { stationary: { x: 20, y: 80 } });
  const original = before.pieces[0]!.contours[0].vertices;
  const points = [...result.outline];
  const vertexIds = points.map((point, index) => original.find(({ pointMm }) =>
    dist(result.map(pointMm), point) < 1e-8)?.vertexId ?? `a:spread:${index}`);
  const start = vertexIds.indexOf(original[0]!.vertexId);
  points.push(...points.splice(0, start));
  vertexIds.push(...vertexIds.splice(0, start));
  const after = applyWorkspacePattern(fixture, saveWorkspaceBoundaries(state, [
    { pieceId: 'a', role: 'cut-boundary', points, vertexIds },
  ]));
  const seam: ShirtCustomSeam = {
    id: 'qa', name: 'QA seam', direction: 'same', stitchOn: 'cut',
    a: { pieceId: 'a', from: 'a:cut:0', to: 'a:cut:1' },
    b: { pieceId: 'a', from: 'a:cut:2', to: 'a:cut:3' },
  };
  return { before, after, seam, result };
}

it('keeps the physical endpoints of a trimmed sewn edge on its panels', async () => {
  const { before, after, seam, result } = await spreadSeamFixture('parallel');
  const op = { ...seam, a: { ...seam.a, trim: [0.2, 0] as const, walkBackward: true as const } };
  const old = applyShirtCustomSeams(before, [op]);
  const untouchedTrims = applyShirtCustomSeams(after, [op]);
  expect(untouchedTrims.seams[0]!.sideA.samples[0]).toEqual({ x: 13, y: 0 });
  const updated = rebaseSpreadSeams(old, after, [op], 'a', result);
  const proposed = applyShirtCustomSeams(after, updated);
  expect(proposed.seams[0]!.sideA.samples[0]).toEqual({ x: 36, y: 0 });
  expect(proposed.seams[0]!.sideA.samples.at(-1)).toEqual({ x: 198, y: 0 });
  expect(proposed.seams[0]!.sideA.walkBackward).toBe(true);
  expect(() => assertSpreadSewing(old, proposed, 'a', result)).not.toThrow();
});

it('blocks spread if an equal-length lock would change the preview after applying', async () => {
  const { before, after, seam, result } = await spreadSeamFixture('fan');
  const locked = { ...seam, equalLength: true as const };
  expect(() => assertSpreadSewing(applyShirtCustomSeams(before, [locked]),
    applyShirtCustomSeams(after, [locked]), 'a', result)).toThrow('Unlock equal length on QA seam');
});

it('follows the sewn panel when a slash opens exactly at its existing seam-end vertex', async () => {
  const corner = { x: 65, y: -10 };
  const shape = [outline[0]!, corner, ...outline.slice(1)];
  const { before, after, seam, result } = await spreadSeamFixture('parallel', shape, [corner, { x: 65, y: 150 }]);
  const op = { ...seam, a: { pieceId: 'a', from: 'a:cut:1', to: 'a:cut:2' },
    b: { pieceId: 'a', from: 'a:cut:3', to: 'a:cut:4' } };
  const old = applyShirtCustomSeams(before, [op]);
  expect(() => assertSpreadSewing(old, applyShirtCustomSeams(after, [op]), 'a', result))
    .toThrow('Keep each slash clear of the ends of QA seam');
  const moved = rebaseSpreadSeams(old, after, [op], 'a', result);
  const updated = applyShirtCustomSeams(after, moved);
  expect(updated.seams[0]!.sideA.samples[0]).toEqual({ x: 83, y: -10 });
  expect(updated.seams[0]!.sideA.samples.at(-1)).toEqual({ x: 198, y: 0 });
  expect(() => assertSpreadSewing(old, updated, 'a', result)).not.toThrow();
});

it('preserves the exact DXF curve when only its control handle is across the slash', () => {
  const authoredQuadratic = [{ x: 80, y: 30 }, { x: 55, y: 75 }, { x: 80, y: 120 }] as const;
  const pts = sampleAuthoredQuadratic(authoredQuadraticGrid(authoredQuadratic)!)!;
  expect(spreadCrossesPath([slash(65)], pts)).toBe(false);
  const spread = openSlashes(outline, [slash(65)], 18, 'parallel', undefined, { stationary: { x: 20, y: 80 } });
  const result = mapShirtPieceFeatures({
    pieceLabel: 'A', materialLabel: null, quantity: 1, grain: null, fold: null, notches: [], drills: [],
    internal: [{ origin: 'operator', kind: 'internal', ranges: [], confidence: 1, pts, closed: false, authoredQuadratic }],
  }, 'A', spread.map, spread.mapWithAnchor).internal[0]!;
  expect(result.authoredQuadratic![1]).toEqual({ x: 73, y: 75 });
  expect(sampleAuthoredQuadratic(authoredQuadraticGrid(result.authoredQuadratic!)!)).toEqual(result.pts);
});

it('assigns a shared slash endpoint by the direction of submillimetre DXF samples', () => {
  const corner = { x: 65, y: -10 };
  const next = { x: 65.3, y: -9.973913 };
  const shape = [outline[0]!, corner, next, ...outline.slice(1)];
  const result = openSlashes(shape, [[corner, { x: 65, y: 150 }]], 18, 'parallel', undefined, { stationary: { x: 20, y: 80 } });
  expect(result.mapBoundaryEndpoint(corner, next)).toEqual({ x: 83, y: -10 });
  expect(result.mapBoundaryEndpoint(corner, outline[0]!)).toEqual(corner);
});
