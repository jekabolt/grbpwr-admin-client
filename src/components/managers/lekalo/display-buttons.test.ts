import { expect, it } from 'vitest';
import {
  type InstancedMesh,
  Matrix4,
  type Mesh,
  Raycaster,
  type TubeGeometry,
  Vector3,
} from 'three';
import {
  buttonHoleRadius,
  buttonHoles,
} from 'components/managers/lekalo/vendor/lib/cloth/material/button-look-v1';
import {
  createSurfaceButton,
  positionSurfaceButton,
  releaseSurfaceButton,
} from 'components/managers/lekalo/vendor/components/shared/measurement-surface-cloth-button-v1';
import {
  fashionCraftButtonMarkers,
  prepareFashionCraftButtons,
  visibleButton,
} from './fashioncraft-buttons';

it('follows the project button row, including when a cut is left out of the fitting', () => {
  const buttonRow = { button: 'upper', hole: 'lower' };
  const ids = Object.values(buttonRow);
  const cameraMm = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
  const project = {
    panelLayout: { buttonRow },
    pieces: ids.map((pieceId) => ({ pieceId, cameraMm })),
    sourcePlacketDrills: new Map(
      ids.map((id, side) => [
        id,
        [12, 9].map((sizeMm, i) => ({ sizeMm, at: { x: 15, y: 55 - 30 * i + 5 * side } })),
      ]),
    ),
  } as unknown as Parameters<typeof prepareFashionCraftButtons>[0];
  const mesh = {
    panels: ids.map((id, side) => ({ id, vertexStart: 3 * side, vertexCount: 3 })),
    vertices: ids.flatMap(() =>
      [
        [0, 0],
        [0.1, 0],
        [0, 0.1],
      ].map((flat) => ({ flat })),
    ),
    triangles: [
      [0, 1, 2],
      [3, 4, 5],
    ],
  } as unknown as Parameters<typeof prepareFashionCraftButtons>[1];
  const row = prepareFashionCraftButtons(project, mesh);
  expect(row.map((b) => b.radiusM)).toEqual([12 * 0.0005, 9 * 0.0005]);
  expect(row[0]!.a.vertices).toEqual([0, 1, 2]);
  expect(row[0]!.b.vertices).toEqual([3, 4, 5]);
  expect(row[0]!.a.weights[2]).toBeCloseTo(0.55);
  expect(row[0]!.b.weights[2]).toBeCloseTo(0.6);
  expect(prepareFashionCraftButtons({ ...project, panelLayout: undefined }, mesh)).toEqual([]);
  for (const piece of project.pieces)
    expect(prepareFashionCraftButtons({ ...project, pieces: [piece] }, mesh)).toEqual([]);
});

const pin = {
  id: 'pin',
  pieceId: 'sewn',
  eyePieceId: 'eye',
  radiusM: 0.006,
  a: { vertices: [0, 1, 2], weights: [0.25, 0.25, 0.5] },
  b: { vertices: [3, 4, 5], weights: [0.25, 0.25, 0.5] },
} as const;

function draw(height: number, x: number, closed = true) {
  function face(z: number) {
    return [x - 0.02, -0.02, z, x + 0.02, -0.02, z, x, 0.02, z];
  }
  const positionsM = Float32Array.from([...face(0), ...face(height), ...face(0.005)]);
  const ranges = ['sewn', 'eye', 'unrelated'].map((patternPieceId, triangleOffset) => ({
    patternPieceId,
    triangleOffset,
    triangleCount: 1,
  }));
  return fashionCraftButtonMarkers(
    [pin],
    positionsM,
    new Set(closed ? ['pin'] : []),
    (_, axis) => (axis === 2 ? -1 : 0),
    { positionsM, ranges, nearestBody: () => undefined },
  )[0]!;
}

it('keeps an open or still approaching button on the sewn side', () => {
  expect(draw(0.04, 0).positionM[2]).toBe(0);
  expect(draw(0.001, 0, false).positionM[2]).toBe(0);
  expect(draw(0.001, 0, false).standOffM).toBeCloseTo(0, 7);
});

