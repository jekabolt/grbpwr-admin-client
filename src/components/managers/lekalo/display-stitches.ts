import type { FashionCraftAttachment } from './fashioncraft-attachment';
import type { FashionCraftInput } from './fashioncraft-input';
import type { FlatStitchRange } from './flat-stitch-notation';
import type { ShirtClothFrame } from './simulation';
import type { StitchFinish } from './stitch-finish';

export type ProjectedStitchRange = FlatStitchRange & { inside?: boolean; edge?: boolean };

type DisplayStitch = ProjectedStitchRange & { readonly pieceId?: string };

// One cloth normal per matching segment. Explicit coloured stitches
// have zero support here and keep their independent thread material.
export type StitchLighting = { readonly edgeThreadNormals?: Float32Array };

export function threadOnInside(finish?: StitchFinish) {
  return finish?.technique === 'Understitch' || finish?.style === 'Understitch';
}

// Keep one side for the whole cut, including any parts turned under.
// Use the remapped anchor indices, as two cuts can share a source ID.
export function prepareStitchFaces(
  anchors: readonly FashionCraftAttachment[],
  ranges: readonly ProjectedStitchRange[],
  panels: FashionCraftInput['panels'],
) {
  if (!ranges.length) return;
  const sides = new Int8Array(anchors.length).fill(1);
  const pending = new Map<(typeof panels)[number], ProjectedStitchRange[]>();
  for (const range of ranges) {
    const { segmentOffset, segmentCount, inside } = range;
    const start = segmentOffset * 2;
    if (inside) sides.fill(-1, start, start + segmentCount * 2);
    const vertex = anchors[start]!.vertices[0];
    const panel = panels.find(
      (p) => vertex >= p.vertexStart && vertex < p.vertexStart + p.vertexCount,
    );
    if (!panel) continue;
    const runs = pending.get(panel);
    if (runs) runs.push(range);
    else pending.set(panel, [range]);
  }

  return (outward: Float32Array, settled: boolean) => {
    // At placement a cut can be edge-on to the body. Wait for a clear
    // majority, then keep the winding through folds and mouse pulls.
    for (const [panel, runs] of pending) {
      const { vertexStart, vertexCount } = panel;
      const end = vertexStart + vertexCount;
      if (end > outward.length) continue;
      let sum = 0;
      for (let i = vertexStart; i < end; i++) sum += outward[i]!;
      if (Math.abs(sum) < vertexCount / 2) continue;
      if (sum < 0) {
        for (const { segmentOffset, segmentCount, inside } of runs)
          sides.fill(inside ? 1 : -1, segmentOffset * 2, (segmentOffset + segmentCount) * 2);
      }
      pending.delete(panel);
    }
    if (settled) pending.clear();
    return sides;
  };
}

// Each run was sewn on one source piece. Remember it before remeshing
// changes the anchor indices. Older cached runs have no owner.
export function displayStitchRanges(
  {
    anchors,
    ranges,
  }: { anchors: readonly FashionCraftAttachment[]; ranges: readonly FlatStitchRange[] },
  panels: FashionCraftInput['panels'],
): DisplayStitch[] {
  return ranges.map((range) => {
    const vertex = anchors[range.segmentOffset * 2]!.vertices[0];
    const panel = panels.find(
      ({ vertexStart, vertexCount }) => vertex >= vertexStart && vertex < vertexStart + vertexCount,
    );
    return { ...range, pieceId: panel?.sourcePieceId ?? panel?.id };
  });
}

// Edge operations carry a technical drawing colour. The sewn edge has
// no separate dye selection, so it follows its piece in this colourway.
// Explicit topstitches, even an operator's own zigzag, keep their colour.
export function edgeThreadColors(
  { threadColors, threadStitches }: Pick<ShirtClothFrame, 'threadColors' | 'threadStitches'>,
  dye: (id: string) => number,
) {
  if (!threadColors || !threadStitches) return threadColors;
  let colors: Uint32Array | undefined;
  const ranges: readonly DisplayStitch[] = threadStitches;
  for (const { pieceId, edge, segmentOffset, segmentCount } of ranges) {
    if (!edge || !pieceId) continue;
    colors ??= threadColors.slice();
    colors.fill(dye(pieceId), segmentOffset * 2, (segmentOffset + segmentCount) * 2);
  }
  return colors ?? threadColors;
}

export function visibleStitches(
  frame: Pick<
    ShirtClothFrame,
    'stitchVertexCount' | 'threadSegmentsM' | 'threadColors' | 'threadStitches'
  > &
    StitchLighting,
  hidden: ReadonlySet<string>,
  threadColors = frame.threadColors,
) {
  const count = frame.stitchVertexCount;
  if (!count || !frame.threadSegmentsM) return;
  const segmentsM = frame.threadSegmentsM.subarray(0, count * 3);
  const normals =
    frame.edgeThreadNormals?.length === count * 1.5 ? frame.edgeThreadNormals : undefined;
  const colors = threadColors?.length === count ? threadColors : threadColors?.subarray(0, count);
  const ranges: readonly DisplayStitch[] = frame.threadStitches ?? [];
  const skip = ({ pieceId }: DisplayStitch) => pieceId !== undefined && hidden.has(pieceId);
  if (!hidden.size || !ranges.some(skip)) return { segmentsM, colors, normals };

  const keep = ranges.filter((range) => !skip(range));
  const size = keep.reduce((sum, range) => sum + range.segmentCount * 2, 0);
  if (!size) return;
  const visible = new Float32Array(size * 3);
  const dye = colors && new Uint32Array(size);
  const support = normals && new Float32Array(size * 1.5);
  let at = 0;
  for (const { segmentOffset, segmentCount } of keep) {
    const start = segmentOffset * 2;
    const end = start + segmentCount * 2;
    visible.set(segmentsM.subarray(start * 3, end * 3), at * 3);
    if (colors) dye!.set(colors.subarray(start, end), at);
    if (normals) support!.set(normals.subarray(start * 1.5, end * 1.5), at * 1.5);
    at += segmentCount * 2;
  }
  return { segmentsM: visible, colors: dye, normals: support };
}
