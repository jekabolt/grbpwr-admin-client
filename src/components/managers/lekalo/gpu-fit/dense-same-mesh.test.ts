// node --test scripts/cloth/lekalo-shirt/gpu-fit/dense-same-mesh.test.ts
// Two grid panels sewn along a line 10 mm in from their left cut; panel A grows taller.
// With `onCut`, the seam runs on the left cut from that row up, and only the top row moves.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { denseSameMeshEdit, type DenseMeshScene } from './dense-same-mesh.ts';

const COLUMNS = [0, 0.01, 0.06, 0.11, 0.16, 0.2];
const ROWS = 8;

function scene(heightA: number, heightB = 0.3, onCut?: number): DenseMeshScene {
  const vertices: { flat: [number, number]; world: [number, number, number] }[] = [];
  const triangles: [number, number, number][] = [];
  const panels = [];
  const lines: number[][] = [];
  for (const [id, height, shift] of [
    ['A', heightA, 0],
    ['B', heightB, 1],
  ] as const) {
    const start = vertices.length;
    for (let row = 0; row < ROWS; row++)
      for (const x of COLUMNS) {
        const y =
          onCut === undefined || row === ROWS - 1
            ? (height * row) / (ROWS - 1)
            : (0.3 * row) / (ROWS - 1);
        vertices.push({ flat: [x, y], world: [x + shift, y, 0] });
      }
    const at = (row: number, column: number) => start + row * COLUMNS.length + column;
    for (let row = 0; row + 1 < ROWS; row++)
      for (let column = 0; column + 1 < COLUMNS.length; column++) {
        triangles.push([at(row, column), at(row, column + 1), at(row + 1, column + 1)]);
        triangles.push([at(row, column), at(row + 1, column + 1), at(row + 1, column)]);
      }
    panels.push({ id, vertexStart: start, vertexCount: vertices.length - start });
    lines.push(
      onCut === undefined
        ? Array.from({ length: ROWS - 2 }, (_, k) => at(k + 1, 1))
        : Array.from({ length: ROWS - onCut }, (_, k) => at(k + onCut, 0)),
    );
  }
  const length = (line: number[]) =>
    Math.abs(vertices[line.at(-1)!]!.flat[1] - vertices[line[0]!]!.flat[1]);
  const lengthsM: [number, number] = [length(lines[0]!), length(lines[1]!)];
  const mean = 0.5 * (lengthsM[0] + lengthsM[1]);
  const weightsM = lines[0]!.map(
    (_, k, all) => (k === 0 || k === all.length - 1 ? 0.5 : 1) / (all.length - 1),
  );
  return {
    version: 1,
    vertices,
    triangles,
    panels,
    seams: [
      {
        id: 'side',
        operation: 10,
        pairs: lines[0]!.map((a, k) => [a, lines[1]![k]!] as const),
        chainMetrics: { lengthsM, weightsM: weightsM.map((weight) => weight * mean) },
      },
    ],
    options: {},
  };
}

const panelVertices = (s: DenseMeshScene, id: string) => {
  const panel = s.panels.find((p) => p.id === id)!;
  return s.vertices.slice(panel.vertexStart, panel.vertexStart + panel.vertexCount);
};

test('adding or removing a local mesh region needs a fresh build', () => {
  const base = scene(0.3);
  const meshDetail = { edgeScale: 0.5, region: { kind: 'rectangle', from: [0, 0], to: [1, 1] } };
  const withRegion = { ...base, panels: base.panels.map((p) => ({ ...p, meshDetail })) };
  assert.equal(denseSameMeshEdit(base, withRegion, base).ok, false);
  assert.equal(denseSameMeshEdit(withRegion, base, withRegion).ok, false);
  assert.equal(denseSameMeshEdit(withRegion, withRegion, withRegion).ok, true);
});

test('an empty edit gives the same bytes', () => {
  const edit = denseSameMeshEdit(scene(0.3), scene(0.3), scene(0.3));
  assert.ok(edit.ok);
  assert.deepEqual(edit.changed, []);
  assert.equal(JSON.stringify(edit.scene), JSON.stringify(scene(0.3)));
});

test('a taller panel moves onto its new cut, the other keeps its bytes', () => {
  const edit = denseSameMeshEdit(scene(0.3), scene(0.33), scene(0.3));
  assert.ok(edit.ok, edit.ok ? '' : edit.reason);
  assert.deepEqual(edit.changed, ['A']);
  assert.ok(edit.offCutMm <= 0.05);
  assert.equal(edit.refine, undefined);
  assert.equal(
    JSON.stringify(panelVertices(edit.scene, 'B')),
    JSON.stringify(panelVertices(scene(0.3), 'B')),
  );
  const ys = panelVertices(edit.scene, 'A').map(({ flat }) => flat[1]);
  assert.ok(Math.abs(Math.max(...ys) - Math.min(...ys) - 0.33) < 1e-12);
  // the stations stay on their sewing line, and their weights add up to the new length
  const seam = edit.scene.seams[0]!;
  for (const [a] of seam.pairs) assert.ok(Math.abs(edit.scene.vertices[a]!.flat[0] - 0.01) < 1e-12);
  const { lengthsM, weightsM } = seam.chainMetrics as { lengthsM: number[]; weightsM: number[] };
  assert.ok(
    Math.abs(weightsM.reduce((sum, w) => sum + w, 0) - 0.5 * (lengthsM[0]! + lengthsM[1]!)) < 1e-12,
  );
  // the starting layout comes from the new pattern under the new flat point
  for (const { flat, world } of panelVertices(edit.scene, 'A'))
    assert.ok(Math.abs(world[1] - flat[1]) < 1e-12);
});