it('waits for the other cut to reach the cap before threading a nearby hole', () => {
  const ranges = ['sewn', 'eye'].map((patternPieceId, triangleOffset) => ({
    patternPieceId,
    triangleOffset,
    triangleCount: 1,
  }));
  const at = (x: number, z: number) => {
    const positionsM = Float32Array.of(
      -0.02,
      -0.02,
      0,
      0.02,
      -0.02,
      0,
      0,
      0.02,
      0,
      x - 0.001,
      -0.01,
      z,
      x + 0.001,
      -0.01,
      z,
      x,
      0.01,
      z,
    );
    return fashionCraftButtonMarkers([pin], positionsM, new Set(['pin']), undefined, {
      positionsM,
      ranges,
      nearestBody: () => [0, 0, -0.05],
    })[0]!;
  };
  const approaching = at(0.009, 0);
  expect(approaching.positionM).toEqual([0, 0, 0]);
  expect(approaching.through).toBeUndefined();
  expect(approaching.standOffM).toBeCloseTo(0, 7);
  const crossing = at(0.0062, 0);
  expect(crossing.positionM[0]).toBeCloseTo(0.0062, 7);
  expect(crossing.through?.sewnPositionM).toEqual([0, 0, 0]);
  expect(at(0, 0.008).positionM[2]).toBeCloseTo(0.008, 7);
  expect(at(0, -0.008).through).toBeUndefined();
});

it('tracks the hole as the fabric moves without hopping onto unrelated cloth', () => {
  const button = draw(0.001, 0.1);
  expect(button.positionM[0]).toBeCloseTo(0.1, 7);
  expect(button.positionM[2]).toBeCloseTo(0.001, 7);
  expect(button.normal[2]).toBeCloseTo(1, 7);
  expect(button.standOffM).toBeCloseTo(0, 7);
  expect(draw(-0.002, 0).standOffM).toBeCloseTo(0.002, 7);
});

it('keeps the head flat over the two faces of a folded strip in either winding', () => {
  const size = 0.02;
  const flat = [-size, -size, size, -size, 0, size];
  for (const sign of [-1, 1])
    for (const flip of [false, true])
      for (const closed of [false, true]) {
        const xyz: number[] = [],
          uv: number[] = [];
        const panel = (height: number) => {
          for (const turn of [false, true]) {
            for (const j of flip ? [1, 0, 2] : [0, 1, 2]) {
              const u = flat[2 * j]!,
                v = flat[2 * j + 1]!,
                x = turn ? -u : u;
              xyz.push(x, v, sign * (height + (turn ? 0.003 + x * 0.12 : 0)));
              uv.push(1000 * u, 1000 * v);
            }
          }
        };
        panel(0);
        panel(0.004);
        const positionsM = Float32Array.from(xyz);
        const ranges = ['sewn', 'eye'].map((patternPieceId, i) => ({
          patternPieceId,
          triangleOffset: i * 2,
          triangleCount: 2,
        }));
        const pair = { ...pin, b: { ...pin.b, vertices: [6, 7, 8] as const } };
        const [cap] = fashionCraftButtonMarkers(
          [pair],
          positionsM,
          new Set(closed ? ['pin'] : []),
          undefined,
          {
            positionsM,
            ranges,
            patternPositionsMm: Float32Array.from(uv),
            nearestBody: () => [0, 0, -0.05 * sign],
          },
        );
        expect(cap!.through !== undefined).toBe(closed);
        expect(sign * cap!.normal[2]).toBeGreaterThan(0.98);
        expect(cap!.standOffM!).toBeGreaterThanOrEqual(0.0029);
        expect(cap!.standOffM!).toBeLessThan(0.004);
      }
});

