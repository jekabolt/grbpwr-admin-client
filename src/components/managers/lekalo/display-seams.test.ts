import { expect, it } from 'vitest';
import { prepareSewnDisplay } from './display-seams';

const cut = {
  vertices: (
    [
      [0, 0],
      [1, 0],
      [0, 1],
      [4, 0],
      [4.25, 0],
      [5, 0],
      [4, 1],
    ] as const
  ).map((flat) => ({ flat })),
  panels: [
    { id: 'a', vertexStart: 0, vertexCount: 3 },
    { id: 'b', vertexStart: 3, vertexCount: 4 },
  ],
};
const triangles = Uint32Array.of(0, 1, 2, 3, 4, 6, 4, 5, 6);
const seam = {
  id: 'edge',
  operation: 1,
  pairs: [
    [0, 3],
    [1, 5],
  ],
} as const;
const makeDisplay = () =>
  prepareSewnDisplay(cut, triangles, [seam], [{ from: 3, to: 5, path: [4] }]);
const point = (v: number, k: number) => {
  const [x, y] = cut.vertices[v]!.flat;
  return [v < 3 ? x : x - 4, v < 3 ? y : -y, v < 3 ? 0 : 0.001][k]!;
};
const normal = (v: number, k: number) => (k === 2 ? (v < 3 ? 1 : -1) : 0);
const xyz = (array: Float32Array, v: number) => [...array.slice(3 * v, 3 * v + 3)];

it('closes the entire cut, including extra knots, keeping separate UVs and reversed winding', () => {
  const display = makeDisplay();
  const open = display.draw(point, normal, false);
  const closed = display.draw(point, normal, true);
  expect(open.seamDistancesM).toBeUndefined();
  expect(xyz(open.positions, 0)).not.toEqual(xyz(open.positions, 3));
  expect(display.groups.size).toBe(3);
  for (const [a, b] of display.groups.values()) {
    expect(xyz(closed.positions, a!)).toEqual(xyz(closed.positions, b!));
    expect(display.flat(a!)).not.toEqual(display.flat(b!));
    expect(closed.normals[a! * 3 + 2]).toBe(-closed.normals[b! * 3 + 2]!);
  }
  expect(xyz(closed.positions, 2)).toEqual(xyz(open.positions, 2));
  expect(closed.seamDistancesM!.filter((d) => d === 0)).toHaveLength(8);
});

it('keeps the casing color on its own faces while subdividing and closing the seam', () => {
  const regions = [
    { triangleOffset: 0, waistbandId: 'outer' },
    { triangleOffset: 1 },
    { triangleOffset: 2, waistbandId: 'inner' },
  ];
  const mesh = prepareSewnDisplay(
    cut,
    triangles,
    [seam],
    [{ from: 3, to: 5, path: [4] }],
    new Set(),
    regions,
  );
  expect(
    mesh.ranges.map((r) => [r.pieceId, r.triangleOffset, r.triangleCount, r.waistbandId]),
  ).toEqual([
    ['a', 0, 4, 'outer'],
    ['b', 4, 1, undefined],
    ['b', 5, 1, 'inner'],
  ]);
  const closed = mesh.draw(point, normal, true);
  const plain = makeDisplay().draw(point, normal, true);
  expect(closed.positions).toEqual(plain.positions);
  expect(closed.normals).toEqual(plain.normals);
  expect(closed.seamDistancesM).toEqual(plain.seamDistancesM);
});

it('keeps the light continuous across a seam as a panel turns past a right angle', () => {
  const mesh = makeDisplay();
  const turn = (z: number) =>
    mesh.draw(point, (v, k) => (v < 3 ? normal(v, k) : [0, 1, z][k]!), true);
  const before = turn(-0.02);
  const after = turn(0.02);
  for (const [a, b] of mesh.groups.values()) {
    const left = xyz(after.normals, a!);
    const right = xyz(after.normals, b!);
    for (const k of [0, 1, 2]) {
      expect(left[k]).toBeCloseTo(-right[k]!);
      expect(Math.abs(left[k]! - before.normals[3 * a! + k]!)).toBeLessThan(0.03);
    }
  }
  expect(before.positions).toEqual(after.positions);
});

