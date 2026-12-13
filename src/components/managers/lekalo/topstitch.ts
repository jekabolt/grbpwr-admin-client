import { sampleAlong } from 'lib/pattern-import/semantics/geom';
import {
  fashionCraftAttachment,
  locateFashionCraftAttachment,
  type FashionCraftAttachment,
} from './fashioncraft-attachment';
import { EDGE_FINISH_STITCH_COLOR } from './edge-treatment-geometry';
import type { FashionCraftInput } from './fashioncraft-input';
import type { ShirtFixture } from './fixture';
import { authoredFlatStitch, edgeFlatStitch, type FlatStitch } from './flat-stitch-notation';
import { threadOnInside, type ProjectedStitchRange } from './display-stitches';

export function prepareTopstitches(fixture: ShirtFixture, input: FashionCraftInput) {
  const anchors: FashionCraftAttachment[] = [];
  const colors: number[] = [];
  const ranges: ProjectedStitchRange[] = [];
  function record(
    first: number,
    stitch: FlatStitch,
    face: Pick<ProjectedStitchRange, 'inside' | 'edge'>,
  ) {
    const segmentCount = (anchors.length - first) / 2;
    if (segmentCount) ranges.push({ segmentOffset: first / 2, segmentCount, stitch, ...face });
  }
  for (const { pieceId, points, stitchMm, finish } of fixture.authoredTopstitches ?? []) {
    const first = anchors.length;
    const bartack = finish?.technique === 'Bartack';
    const stations = bartack ? points : sampleAlong(points, false, stitchMm);
    if (anchors.length + stations.length * 2 > 16000)
      throw new Error('Increase the stitch length or shorten the topstitch paths.');
    const color = finish ? Number.parseInt(finish.color.slice(1), 16) : 0x5d5145;
    for (let i = 1; i < stations.length; i++) {
      const a = stations[i - 1]!;
      const b = stations[i]!;
      const fraction = bartack ? 1 : 0.66;
      const dx = (b.x - a.x) * fraction;
      const dy = (b.y - a.y) * fraction;
      if (Math.hypot(dx, dy) < 0.05) continue;
      anchors.push(
        fashionCraftAttachment(input, pieceId, [a.x * 0.001, a.y * 0.001]),
        fashionCraftAttachment(input, pieceId, [(a.x + dx) * 0.001, (a.y + dy) * 0.001]),
      );
      colors.push(color, color);
    }
    record(first, authoredFlatStitch(finish), { inside: threadOnInside(finish) });
  }
  const edgeStitches = [...(fixture.authoredEdgeStitches ?? [])];
  const edgeSegments = edgeStitches.reduce(
    (sum, [, strokes]) => sum + strokes.reduce((count, { points }) => count + points.length - 1, 0),
    0,
  );
  // Very large projects retain full DXF detail while sampling the fitted decoration.
  const stride = Math.max(1, Math.ceil(edgeSegments / 8000));
  const edgeColor = Number.parseInt(EDGE_FINISH_STITCH_COLOR.slice(1), 16);
  for (const [pieceId, strokes] of edgeStitches) {
    for (const { points, needle, kind } of strokes) {
      const first = anchors.length;
      for (let i = 1; i < points.length; i += stride) {
        const a = points[i - 1]!;
        const b = points[i]!;
        const fraction = needle ? 0.66 : 1;
        const start = locateFashionCraftAttachment(input, pieceId, [a.x * 0.001, a.y * 0.001]);
        const end = locateFashionCraftAttachment(input, pieceId, [
          (a.x + (b.x - a.x) * fraction) * 0.001,
          (a.y + (b.y - a.y) * fraction) * 0.001,
        ]);
        if (!start || !end) continue;
        anchors.push(start, end);
        colors.push(edgeColor, edgeColor);
      }
      record(first, edgeFlatStitch(kind), { edge: true });
    }
  }
  return { anchors, colors: Uint32Array.from(colors), ranges };
}

export function projectTopstitches(
  anchors: readonly FashionCraftAttachment[],
  positions: Float32Array,
  normalAt: (vertex: number, axis: number) => number,
  sides?: Int8Array,
  edgeNormals?: Float32Array,
  edgeStart = 0,
) {
  const buffer = new Float32Array(anchors.length * 3);
  anchors.forEach(({ vertices, weights }, index) => {
    const side = sides?.[index] ?? 1;
    const offset = 0.0004 * side;
    const segment = Math.floor(index / 2);
    const matching = segment >= edgeStart && edgeNormals && segment * 3 < edgeNormals.length;
    for (let axis = 0; axis < 3; axis++)
      buffer[index * 3 + axis] = vertices.reduce((sum, vertex, corner) => {
        const normal = normalAt(vertex, axis);
        if (edgeNormals && matching) {
          // Half from each end of the segment, using the same triangle
          // and barycentric weights as the moving stitch.
          const k = segment * 3 + axis;
          edgeNormals[k] = edgeNormals[k]! + 0.5 * side * weights[corner]! * normal;
        }
        return sum + weights[corner]! * (positions[vertex * 3 + axis]! + offset * normal);
      }, 0);
  });
  return buffer;
}