it('keeps mirrored panels facing away from the body, even if a layer is hidden', () => {
  const ranges = ['sewn', 'eye'].map((patternPieceId, triangleOffset) => ({
    patternPieceId,
    triangleOffset,
    triangleCount: 1,
  }));
  const face = (z: number, sign: number) => [
    -0.02 * sign,
    -0.02,
    z,
    0.02 * sign,
    -0.02,
    z,
    0,
    0.02,
    z,
  ];
  for (const outside of [-1, 1])
    for (const a of [-1, 1])
      for (const b of [-1, 1]) {
        const positionsM = Float32Array.of(...face(0, a), ...face(0.001 * outside, b));
        const surface = { positionsM, ranges, nearestBody: () => [0, 0, -0.02 * outside] };
        const [closed] = fashionCraftButtonMarkers(
          [pin],
          positionsM,
          new Set(['pin']),
          undefined,
          surface,
        );
        const [open] = fashionCraftButtonMarkers([pin], positionsM, new Set(), undefined, surface);
        const hidden = visibleButton(closed!, { positionsM, ranges }, new Set(['eye']));
        for (const button of [open, closed, hidden]) {
          expect(button!.normal[2]).toBeCloseTo(outside, 7);
          expect(button!.standOffM).toBeCloseTo(0, 7);
        }
        expect(closed!.positionM[2]).toBeCloseTo(0.001 * outside, 7);
        expect(hidden!.positionM[2]).toBeCloseTo(0, 7);
      }
});

it('shows only hardware sewn to a visible cut and seats it on the remaining layer', () => {
  const ranges = ['sewn', 'eye'].map((patternPieceId, triangleOffset) => ({
    patternPieceId,
    triangleOffset,
    triangleCount: 1,
  }));
  const finish = {
    button: 'four-hole',
    hole: 'straight',
    color: '#222211',
    material: 'horn',
    underbutton: { button: 'two-hole', diameterMm: 7, color: '#232323' },
  } as const;
  for (const x of [0, 0.02]) {
    const positionsM = Float32Array.of(
      x - 0.02,
      -0.02,
      0,
      x + 0.02,
      -0.02,
      0,
      x,
      0.02,
      0,
      x - 0.018,
      -0.02,
      0.004,
      x + 0.022,
      -0.02,
      0.004,
      x + 0.002,
      0.02,
      0.004,
    );
    const surface = { positionsM, ranges, nearestBody: () => undefined };
    const [cap, backing] = fashionCraftButtonMarkers(
      [{ ...pin, finish }],
      positionsM,
      new Set(['pin']),
      undefined,
      surface,
    );
    expect(visibleButton(cap!, surface, new Set(['sewn']))).toBeUndefined();
    expect(visibleButton(backing!, surface, new Set(['sewn']))).toBeUndefined();
    const open = visibleButton(structuredClone(cap!), surface, new Set(['eye']))!;
    expect(open.positionM[0]).toBeCloseTo(x, 7);
    expect(open.positionM[2]).toBe(0);
    expect(open.standOffM).toBeCloseTo(0, 7);
    expect(open.color).toBe(cap!.color);
    expect(visibleButton(cap!, surface, new Set())).toBe(cap);
    expect(cap!.positionM[2]).toBeCloseTo(0.004, 7);
  }
});

it('seats the underbutton on the reverse of both fastened layers until the outer one is hidden', () => {
  const ranges = ['sewn', 'eye'].map((patternPieceId, triangleOffset) => ({
    patternPieceId,
    triangleOffset,
    triangleCount: 1,
  }));
  const finish = {
    button: 'four-hole',
    hole: 'straight',
    color: '#222211',
    underbutton: { button: 'two-hole', diameterMm: 8, color: '#232323' },
  } as const;
  const patternPositionsMm = Float32Array.of(-20, -20, 20, -20, 0, 20, -20, -20, 20, -20, 0, 20);
  for (const sign of [-1, 1]) {
    const face = (z: number) => [-0.02, -0.02, z, 0.02, -0.02, z, 0, 0.02, z];
    const positionsM = Float32Array.of(...face(0), ...face(-0.002 * sign));
    const surface = {
      positionsM,
      patternPositionsMm,
      ranges,
      nearestBody: () => [0, 0, -0.02 * sign],
    };
    const pair = { ...pin, finish };
    const [head, back] = fashionCraftButtonMarkers(
      [pair],
      positionsM,
      new Set(['pin']),
      undefined,
      surface,
    );
    expect(back!.radiusM).toBe(0.004);
    expect(back!.normal[2]).toBeCloseTo(-sign);
    expect(head!.normal[2]).toBeCloseTo(sign);
    for (const k of [0, 1, 2]) expect(back!.tangent![k]).toBeCloseTo(head!.tangent![k]!, 10);
    expect(back!.standOffM).toBeCloseTo(0.002, 8);
    expect(back!.positionM).toEqual(head!.through!.sewnPositionM);
    const hidden = visibleButton(back!, surface, new Set(['eye']))!;
    const [, open] = fashionCraftButtonMarkers([pair], positionsM, new Set(), undefined, surface);
    for (const single of [hidden, open!]) {
      expect(single.standOffM).toBeCloseTo(0, 8);
      expect(single.normal[2]).toBeCloseTo(-sign);
      expect(single.through).toBeUndefined();
    }
  }
});