it('follows consecutive joins across four corners even when opposite panels turn past 90 degrees', () => {
  const ring = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ] as const;
  const vertices = ring.flatMap((p, i) =>
    [[0, 0] as const, p, ring[(i + 1) % 4]!].map((flat) => ({ flat })),
  );
  const panels = ring.map((_, i) => ({ id: String(i), vertexStart: 3 * i, vertexCount: 3 }));
  const edges = panels.map(({ id, vertexStart: a }, i) => {
    const b = panels[(i + 1) % 4]!.vertexStart;
    return {
      id,
      operation: i + 1,
      pairs: [
        [a, b],
        [a + 2, b + 1],
      ] as const,
    };
  });
  const order = Uint32Array.from(vertices.keys());
  for (const joins of [edges, edges.slice().reverse()]) {
    const display = prepareSewnDisplay({ vertices, panels }, order, joins, []);
    const draw = (z: number) =>
      display.draw(
        (v, k) => vertices[v]!.flat[k] ?? 0,
        (v, k) => (v >= 6 && v < 9 ? [0, 1, z] : [0, 0, 1])[k]!,
        true,
      );
    const before = draw(0.01),
      after = draw(-0.01);
    for (const v of [0, 3, 6, 9]) {
      expect(xyz(after.positions, v)).toEqual([0, 0, 0]);
      const shared = xyz(after.normals, v);
      expect(shared).toEqual(xyz(after.normals, 0));
      expect(shared[1]).toBeGreaterThan(0);
      expect(shared[1]).toBeCloseTo(before.normals[v * 3 + 1]!, 2);
    }
  }
});

it('keeps the facing and shell lit alike where both plies turn back from a shared edge', () => {
  const square = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ] as const;
  const vertices = [0, 3].flatMap((offset) =>
    square.map(([x, y]) => ({ flat: [x + offset, y] as const })),
  );
  const panels = ['shell', 'lining'].map((id, i) => ({ id, vertexStart: 4 * i, vertexCount: 4 }));
  const triangles = [
    [0, 1, 2],
    [0, 2, 3],
    [4, 5, 6],
    [4, 6, 7],
  ];
  const mesh = prepareSewnDisplay(
    { vertices, panels, triangles },
    Uint32Array.from(triangles.flat()),
    [
      {
        ...seam,
        pairs: [
          [0, 4],
          [1, 5],
          [2, 6],
          [3, 7],
        ],
      },
    ],
    [],
  );
  const { normals } = mesh.draw(
    (v, k) => (k === 2 ? 0 : square[v % 4]![k]!),
    (v, k) => [0, v < 4 ? 0.1 : -0.1, 1][k]!,
    true,
  );
  expect(mesh.groups.size).toBe(4);
  for (const [a, b] of mesh.groups.values()) {
    expect(xyz(normals, a!)).toEqual(xyz(normals, b!));
    expect(normals[3 * a! + 2]).toBeCloseTo(1);
  }
});

it('keeps joined seams during a transient gap and resets on the next layout', () => {
  const display = makeDisplay();
  const joined = display.draw(point, normal, true);
  const moving = display.draw((v, k) => point(v, k) + (k === 2 ? 0.02 : 0), normal, false);
  expect(moving.seamDistancesM).toBe(joined.seamDistancesM);
  expect(moving.positions[2]).toBeCloseTo(joined.positions[2]! + 0.02);
  expect(xyz(moving.positions, 0)).toEqual(xyz(moving.positions, 3));
  expect(makeDisplay().draw(point, normal, false).seamDistancesM).toBeUndefined();
});

it('keeps the stitch continuous through a fan without marking a free edge', () => {
  const panel = [
    [0, 0],
    [1, 0],
    [2, 0],
    [0, 1],
    [2, 1],
  ] as const;
  const vertices = [0, 4].flatMap((offset) =>
    panel.map(([x, y]) => ({ flat: [x + offset, y] as const })),
  );
  const faces = [0, 1, 3, 1, 4, 3, 1, 2, 4];
  const fan = prepareSewnDisplay(
    { vertices, panels: ['a', 'b'].map((id, i) => ({ id, vertexStart: 5 * i, vertexCount: 5 })) },
    Uint32Array.from([...faces, ...faces.map((v) => v + 5)]),
    [
      {
        ...seam,
        pairs: [
          [0, 5],
          [1, 6],
          [2, 7],
        ],
      },
    ],
    [],
  );
  const distances = fan.draw(
    (v, k) => (k === 0 || k === 1 ? vertices[v]!.flat[k] : 0),
    normal,
    true,
  ).seamDistancesM!;
  for (const i of [3, 12]) {
    const start = 3 * i;
    const axis = distances.slice(start, start + 3).indexOf(0);
    expect(axis).toBeGreaterThanOrEqual(0);
    expect(distances[start + 3 + axis]).toBe(1);
    expect(distances[start + 6 + axis]).toBe(1);
  }
  for (const [i, v] of fan.corners.entries()) {
    const ink = distances.slice(i * 3, i * 3 + 3).includes(0);
    expect(ink).toBe(v % 5 < 3);
  }
});

