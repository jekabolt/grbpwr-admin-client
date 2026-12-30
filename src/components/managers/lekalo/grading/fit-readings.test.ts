import { expect, it } from 'vitest';
import {
  BufferAttribute,
  BufferGeometry,
  Mesh,
  MeshBasicMaterial,
  Raycaster,
  Vector3,
} from 'three';
import {
  comparisonChart,
  comparisonStrain,
  edgeTitle,
  fittingLayers,
  nearbyStitching,
} from './fit-readings';
it('copies a finite reading per triangle before the simulation buffer can be reused', () => {
  const strain = new Float32Array([0.125, -0.0625]);
  const frame = { positionsM: new Float32Array(18), fitMapValues: { strain } };
  const stored = comparisonStrain(frame);
  strain.fill(0);
  expect(Array.from(stored!)).toEqual([0.125, -0.0625]);
  expect(comparisonStrain(frame)).toEqual(strain);
});
it('does not imply a neutral or comparable map if triangle data are missing, malformed or invalid', () => {
  const positionsM = new Float32Array(9);
  expect(comparisonStrain({ positionsM })).toBeUndefined();
  for (const data of [[], [NaN], [Infinity], [0, 1]]) {
    expect(
      comparisonStrain({ positionsM, fitMapValues: { strain: new Float32Array(data) } }),
    ).toBeUndefined();
  }
});
it('names only identifiable locations, independent of translation and path direction', () => {
  const outline = [
    { x: 12, y: -210 },
    { x: 95, y: -210 },
    { x: 95, y: -80 },
    { x: 12, y: -80 },
  ];
  expect(edgeTitle(outline.slice(0, 2).reverse(), outline)).toBe('Lower edge');
  expect(edgeTitle(outline.slice(1, 3), outline)).toBe('Right edge');
  expect(edgeTitle(outline.slice(2), outline)).toBe('Upper edge');
  expect(edgeTitle([outline[0], outline[2]], outline)).toBeUndefined();
  expect(edgeTitle([], outline)).toBeUndefined();
});

it('resolves overlapping panels and folds only in front of the mannequin, without counting shared edges twice', () => {
  const cloth = {},
    body = {};
  const frame = {
    pieces: [
      { id: 'yoke', start: 0, count: 2 },
      { id: 'back', start: 2, count: 2 },
    ],
    strain: new Float32Array([0.125, 0, -0.0625, 0]),
  };
  const surface = (faceIndex: number, distance: number) => ({ faceIndex, distance, object: cloth });
  const stop = { distance: 2, object: body };
  const hits = [
    surface(0, 1),
    surface(1, 1),
    surface(2, 1.005),
    surface(3, 1.01),
    stop,
    surface(1, 3),
  ];
  expect(fittingLayers(hits, cloth, frame).map((p) => [p.id, p.lengthPercent])).toEqual([
    ['yoke', 112.5],
    ['back', 93.75],
    ['back', 100],
  ]);
  expect(fittingLayers([stop, ...hits], cloth, frame)).toEqual([]);
  expect(fittingLayers([surface(12, 1), ...hits], cloth, frame)).toEqual([]);
  expect(fittingLayers(hits, cloth, { pieces: frame.pieces })[0]?.lengthPercent).toBeUndefined();
});

it('takes the chart from the last expanded frame, and rejects missing or partial chart data', () => {
  const positionsM = new Float32Array(9);
  const patternPositionsMm = new Float32Array([-300, 20, 0, 20, 0, 120]);
  const copy = comparisonChart({ positionsM, patternPositionsMm });
  patternPositionsMm.fill(0);
  expect(copy?.[0]).toBe(-300);
  expect(comparisonChart({ positionsM })).toBeUndefined();
  for (const values of [[], [3, 2], [1, 1, 1, 1, 1, Infinity], [1, 1, 1, 1, NaN, 1]]) {
    expect(
      comparisonChart({ positionsM, patternPositionsMm: new Float32Array(values) }),
    ).toBeUndefined();
  }
  expect(
    comparisonChart({ positionsM: new Float32Array(6), patternPositionsMm: new Float32Array(4) }),
  ).toBeUndefined();
});

it('interpolates original millimetres independently at both layers of a tilted cloth surface', () => {
  const surface = new BufferGeometry();
  const mesh = new Mesh(surface, new MeshBasicMaterial());
  const pieces = [
    { id: 'outer', start: 0, count: 1 },
    { id: 'inner', start: 1, count: 1 },
  ];
  const positionsM = new Float32Array([0, 0, 1, 2, 0, 2, 0, 1, 1, 0, 0, 0, 2, 0, 0, 0, 1, 0]);
  const patternPositionsMm = new Float32Array([
    -350, 20, -150, 20, -350, 120, 400, 200, 400, 400, 500, 200,
  ]);
  surface.setAttribute('position', new BufferAttribute(positionsM, 3));
  const ray = new Raycaster(new Vector3(0.5, 0.5, 3), new Vector3(0, 0, -1));
  const pick = () => fittingLayers(ray.intersectObject(mesh), mesh, { pieces });
  expect(pick()[0].pointMm).toBeUndefined();
  surface.setAttribute(
    'uv',
    new BufferAttribute(comparisonChart({ positionsM, patternPositionsMm })!, 2),
  );
  expect(pick().map(({ id, pointMm }) => [id, pointMm])).toEqual([
    ['outer', { x: -300, y: 70 }],
    ['inner', { x: 450, y: 250 }],
  ]);
  surface.dispose();
  mesh.material.dispose();
});

it('only suggests actual nearby stitching on the hit panel and keeps distinct corner choices', () => {
  const point = { x: 0, y: 0 };
  const run = (y: number, x = 0, pieceId = 'sleeve') => ({
    pieceId,
    samples: [
      { x: x - 5, y },
      { x: x + 5, y },
    ],
  });
  const rows = [
    { stitching: [[run(0, -30), run(0, 30)]] },
    { stitching: [[run(0, 0, 'body')]] },
    { stitching: [[run(10.01)]] },
    { stitching: undefined },
    { stitching: [[run(10)]] },
    { stitching: [[run(7)], [run(-2)]] },
  ];
  expect(nearbyStitching(rows, 'sleeve', point)).toEqual([
    { row: rows[5], side: 1, mm: 2 },
    { row: rows[4], side: 0, mm: 10 },
  ]);
  expect(nearbyStitching(rows, 'sleeve', { x: 0, y: 100 })).toEqual([]);
});