it('turns the cross stitches and keeps the dye with the sewn panel, even through a stationary eye', () => {
  const patternPositionsMm = Float32Array.of(-20, -20, 20, -20, 0, 20, -20, -20, 20, -20, 0, 20);
  const ranges = ['sewn', 'eye'].map((patternPieceId, triangleOffset) => ({
    patternPieceId,
    triangleOffset,
    triangleCount: 1,
  }));
  for (const turn of [0, Math.PI / 3, Math.PI / 2]) {
    const positionsM = new Float32Array(18);
    for (let i = 0; i < 6; i++) {
      const t = i < 3 ? turn : 0;
      const x = patternPositionsMm[2 * i]! / 1000,
        y = patternPositionsMm[2 * i + 1]! / 1000;
      positionsM.set(
        [x * Math.cos(t) - y * Math.sin(t), x * Math.sin(t) + y * Math.cos(t), i < 3 ? 0 : 0.001],
        3 * i,
      );
    }
    const [cap] = fashionCraftButtonMarkers([pin], positionsM, new Set(['pin']), undefined, {
      positionsM,
      patternPositionsMm,
      ranges,
      nearestBody: () => undefined,
    });
    expect(cap!.shadePieceId).toBe('sewn');
    expect(cap!.positionM[2]).toBeCloseTo(0.001, 7);
    expect(cap!.tangent![0]).toBeCloseTo(Math.cos(turn), 6);
    expect(cap!.tangent![1]).toBeCloseTo(Math.sin(turn), 6);
  }
});

it('supports an oval over a fold beyond the circular rim only along its long axis', () => {
  const positionsM = Float32Array.of(
    -0.02,
    -0.02,
    0,
    0.02,
    -0.02,
    0,
    0,
    0.02,
    0,
    0.007,
    -0.001,
    0.0015,
    0.0075,
    -0.001,
    0.0015,
    0.007,
    0.001,
    0.0015,
  );
  const surface = {
    positionsM,
    nearestBody: () => undefined,
    ranges: [{ patternPieceId: 'sewn', triangleOffset: 0, triangleCount: 2 }],
  };
  for (const button of ['toggle', 'frog'] as const) {
    const finish = { button, hole: 'straight', color: '#222211' } as const;
    const project = (axis: readonly [number, number]) =>
      fashionCraftButtonMarkers(
        [{ ...pin, a: { ...pin.a, axis }, finish }],
        positionsM,
        new Set(),
        undefined,
        surface,
      )[0]!;
    const across = project([1, 0]);
    const [x, y, z] = across.normal;
    expect(across.standOffM! + 1e-8).toBeGreaterThanOrEqual(
      0.007 * x + 0.0015 * z + 0.001 * Math.abs(y),
    );
    expect(across.standOffM!).toBeGreaterThan(0);
    expect(project([-0.5, 1]).standOffM).toBeCloseTo(0, 8);
    const hidden = visibleButton(
      {
        ...across,
        through: { pieceId: 'outer', sewnPositionM: across.positionM },
      },
      surface,
      new Set(['outer']),
    );
    expect(hidden!.standOffM).toBeCloseTo(across.standOffM!, 8);
  }
});