it('maps every displayed corner back to its own pattern triangle', () => {
  const display = makeDisplay();
  for (const [corner, id] of display.corners.entries()) {
    const j = corner % 3;
    const { vertices, weights } = display.sourceHit(corner - j, [
      Number(!j),
      Number(j === 1),
      Number(j === 2),
    ]);
    expect(weights.reduce((a, b) => a + b)).toBeCloseTo(1);
    for (const k of [0, 1] as const) {
      const lifted = vertices.reduce((s, v, i) => s + weights[i]! * cut.vertices[v]!.flat[k], 0);
      expect(lifted).toBeCloseTo(display.flat(id)[k]);
    }
  }
});

it('does not close unsewn or interior edges', () => {
  const unsupported = {
    ...seam,
    pairs: [
      [0, 4],
      [1, 6],
    ],
  } as const;
  const mesh = prepareSewnDisplay(cut, triangles, [unsupported], []);
  expect(mesh.groups.size).toBe(0);
  expect(mesh.draw(point, normal, true).positions).toEqual(
    makeDisplay().draw(point, normal, false).positions.slice(0, 21),
  );
});

it('limits lift at a sharply folded closure edge, preserving flat fabric and separate cuts', () => {
  const mesh = prepareSewnDisplay(cut, triangles, [], [], new Set([2]));
  const normals = Float32Array.from({ length: 21 }, (_, k) => Number(k % 3 === 2));
  const side = Float32Array.of(1, -1, 1, 1, 1, 1, 1);
  normals[5] = -1;
  const original = side.slice();
  mesh.limitEdgeLift(normals, side, 0.002, 0.0005);
  expect(side).toEqual(original);
  side[2] = 0;
  original[2] = 0;
  side[6] = 0;
  original[6] = 0;
  makeDisplay().limitEdgeLift(normals, side, 0.002, 0.0005);
  expect(side).toEqual(original);
  mesh.limitEdgeLift(normals, side, 0.002, 0.0005);
  expect([...side]).toEqual([0.25, -0.25, 0, 1, 1, 1, 0]);
});

it('eases only the inner offset at a folded return between a free edge and a seam', () => {
  const vertices = (
    [
      [0, 0],
      [1, 0],
      [0, 1],
      [0, -1],
      [-1, 0],
      [0, 1],
      [-1, 0],
      [-1, 1],
    ] as const
  ).map((flat) => ({ flat }));
  const panels = [
    { id: 'a', vertexStart: 0, vertexCount: 5 },
    { id: 'b', vertexStart: 5, vertexCount: 3 },
  ];
  const seam = {
    id: 'outer',
    operation: 1,
    pairs: [
      [2, 5],
      [4, 6],
    ],
  } as const;
  const faces = Uint32Array.of(0, 1, 2, 0, 2, 4, 0, 4, 3, 0, 3, 1, 5, 6, 7);
  const measure = (cosine: number, anchor = 3, distance = 0.02, corrected = false) => {
    const mesh = prepareSewnDisplay(
      { vertices, panels },
      faces,
      [seam],
      [],
      new Set(anchor < 0 ? [] : [anchor]),
    );
    const original = Float32Array.from(
      vertices.flatMap(({ flat: [x, y] }) =>
        y < 0 ? [x, -cosine, Math.sqrt(1 - cosine * cosine)] : [x, y, 0],
      ),
    );
    const { positions } = mesh.draw(
      (v, k) => original[3 * v + k]! + Number(k === 2) * 0.003,
      normal,
      true,
    );
    const copy = positions.slice();
    const raised = corrected ? Float32Array.of(0.001) : undefined;
    mesh.limitSeamStretch(positions, original, 0.003, () => [0, 0, -distance], raised);
    expect(positions.slice(3)).toEqual(copy.slice(3));
    return positions[2]!;
  };
  expect(measure(1)).toBeCloseTo(0.003, 7);
  expect(measure(-0.94)).toBeCloseTo(0.0015, 7);
  expect(measure(-0.99)).toBeCloseTo(0, 7);
  expect(measure(-0.99, -1)).toBeCloseTo(0.003, 7);
  expect(measure(-0.99, 3, -0.02)).toBeCloseTo(0.003, 7);
  expect(measure(-0.99, 0)).toBeCloseTo(0.003, 7);
  expect(measure(-0.99, 3, 0.002)).toBeCloseTo(0.003, 7);
  expect(measure(-0.99, 3, 0.02, true)).toBeCloseTo(0.003, 7);
});