test('edges grown a third keep the moved shirt and name the panel to refine', () => {
  const edit = denseSameMeshEdit(scene(0.3), scene(0.4), scene(0.3));
  assert.ok(edit.ok, edit.ok ? '' : edit.reason);
  assert.ok(edit.longestStretch > 1.25 && edit.longestStretch <= 1.5);
  assert.ok(edit.refine);
  assert.equal(edit.refine.scene, edit.scene);
  assert.deepEqual(edit.refine.changed, ['A']);
});

test('an edge that grows too long hands the moved shirt over for a local remesh', () => {
  const edit = denseSameMeshEdit(scene(0.3), scene(0.6), scene(0.3));
  assert.equal(edit.ok, false);
  if (edit.ok) return;
  assert.match(edit.reason, /grows/);
  const { candidate } = edit;
  assert.ok(candidate);
  assert.deepEqual(candidate.changed, ['A']);
  // a quarter over the edge 95 of 100 edges of A did not pass before the edit: a 50 x 300/7 mm
  // cell's diagonal
  assert.ok(Math.abs(candidate.edgeMm - 1.25 * Math.hypot(50, 300 / 7)) < 1e-9);
  assert.equal(
    JSON.stringify(panelVertices(candidate.scene, 'B')),
    JSON.stringify(panelVertices(scene(0.3), 'B')),
  );
  assert.equal(JSON.stringify(candidate.scene.triangles), JSON.stringify(scene(0.3).triangles));
  const ys = panelVertices(candidate.scene, 'A').map(({ flat }) => flat[1]);
  assert.ok(Math.abs(Math.max(...ys) - Math.min(...ys) - 0.6) < 1e-12);
});

test('a button on a vertex of its own goes where the new pattern puts it', () => {
  // A's vertex in row 3, column 3; the new pattern puts the button a fifth of a row higher
  const at = (row: number, column: number) => row * COLUMNS.length + column;
  const button = (a: { vertices: number[]; weights: number[] }) => ({
    id: 'button-1',
    a,
    b: { vertices: [ROWS * COLUMNS.length + at(3, 3)], weights: [1] },
  });
  const own = button({ vertices: [at(3, 3)], weights: [1] });
  const before = { ...scene(0.3), closures: [own] };
  const after = {
    ...scene(0.33),
    closures: [button({ vertices: [at(3, 3), at(4, 4), at(4, 3)], weights: [0.8, 0, 0.2] })],
  };
  const edit = denseSameMeshEdit(before, after, before);
  assert.ok(edit.ok, edit.ok ? '' : edit.reason);
  // the dense shirt keeps its own button record, and its vertex is where the pattern's point is
  assert.deepEqual(edit.scene.closures, [own]);
  const [x, y] = edit.scene.vertices[at(3, 3)]!.flat;
  assert.ok(Math.abs(x - 0.11) < 1e-12);
  assert.ok(Math.abs(y - (0.33 * 3.2) / 7) < 1e-12);
});

for (const from of [0, 2])
  test(`a seam on the cut from row ${from} up holds the cut where its stations go`, () => {
    const edit = denseSameMeshEdit(
      scene(0.3, 0.3, from),
      scene(0.33, 0.3, from),
      scene(0.3, 0.3, from),
    );
    assert.ok(edit.ok, edit.ok ? '' : edit.reason);
    const a = panelVertices(edit.scene, 'A');
    const low = (0.3 * from) / (ROWS - 1);
    for (let row = 0; row < ROWS; row++) {
      const [x, y] = a[row * COLUMNS.length]!.flat;
      const want =
        row < from
          ? (0.3 * row) / (ROWS - 1)
          : low + ((0.33 - low) * (row - from)) / (ROWS - 1 - from);
      assert.equal(x, 0);
      assert.ok(Math.abs(y - want) < 1e-12, `row ${row}: ${y} instead of ${want}`);
    }
  });

test('a pattern with other panels has no moved shirt to remesh', () => {
  const other = { ...scene(0.3), panels: scene(0.3).panels.map((p, k) => ({ ...p, id: `P${k}` })) };
  const edit = denseSameMeshEdit(scene(0.3), other, scene(0.3));
  assert.equal(edit.ok, false);
  assert.equal(edit.ok ? undefined : edit.candidate, undefined);
});