it('keeps the bevel of solid and elongated heads inside their support envelope', () => {
  for (const style of ['stud', 'jeans', 'toggle', 'frog', 'covered', 'shank'] as const) {
    const group = createSurfaceButton({
      style,
      look: { material: 'horn' },
      positionM: [0, 0, 0],
      normal: [0, 1, 0],
      radiusM: pin.radiusM,
      standOffM: 0,
    })!;
    try {
      const head = group.getObjectByName('Button head') as Mesh;
      const oval = style === 'toggle' || style === 'frog';
      head.geometry.computeBoundingBox();
      const bounds = head.geometry.boundingBox!;
      expect(bounds.min.y).toBeCloseTo(0, 8);
      expect(bounds.max.x).toBeCloseTo(pin.radiusM * (oval ? 1.45 : 1), 8);
      expect(bounds.max.z).toBeCloseTo(pin.radiusM * (oval ? 0.52 : 1), 8);
    } finally {
      releaseSurfaceButton(group);
    }
  }
});

it('keeps a narrow raised edge between the centre and the rim below the button', () => {
  const positionsM = Float32Array.of(
    -0.02,
    -0.02,
    0,
    0.02,
    -0.02,
    0,
    0,
    0.02,
    0,
    0.002,
    -0.001,
    0.002,
    0.0024,
    -0.001,
    0.002,
    0.002,
    0.001,
    0.002,
  );
  const [cap] = fashionCraftButtonMarkers([pin], positionsM, new Set(), undefined, {
    positionsM,
    nearestBody: () => undefined,
    ranges: [{ patternPieceId: 'sewn', triangleOffset: 0, triangleCount: 2 }],
  });
  const [x, y, z] = cap!.normal;
  expect(cap!.standOffM! + 1e-8).toBeGreaterThanOrEqual(0.002 * (x + z) + Math.abs(y) * 0.001);
});

it('rounds the head within the supported disc and keeps the face flush with the top stitch', () => {
  const r = pin.radiusM;
  for (const style of ['two-hole', 'three-hole', 'four-hole'] as const) {
    const group = createSurfaceButton({
      positionM: [0, 0, 0],
      normal: [0, 1, 0],
      radiusM: r,
      style,
      look: { material: 'matt-resin' },
    })!;
    try {
      const head = group.getObjectByName('Button head') as Mesh;
      const p = head.geometry.getAttribute('position'),
        n = head.geometry.getAttribute('normal');
      let outer = 0,
        low = Infinity,
        high = -Infinity,
        worst = 0,
        alignment = 1;
      for (let i = 0; i < p.count; i++) {
        const length = Math.hypot(p.getX(i), p.getZ(i));
        outer = Math.max(outer, length);
        low = Math.min(low, p.getY(i));
        high = Math.max(high, p.getY(i));
        worst = Math.max(worst, Math.abs(1 - Math.hypot(n.getX(i), n.getY(i), n.getZ(i))));
        if (length > r - 1e-8)
          alignment = Math.min(alignment, (p.getX(i) * n.getX(i) + p.getZ(i) * n.getZ(i)) / length);
      }
      expect(outer).toBeCloseTo(r, 8);
      expect(low).toBeCloseTo(0, 8);
      expect(high).toBeCloseTo(0.29 * r, 8);
      expect(worst).toBeLessThan(1e-6);
      expect(alignment).toBeGreaterThan(0.99999);
      // A ray just outside the bore must hit the recessed lip all the way
      // around. Testing only the centre misses triangles spanning the rim.
      const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
      for (const [x, y] of buttonHoles(style)) {
        const sample = buttonHoleRadius * 1.15;
        for (let i = 0; i < 24; i++) {
          const angle = ((i + 0.5) * Math.PI) / 12;
          ray.ray.origin.set(
            r * (x + sample * Math.cos(angle)),
            r,
            -r * (y + sample * Math.sin(angle)),
          );
          const [hit] = ray.intersectObject(head);
          expect(hit?.point.y).toBeLessThan(high - 1e-8);
        }
      }
    } finally {
      releaseSurfaceButton(group);
    }
  }
});