it('keeps a short seam between three plies from stretching the weave with the display offset', () => {
  const panels = ['outer', 'insert', 'inner'].map((id, i) => ({
    id,
    vertexStart: 3 * i,
    vertexCount: 3,
  }));
  const chart = panels.flatMap(() =>
    (
      [
        [0, 0],
        [0.0007, 0],
        [0, 0.02],
      ] as const
    ).map((flat) => ({ flat })),
  );
  const seams = [
    {
      id: 'first',
      operation: 1,
      pairs: [
        [0, 3],
        [1, 4],
      ],
    },
    {
      id: 'second',
      operation: 2,
      pairs: [
        [0, 6],
        [1, 7],
      ],
    },
  ] as const;
  const mesh = prepareSewnDisplay(
    { vertices: chart, panels },
    Uint32Array.of(0, 1, 2, 3, 4, 5, 6, 7, 8),
    seams,
    [],
  );
  const base = Float32Array.from(chart.flatMap(({ flat }) => [...flat, 0]));
  const display = mesh.draw(
    (v, k) => {
      const shift = v % 3 === 0 ? -0.001 : 0.001;
      return base[3 * v + k]! + (k === 0 ? shift : k === 2 ? 0.002 : 0);
    },
    normal,
    true,
  ).positions;
  const before = display.slice();
  const body = [0.004, 0, -0.007] as const;
  const distance = (p: number[], q: readonly number[]) => Math.hypot(...p.map((x, i) => x - q[i]!));
  const raise = new Float32Array(9);
  raise[4] = 0.0001;
  mesh.limitSeamStretch(display, base, 0.003, () => body, raise);
  expect(display).toEqual(before);
  const apart = base.slice();
  apart[2] = 0.006;
  mesh.limitSeamStretch(display, apart, 0.003, () => body);
  expect(display).toEqual(before);
  mesh.limitSeamStretch(display, base, 0.003, () => body);
  expect(display[3]! - display[0]!).toBeCloseTo(0.0007, 7);
  for (let i = 0; i < 9; i++) {
    expect(xyz(display, i)).toEqual(xyz(display, i % 3));
    for (const ref of [body, xyz(base, i)])
      expect(distance(xyz(display, i), ref)).toBeLessThanOrEqual(
        distance(xyz(before, i), ref) + 1e-9,
      );
  }
  expect(xyz(display, 2)).toEqual(xyz(before, 2));
});

it('preserves the order of a loose edge beside the continuing seam at a junction', () => {
  const vertices = Array.from({ length: 3 }, () =>
    (
      [
        [0, 0],
        [0.01, 0],
        [0, 0.01],
      ] as const
    ).map((flat) => ({ flat })),
  ).flat();
  const panels = ['left', 'right', 'lining'].map((id, i) => ({
    id,
    vertexStart: 3 * i,
    vertexCount: 3,
  }));
  const seams = [
    {
      id: 'horizontal',
      operation: 1,
      pairs: [
        [0, 3],
        [1, 4],
      ],
    },
    {
      id: 'vertical',
      operation: 2,
      pairs: [
        [0, 6],
        [2, 8],
      ],
    },
  ] as const;
  const mesh = prepareSewnDisplay(
    { vertices, panels },
    Uint32Array.of(0, 1, 2, 3, 4, 5, 6, 7, 8),
    seams,
    [],
  );
  const base = Float32Array.from(vertices.flatMap(({ flat }, i) => [...flat, i === 7 ? 0.001 : 0]));
  const display = mesh.draw(
    (v, k) => base[3 * v + k]! + (k === 2 ? (v === 1 || v === 4 ? 0.002 : 0.0002) : 0),
    normal,
    true,
  ).positions;
  const before = display.slice();
  const raise = new Float32Array(9);
  raise[7] = 0.0001;
  mesh.limitSeamStretch(display, base, 0.003, () => [0, 0, -0.02], raise);
  expect(display).toEqual(before);
  mesh.limitSeamStretch(display, base, 0.003, () => [0, 0, -0.02]);
  for (let i = 0; i < 9; i++)
    expect(xyz(display, i)).toEqual(xyz([1, 4, 7].includes(i) ? base : before, i));
});
