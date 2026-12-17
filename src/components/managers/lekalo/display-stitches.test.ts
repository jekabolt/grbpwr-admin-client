import { expect, it } from 'vitest';
import { Color, UniformsLib } from 'three';
import {
  createClothStitchLinesV1,
  DEFAULT_GARMENT_THREAD_DIAMETER_M,
  updateClothStitchLinesV1,
} from 'components/managers/lekalo/vendor/components/shared/measurement-surface-cloth-stitch-v1';
import {
  displayStitchRanges,
  edgeThreadColors,
  prepareStitchFaces,
  visibleStitches,
} from './display-stitches';
import { projectTopstitches } from './topstitch';

const ranges = [0, 1, 3].map((segmentOffset, i) => ({
  segmentOffset,
  segmentCount: i === 1 ? 2 : 1,
  stitch: { kind: 'topstitch' as const, label: 'Topstitch' },
}));
const anchors = [3, 3, 0, 0, 0, 0, 3, 3].map((v) => ({
  vertices: [v, v + 1, v + 2] as const,
  weights: [1, 0, 0] as const,
}));
const frame = {
  threadStitches: displayStitchRanges({ ranges, anchors }, [
    { id: 'a', vertexStart: 0, vertexCount: 3 },
    { id: 'copy', sourcePieceId: 'b', vertexStart: 3, vertexCount: 3 },
  ]),
  stitchVertexCount: 8,
  // The final pair belongs to separate threadwork.
  threadSegmentsM: Float32Array.from({ length: 30 }, (_, i) => i),
  threadColors: Uint32Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9, 10),
};

it('hides only stitches on the selected source cut and keeps both endpoint colours', () => {
  const view = visibleStitches(frame, new Set(['a']))!;
  expect(view.colors).toEqual(Uint32Array.of(1, 2, 7, 8));
  expect(view.segmentsM).toEqual(Float32Array.of(0, 1, 2, 3, 4, 5, 18, 19, 20, 21, 22, 23));
  expect(visibleStitches(frame, new Set(['b']))?.colors).toEqual(Uint32Array.of(3, 4, 5, 6));
  expect(visibleStitches(frame, new Set(['a', 'b']))).toBeUndefined();
});

it('shares the live buffers when visible and accepts older runs without an owner', () => {
  const view = visibleStitches(frame, new Set())!;
  expect(view.segmentsM.buffer).toBe(frame.threadSegmentsM.buffer);
  expect(view.colors?.buffer).toBe(frame.threadColors.buffer);
  expect(view.segmentsM).toHaveLength(24);
  const old = { ...frame, threadStitches: ranges, threadColors: undefined };
  expect(visibleStitches(old, new Set(['a']))?.segmentsM).toEqual(view.segmentsM);
  expect(visibleStitches({}, new Set())).toBeUndefined();
});

it('matches only edging to the fabric and keeps operator colours and lacing when recolouring', () => {
  const stitched = {
    ...frame,
    threadStitches: frame.threadStitches.map((run, i) => ({ ...run, edge: i === 2 })),
  };
  const dye = (id: string) => (id === 'b' ? 0x123456 : 0xffffff);
  const colors = edgeThreadColors(stitched, dye)!;
  expect([...colors]).toEqual([1, 2, 3, 4, 5, 6, 0x123456, 0x123456, 9, 10]);
  expect([...visibleStitches(stitched, new Set(['a']), colors)!.colors!]).toEqual([
    1, 2, 0x123456, 0x123456,
  ]);
  expect(edgeThreadColors(frame, dye)).toBe(frame.threadColors);
  expect(frame.threadColors[6]).toBe(7);
});

it('chooses a single side per cut and the opposite side for understitching, leaving laces alone', () => {
  const panel = { vertexCount: 3, sourcePieceId: 'original' };
  const lookup = prepareStitchFaces(
    [...anchors, ...anchors.slice(0, 2)],
    ranges.map((range, i) => ({ ...range, inside: i === 2 })),
    [
      { ...panel, id: 'one', vertexStart: 0 },
      { ...panel, id: 'two', vertexStart: 3 },
    ],
  )!;
  const side = lookup(Float32Array.of(1, 1, 1, -1, -1, 0.1), false);
  expect([...side]).toEqual([-1, -1, 1, 1, 1, 1, 1, 1, 1, 1]);
  const positions = new Float32Array(18);
  const xyz = projectTopstitches(anchors, positions, (_, axis) => Number(axis === 2), side);
  expect(xyz.filter((_, i) => i % 3 === 2)).toEqual(
    Float32Array.from(side.subarray(0, 8), (sign) => sign * 0.0004),
  );
  expect(positions.every((n) => n === 0)).toBe(true);
  expect([...lookup(Float32Array.of(-1, -1, -1, 1, 1, 1), true)]).toEqual([
    -1, -1, 1, 1, 1, 1, 1, 1, 1, 1,
  ]);
});