it('connects the buttonhole to the sewn panel only while both anchors are present', () => {
  for (const style of ['two-hole', 'three-hole', 'four-hole', 'shank', 'covered'] as const) {
    const button = {
      positionM: [0.01, 0.02, 0.03],
      normal: [0, 0, 1],
      standOffM: 0.003,
      radiusM: pin.radiusM,
      style,
      look: { material: 'matt-resin' },
    } as const;
    const group = createSurfaceButton(button)!;
    try {
      const holes = buttonHoles(style).length;
      const threads = group.getObjectByName(
        holes ? 'Button threads' : 'Button attachment',
      ) as InstancedMesh;
      const count = holes ? holes * 2 : 1;
      const matrix = new Matrix4();
      const end = (y: number) =>
        new Vector3(0, y, 0).applyMatrix4(matrix).applyMatrix4(threads.matrixWorld);
      for (const current of [
        { ...button, through: { pieceId: 'eye', sewnPositionM: [0.008, 0.02, 0.027] } },
        {
          ...button,
          positionM: [0.08, 0.07, 0.02],
          normal: [1, 0.5, 1],
          tangent: [0, 1, 0],
          through: { pieceId: 'eye', sewnPositionM: [0.077, 0.068, 0.019] },
        },
      ] as const) {
        positionSurfaceButton(group, current);
        group.updateMatrixWorld(true);
        expect(threads.count).toBe(count + 1);
        threads.getMatrixAt(count, matrix);
        expect(end(-0.5).distanceTo(new Vector3(...current.positionM))).toBeLessThan(1e-8);
        expect(end(0.5).distanceTo(new Vector3(...current.through.sewnPositionM))).toBeLessThan(
          1e-8,
        );
        positionSurfaceButton(group, { ...current, positionM: current.through.sewnPositionM });
        expect(threads.count).toBe(count);
      }
      positionSurfaceButton(group, button);
      expect(threads.count).toBe(count);
      positionSurfaceButton(group, { ...button, standOffM: 0 });
      expect(threads.count).toBe(holes * 2);
    } finally {
      releaseSurfaceButton(group);
    }
  }
});

it('keeps the threads through the holes tied to the fabric as the cap pivots over a fold', () => {
  const button = {
    positionM: [0.01, 0.02, 0.03],
    normal: [0, 0, 1],
    standOffM: 0.007,
    radiusM: pin.radiusM,
    style: 'four-hole',
    look: { material: 'matt-resin' },
  } as const;
  const group = createSurfaceButton(button)!;
  try {
    const thread = group.getObjectByName('Button threads') as InstancedMesh;
    const matrix = new Matrix4();
    const at = (i: number, y: number) => {
      thread.getMatrixAt(i, matrix);
      return new Vector3(0, y, 0).applyMatrix4(matrix).applyMatrix4(thread.matrixWorld);
    };
    for (const standOffM of [button.standOffM, 0, 0.002]) {
      const current = { ...button, standOffM, normal: [1, 0.5, 1] as const };
      positionSurfaceButton(group, current);
      group.updateMatrixWorld(true);
      expect(thread.count).toBe(8);
      const exits = [1, 3, 5, 7].map((i) => at(i, 0.5));
      const [under, over] = [1, 2].map((index) => {
        const stitch = group.getObjectByName('Button stitch ' + index) as Mesh<TubeGeometry>;
        const { path, radius } = stitch.geometry.parameters;
        for (const t of [0, 1]) {
          const end = path.getPointAt(t).applyMatrix4(stitch.matrixWorld);
          expect(exits.some((p) => p.distanceTo(end) < 1e-8)).toBe(true);
          expect(Math.abs(path.getTangentAt(t).y)).toBeGreaterThan(0.99);
        }
        return { center: path.getPointAt(0.5), radius };
      });
      expect(over!.center.y - under!.center.y).toBeCloseTo(under!.radius + over!.radius, 8);
      for (let i = 0; i < 8; i += 2) {
        expect(at(i, -0.5).distanceTo(new Vector3(...button.positionM))).toBeLessThan(1e-8);
        expect(at(i, 0.5).distanceTo(at(i + 1, -0.5))).toBeLessThan(1e-8);
        expect(at(i + 1, 0.5).distanceTo(group.position)).toBeGreaterThan(0);
      }
    }
  } finally {
    releaseSurfaceButton(group);
  }
});
