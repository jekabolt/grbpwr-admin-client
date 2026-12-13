import { expect, it } from 'vitest';
import { ShaderLib, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import {
  createMeasurementSurfaceAcceptedClothMeshV1,
  updateMeasurementSurfaceAcceptedClothFrameV1,
} from 'components/managers/lekalo/vendor/components/shared/measurement-watertight-surface-v1-stage';
import type { ShirtFixture } from './fixture';
import type { ShirtEdgeFinish } from './edge-finishing';
import { fittedEdgeThreads, fittedHemChart } from './display-hems';
import assembly from './assembly.json';

const cut = [
  { x: 100, y: 100 },
  { x: 0, y: 100 },
  { x: 0, y: 0 },
  { x: 100, y: 0 },
];
const positions = Float32Array.of(10, 10, 90, 10, 90, 45, 10, 10, 90, 45, 10, 45);
const ranges = [{ triangleOffset: 0, triangleCount: 2, patternPieceId: 'sample', color: 0x704440 }];
const edge: ShirtEdgeFinish = { from: '2', to: '3', widthMm: 12, kind: 'double-hem' };

function garment(finishes: ShirtEdgeFinish[], extra: Partial<ShirtFixture> = {}) {
  const vertices = cut.map((pointMm, i) => ({ pointMm, vertexId: String(i) }));
  const net = cut.map(({ x, y }) => ({ pointMm: { x: x * 0.8 + 10, y: y * 0.8 + 10 } }));
  return {
    pieces: [{ pieceId: 'sample', pieceLineKey: 'line', contours: [{ vertices }] }],
    pieceFeatures: new Map(),
    tableProjection: {
      pieces: [
        { pieceId: 'sample', contours: [{ role: 'sewing-boundary', closed: true, vertices: net }] },
      ],
    },
    authoredFinishes: new Map([['sample', finishes]]),
    ...extra,
  } as unknown as ShirtFixture;
}

const chart = (finish: ShirtEdgeFinish, show = true) =>
  fittedHemChart(garment([finish]), positions, ranges, new Map(), show);

it('follows the sewn edge on both triangles using the finished width only once', () => {
  const before = positions.slice();
  const data = chart({ ...edge, foldIn3d: true })!;
  expect(data).toEqual(chart(edge));
  expect(positions).toEqual(before);
  expect([...data.coordinates]).toEqual([
    0, 0, 80, 0, 80, 80, 35, 80, 80, 0, 0, 80, 35, 80, 80, 35, 0, 80,
  ]);
  expect([...data.finish.slice(0, 3)]).toEqual([12, 1, 3]);
  expect(chart({ ...edge, kind: 'blind-hem' })!.finish[1]).toBe(0);
  expect(chart({ ...edge, kind: 'coverstitched-hem' })!.finish[1]).toBe(2);
  expect(chart({ ...edge, kind: 'wide-coverstitch' }, false)!.finish[1]).toBe(0);
  expect(chart({ ...edge, kind: 'single-hem', widthMm: 17 })!.finish[0]).toBe(17);
});

it('reads the finished binding width once and keeps its grain when thread is hidden', () => {
  for (const [kind, folds] of [
    ['bias-single', 1],
    ['bias-double', 2],
  ] as const) {
    const data = chart({ ...edge, kind })!;
    const hidden = chart({ ...edge, kind }, false)!;
    expect(data.binding).toEqual(new Float32Array(6).fill(folds));
    expect(hidden.binding).toEqual(data.binding);
    expect(hidden.coordinates).toEqual(data.coordinates);
    expect([...data.finish.slice(0, 3)]).toEqual([12, 1, 3]);
    expect([...hidden.finish.slice(0, 3)]).toEqual([12, 0, 3]);
  }
  expect(chart(edge)!.binding).toBeUndefined();
  expect(chart({ ...edge, kind: 'elastic-casing' })).toBeUndefined();
});

it('limits binding to the right cut and leaves other grain charts alone', () => {
  const pattern = garment([{ ...edge, kind: 'bias-double' }]);
  const corners = Float32Array.of(...positions, ...positions);
  const twoCuts = [...ranges, { ...ranges[0]!, triangleOffset: 2, patternPieceId: 'other' }];
  const hemChart = fittedHemChart(pattern, corners, twoCuts, new Map(), true)!;
  expect([...hemChart.binding!]).toEqual([2, 2, 2, 2, 2, 2, 0, 0, 0, 0, 0, 0]);
  const frame = {
    frameNumber: 1,
    isCurrent: () => true,
    ranges: twoCuts,
    hemChart,
    positionsM: new Float32Array(36),
    seamDistancesM: new Float32Array(36).fill(1),
  };
  const mesh = createMeasurementSurfaceAcceptedClothMeshV1(frame)!;
  try {
    expect(mesh.geometry.getAttribute('biasTurns').array).toBe(hemChart.binding);
    const material = mesh.material[0]!;
    expect(material.defines.FABRIC_BINDING).toBe(1);
    expect(mesh.material[1]!.defines.FABRIC_BINDING).toBeUndefined();
    for (const program of [ShaderLib.standard, ShaderLib.physical]) {
      const shader = {
        ...program,
        uniforms: {},
        defines: material.defines,
      } as WebGLProgramParametersWithUniforms;
      material.onBeforeCompile(shader, {} as WebGLRenderer);
      expect(shader.vertexShader).toContain('vBiasTurns = biasTurns;');
      expect(shader.fragmentShader).toContain('vec2 biasUv');
      expect(shader.fragmentShader).not.toContain('#define vMapUv');
    }
    const next = { ...frame, frameNumber: 2, positionsM: frame.positionsM.map((n) => n + 1) };
    expect(updateMeasurementSurfaceAcceptedClothFrameV1(mesh, frame, next)).toBe(true);
    expect(mesh.geometry.getAttribute('biasTurns').array).toBe(hemChart.binding);
  } finally {
    mesh.geometry.dispose();
    mesh.material.forEach((material) => material.dispose());
  }
});

it('leaves unmarked and raw edges alone, and does not double a separate topstitch', () => {
  for (const kind of ['raw', 'allowance', 'zigzag', 'overlock-three'] as const)
    expect(chart({ ...edge, kind })).toBeUndefined();
  expect(fittedHemChart(garment([]), positions, ranges, new Map(), true)).toBeUndefined();
  expect(chart({ ...edge, to: 'missing' })).toBeUndefined();
  const fixture = garment([edge], {
    authoredTopstitches: [
      {
        id: 'outside',
        pieceId: 'sample',
        points: [
          { x: 20, y: 20 },
          { x: 80, y: 20 },
        ],
        stitchMm: 3,
      },
    ],
  });
  const result = fittedHemChart(fixture, positions, ranges, new Map(), true)!;
  expect(result.finish[1]).toBe(0);
  expect(result.finish[0]).toBe(12);
});

it('shows edge work on the fitted contour in either winding and keeps the flat strokes unchanged', () => {
  for (const [kind, count] of [
    ['zigzag', 1],
    ['overlock-two', 2],
    ['overlock-three', 3],
    ['overlock-four', 4],
    ['lettuce-edge', 3],
  ] as const) {
    const original = [
      {
        kind,
        needle: false,
        points: [
          { x: 20, y: 1 },
          { x: 23, y: 3 },
        ],
      },
    ];
    const sample = garment([{ ...edge, kind, widthMm: 0 }], {
      authoredEdgeStitches: new Map([['sample', original]]),
    });
    const contour = sample.tableProjection.pieces[0]!.contours[0]!;
    for (const vertices of [contour.vertices, [...contour.vertices].reverse()]) {
      const fixture = {
        ...sample,
        tableProjection: { pieces: [{ pieceId: 'sample', contours: [{ ...contour, vertices }] }] },
      } as unknown as ShirtFixture;
      const view = fittedEdgeThreads(fixture)!;
      const threads = view.authoredEdgeStitches!.get('sample')!;
      expect(threads).toHaveLength(count);
      for (const { points } of threads) {
        expect(points.every((p) => p.x > 10 && p.x < 90 && p.y > 10 && p.y < 14)).toBe(true);
        expect(points.length).toBeGreaterThan(10);
      }
      expect(fittedEdgeThreads(view)).toBeUndefined();
      expect(fixture.authoredEdgeStitches!.get('sample')).toBe(original);
      expect(original[0]!.points[0]!.y).toBe(1);
    }
  }
  expect(fittedEdgeThreads(garment([]))).toBeUndefined();
});

it('keeps both hem rows under a tack, a short decoration or a crossing', () => {
  const cover: ShirtEdgeFinish = { ...edge, kind: 'coverstitched-hem' };
  const top = { id: 'outside', pieceId: 'sample', stitchMm: 3 };
  const thread = { style: 'Lockstitch', tex: 27, color: '#5d5145' } as const;
  const along = [
    { x: 70, y: 17 },
    { x: 30, y: 17 },
  ];
  const marks: NonNullable<ShirtFixture['authoredTopstitches']> = [
    { ...top, points: along, finish: { ...thread, technique: 'Bartack' } },
    { ...top, points: along, finish: { ...thread, technique: 'Quilting' } },
    { ...top, points: along, finish: { ...thread, technique: 'Understitch' } },
    { ...top, points: along, finish: { ...thread, technique: 'Topstitch', style: 'Understitch' } },
    {
      ...top,
      points: [
        { x: 48, y: 11 },
        { x: 48, y: 21 },
      ],
    },
    {
      ...top,
      points: [
        { x: 20, y: 17 },
        { x: 32, y: 17 },
      ],
    },
  ];
  for (const mark of marks) {
    const sample = garment([cover], { authoredTopstitches: [mark] });
    expect(fittedHemChart(sample, positions, ranges, new Map(), true)).toEqual(chart(cover));
  }
  const sample = garment([cover], { authoredTopstitches: [{ ...top, points: along }] });
  expect(fittedHemChart(sample, positions, ranges, new Map(), true)!.finish[1]).toBe(0);
});

it('keeps hem coordinates when the cloth moves, with either material and with or without sewn joins', () => {
  for (const seamDistancesM of [undefined, new Float32Array(18).fill(1)]) {
    const frame = {
      frameNumber: 1,
      isCurrent: () => true,
      ranges,
      hemChart: chart(edge),
      positionsM: Float32Array.of(0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0),
      seamDistancesM,
    };
    const mesh = createMeasurementSurfaceAcceptedClothMeshV1(frame)!;
    const material = mesh.material[0]!;
    try {
      for (const program of [ShaderLib.standard, ShaderLib.physical]) {
        const shader = {
          ...program,
          uniforms: {},
          defines: material.defines,
        } as WebGLProgramParametersWithUniforms;
        material.onBeforeCompile(shader, {} as WebGLRenderer);
        expect(shader.vertexShader).toContain('vHem = hemPath;');
        expect(shader.fragmentShader).toContain('float depthMm = finishMm.x;');
        expect(shader.fragmentShader).toContain('#ifndef USE_COLOR');
      }
      expect(mesh.geometry.hasAttribute('biasTurns')).toBe(false);
      expect(material.defines.FABRIC_BINDING).toBeUndefined();
      const next = { ...frame, frameNumber: 2, positionsM: frame.positionsM.map((n) => n + 1) };
      expect(updateMeasurementSurfaceAcceptedClothFrameV1(mesh, frame, next)).toBe(true);
      expect(mesh.geometry.getAttribute('hemPath').array).toBe(frame.hemChart!.coordinates);
      expect(
        updateMeasurementSurfaceAcceptedClothFrameV1(mesh, next, { ...next, hemChart: undefined }),
      ).toBe(false);
    } finally {
      mesh.geometry.dispose();
      material.dispose();
    }
  }
});

it('reaches the join along both sloping sides of a flared panel', () => {
  const panel = [
    { x: 0, y: 80 },
    { x: 20, y: 0 },
    { x: 100, y: 0 },
    { x: 120, y: 80 },
  ];
  const vertices = panel.map((pointMm, i) => ({ pointMm, vertexId: String(i) }));
  const fixture = {
    ...garment([{ ...edge, from: '1', to: '2', widthMm: 10 }]),
    pieces: [{ pieceId: 'sample', pieceLineKey: 'line', contours: [{ vertices }] }],
    tableProjection: { pieces: [] },
  } as unknown as ShirtFixture;
  const corners = Float32Array.of(20, 0, 100, 0, 103, 12, 20, 0, 103, 12, 17, 12);
  const data = fittedHemChart(fixture, corners, ranges, new Map(), true)!;
  expect([...data.coordinates.slice(0, 9)]).toEqual([0, 3, 86, 0, 83, 86, 12, 86, 86]);
  expect([...data.coordinates.slice(-3)]).toEqual([12, 0, 86]);
});

it('clips a partial treatment at the marked stations even inside a triangle', () => {
  const panel = [
    { x: 0, y: 80 },
    { x: 0, y: 0 },
    { x: 25, y: 0 },
    { x: 75, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 80 },
  ];
  const vertices = panel.map((pointMm, i) => ({ pointMm, vertexId: String(i) }));
  const fixture = {
    ...garment([edge]),
    pieces: [{ pieceId: 'sample', pieceLineKey: 'line', contours: [{ vertices }] }],
    tableProjection: { pieces: [] },
  } as unknown as ShirtFixture;
  const data = fittedHemChart(fixture, positions, ranges, new Map(), true)!;
  expect([...data.coordinates.slice(0, 6)]).toEqual([10, -15, 50, 10, 65, 50]);
});

it('restores the original hem either side of a partial binding, even within a single triangle', () => {
  const pieceId = Object.keys(assembly.patternViews.hem.riseMm)[0]!;
  const sample = garment([]);
  const vertices = [cut[0]!, cut[1]!, cut[2]!, { x: 25, y: 0 }, { x: 75, y: 0 }, cut[3]!].map(
    (pointMm, i) => ({ pointMm, vertexId: String(i) }),
  );
  const byPiece = [{ ...ranges[0]!, patternPieceId: pieceId }];
  const project = (finish: ShirtEdgeFinish, show = true) =>
    fittedHemChart(
      {
        ...sample,
        exactShirtSource: true,
        pieces: [{ ...sample.pieces[0]!, pieceId, contours: [{ vertices }] }],
        tableProjection: { pieces: [{ ...sample.tableProjection.pieces[0]!, pieceId }] },
        authoredFinishes: new Map([[pieceId, [finish]]]),
      } as unknown as ShirtFixture,
      positions,
      byPiece,
      new Map(),
      show,
    )!;

  const tape: ShirtEdgeFinish = { ...edge, from: '3', to: '4', widthMm: 8, kind: 'bias-single' };
  const full = project(tape);
  expect([...full.coordinates.slice(0, 6)]).toEqual([0, -15, 50, 0, 65, 50]);
  expect([...full.originalHem!.coordinates.slice(0, 6)]).toEqual([0, 0, 80, 0, 80, 80]);
  expect([...full.originalHem!.finish.slice(0, 3)]).toEqual([10, 1, 3]);
  expect(full.finish[0]).toBe(8);
  expect(project(tape, false).originalHem!.finish[1]).toBe(0);
  const raw = project({ ...tape, kind: 'raw', widthMm: 0 });
  expect(raw.finish[0]).toBe(0);
  expect(raw.originalHem).toEqual(full.originalHem);
  expect(chart(edge)!.originalHem).toBeUndefined();

  const mesh = createMeasurementSurfaceAcceptedClothMeshV1({
    frameNumber: 1,
    isCurrent: () => true,
    ranges: byPiece,
    hemChart: full,
    positionsM: new Float32Array(18),
  })!;
  try {
    expect(mesh.geometry.getAttribute('originalHemStyle').array).toBe(full.originalHem!.finish);
    expect(mesh.material[0]!.defines.FABRIC_HEM_JOIN).toBe(1);
    expect(mesh.material[0]!.defines.FABRIC_BINDING).toBe(1);
  } finally {
    mesh.geometry.dispose();
    mesh.material.forEach((material) => material.dispose());
  }
});

it('joins the two mirrored runs across a triangle that straddles a fold', () => {
  const fixture = garment([edge]);
  const axis = {
    distance: ({ x }: { x: number }) => x,
    reflect: ({ x, y }: { x: number; y: number }) => ({ x: -x, y }),
    svgTransform: '',
  };
  const mirrors = new Map([
    ['sample', { axis, piece: fixture.pieces[0]!, reflectedIds: new Map<string, string>() }],
  ]);
  const corners = Float32Array.of(-12, 10, 12, 10, 12, 22, -12, 10, 12, 22, -12, 22);
  const data = fittedHemChart(fixture, corners, ranges, mirrors, true)!;
  expect([...data.coordinates.slice(0, 9)]).toEqual([0, 78, 180, 0, 102, 180, 12, 102, 180]);
});