it('waits during placement but never flips after settling even on a folded cut', () => {
  const panels = [{ id: 'one', vertexStart: 0, vertexCount: 6 }];
  expect(prepareStitchFaces(anchors, [], panels)).toBeUndefined();
  const lookup = prepareStitchFaces(anchors, ranges, panels)!;
  const split = Float32Array.of(-1, -1, -1, 1, 1, 1);
  expect([...lookup(split, false)]).toEqual(Array(8).fill(1));
  expect([...lookup(new Float32Array(6).fill(-1), true)]).toEqual(Array(8).fill(-1));
  const folded = prepareStitchFaces(anchors, ranges, panels)!;
  folded(split, true);
  expect([...folded(new Float32Array(6).fill(-1), true)]).toEqual(Array(8).fill(1));
});

it('follows the moving cloth under a matching edge, including the reversed side and filtered cuts', () => {
  const edgeThreadNormals = new Float32Array(12);
  const sides = new Int8Array(8).fill(-1);
  const positions = new Float32Array(18);
  const normal = (vertex: number, k: number) => Number(k === (vertex < 3 ? 0 : 1));
  const points = projectTopstitches(anchors, positions, normal, sides, edgeThreadNormals, 1);
  expect(points).toEqual(projectTopstitches(anchors, positions, normal, sides));
  expect([...edgeThreadNormals]).toEqual([0, 0, 0, -1, 0, 0, -1, 0, 0, 0, -1, 0]);
  const shown = visibleStitches({ ...frame, edgeThreadNormals }, new Set(['a']))!;
  expect([...shown.normals!]).toEqual([0, 0, 0, 0, -1, 0]);
  expect(visibleStitches({ ...frame, edgeThreadNormals }, new Set())!.normals).toBe(
    edgeThreadNormals,
  );
  const lines = createClothStitchLinesV1(shown.segmentsM, shown.colors, shown.normals);
  try {
    expect(lines.material.defines.EDGE_LIGHTING).toBe(1);
    const moved = Float32Array.of(0, 0, 0, 0, 0, 1);
    expect(updateClothStitchLinesV1(lines, shown.segmentsM, shown.colors, moved)).toBe(true);
    expect(lines.geometry.getAttribute('clothNormal').array).toEqual(moved);
    expect(shown.normals![4]).toBe(-1);
    expect(updateClothStitchLinesV1(lines, shown.segmentsM, shown.colors)).toBe(false);
  } finally {
    lines.geometry.dispose();
    lines.material.dispose();
  }
});

it('lights the actual thread colour without moving the segment or mutating shared lights', () => {
  const endpoints = Float32Array.of(0, 0, 0, 0.002, 0, 0);
  const thread = createClothStitchLinesV1(endpoints, Uint32Array.of(0x625481, 0x5d5145));
  const { material, geometry } = thread;
  try {
    expect(material.lights).toBe(true);
    expect(material.uniforms.directionalLights).not.toBe(UniformsLib.lights.directionalLights);
    expect(material.uniforms.hemisphereLights).not.toBe(UniformsLib.lights.hemisphereLights);
    expect(material.uniforms.diameterM!.value).toBe(DEFAULT_GARMENT_THREAD_DIAMETER_M);
    expect(material.depthTest).toBe(true);
    expect(material.depthWrite).toBe(false);
    expect(geometry.getAttribute('colorStart').array).toEqual(
      new Float32Array(new Color(0x625481).toArray()),
    );
    const moved = endpoints.map((x) => x + 0.025);
    expect(updateClothStitchLinesV1(thread, moved, Uint32Array.of(0x222222, 0x444444))).toBe(true);
    expect(geometry.getAttribute('segmentStart').array).toEqual(moved);
    expect(endpoints[0]).toBe(0);
    expect(geometry.getAttribute('colorEnd').array).toEqual(
      new Float32Array(new Color(0x444444).toArray()),
    );
  } finally {
    geometry.dispose();
    material.dispose();
  }
});
