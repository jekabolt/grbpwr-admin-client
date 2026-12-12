import type { FashionCraftAttachment } from './fashioncraft-attachment';
import type { FashionCraftFinishedScene } from './fashioncraft-finished-back';
import type { ShirtFixture } from './fixture';
import { placketBorderAt } from './placket-border';
import { shirtStitchingContour } from './sewing';
import type { ShirtReference } from './shirt-reference';

export type FashionCraftPlacketForming = Readonly<{
  support: readonly [number, number, number];
  supportLocal: number;
  buttonIds: readonly string[];
  delayedButtonId?: string;
  finishLowerButtonsEarly?: boolean;
  samples: readonly Readonly<{
    vertex: number;
    interval: number;
    proportion: number;
    foldedXM: number;
    rawWidthM: number;
    over: boolean;
  }>[];
}>;

type Vec2 = readonly [number, number];

export function retainFashionCraftPlacketContact(
  scene: FashionCraftFinishedScene,
  fixture: ShirtFixture,
  binding: ShirtReference,
): FashionCraftFinishedScene {
  const underId = binding.find(({ role }) => role === 'FP_R')?.pieceId;
  const overId = binding.find(({ role }) => role === 'FP_L')?.pieceId;
  if (!underId || !overId) return scene;
  const buttonIds = new Set(
    (fixture.authoredFasteners ?? [])
      .filter(({ a, b }) => a.pieceId === underId && b.pieceId === overId)
      .map(({ id }) => id),
  );
  if (buttonIds.size !== 6) return scene;
  return {
    ...scene,
    closures: scene.closures.map((closure) =>
      buttonIds.has(closure.id) ? { ...closure, retainContact: true } : closure,
    ),
  };
}

export function prepareFashionCraftPlacketForming(
  scene: FashionCraftFinishedScene,
  fixture: ShirtFixture,
  binding: ShirtReference,
  stageLastButton = false,
): FashionCraftPlacketForming | undefined {
  const underId = binding.find(({ role }) => role === 'FP_R')?.pieceId;
  const overId = binding.find(({ role }) => role === 'FP_L')?.pieceId;
  if (!underId || !overId) return;
  const under = scene.panels.find(({ id }) => id === underId);
  const over = scene.panels.find(({ id }) => id === overId);
  const pieces = fixture.pieces;
  const underPiece = pieces.find(({ pieceId }) => pieceId === underId);
  const overPiece = pieces.find(({ pieceId }) => pieceId === overId);
  const underSew = shirtStitchingContour(fixture, underId);
  const overSew = shirtStitchingContour(fixture, overId);
  if (!under || !over || !underPiece || !overPiece || !underSew || !overSew) return;
  const declared = (fixture.authoredFasteners ?? [])
    .filter(({ a, b }) => a.pieceId === underId && b.pieceId === overId)
    .toSorted((a, b) => a.a.point.y - b.a.point.y);
  const active = new Map(scene.closures.map((closure) => [closure.id, closure]));
  if (declared.length < 2 || declared.some(({ id }) => !active.has(id))) return;
  const owns = (panel: typeof under, vertex: number) =>
    vertex >= panel.vertexStart && vertex < panel.vertexStart + panel.vertexCount;
  function materialPoint(attachment: FashionCraftAttachment): Vec2 {
    const { vertices, weights } = attachment;
    const at = (axis: 0 | 1) =>
      vertices.reduce((sum, i, j) => sum + scene.vertices[i]!.flat[axis] * weights[j]!, 0);
    return [at(0), at(1)];
  }
  const stations = declared.flatMap(({ id }) => {
    const { a, b } = active.get(id)!;
    if (
      !a.vertices.every((vertex) => owns(under, vertex)) ||
      !b.vertices.every((vertex) => owns(over, vertex))
    )
      return [];
    return [{ id, under: materialPoint(a), over: materialPoint(b) }];
  });
  if (stations.length !== declared.length) return;
  const samples: Array<FashionCraftPlacketForming['samples'][number]> = [];
  const sides = [
    { panel: under, piece: underPiece, sewing: underSew, name: 'under', outward: 1 },
    { panel: over, piece: overPiece, sewing: overSew, name: 'over', outward: -1 },
  ] as const;
  for (const { panel, piece, sewing, name, outward } of sides) {
    const cut = piece.contours[0].vertices.map(({ pointMm }) => pointMm);
    for (let vertex = panel.vertexStart; vertex < panel.vertexStart + panel.vertexCount; ++vertex) {
      const [x, y] = scene.vertices[vertex]!.flat;
      const next = stations.findIndex((station) => station[name][1] >= y);
      if (next < 0) continue;
      const upper = Math.max(1, next);
      const low = stations[upper - 1]![name];
      const high = stations[upper]![name];
      const proportion = (y - low[1]) / (high[1] - low[1]);
      // Continue the folded strips just below the lowest fastener so its free end
      // starts under the overlapping placket without adding another fastening.
      if (proportion < -0.75) continue;
      const buttonX = low[0] + (high[0] - low[0]) * Math.max(0, proportion);
      const foldMm = placketBorderAt(sewing, y * 1000, outward);
      const rawMm = placketBorderAt(cut, y * 1000, outward);
      if (foldMm === undefined || rawMm === undefined) continue;
      const fold = foldMm * 0.001;
      const raw = rawMm * 0.001;
      const extension = outward * (fold - buttonX);
      const allowance = outward * (raw - fold);
      const offset = outward * (x - buttonX);
      if (
        offset < -0.012 ||
        offset > extension + allowance + 0.002 ||
        extension < 0.006 ||
        extension > 0.017
      )
        continue;
      const rawWidthM = Math.max(0, offset - extension);
      samples.push({
        vertex,
        interval: upper - 1,
        proportion,
        foldedXM: outward * (offset - rawWidthM * 1.83),
        rawWidthM,
        over: name === 'over',
      });
    }
  }
  if (!samples.some(({ over }) => over) || !samples.some(({ over }) => !over)) return;
  const outline = underPiece.contours[0].vertices.map(({ pointMm }) => pointMm);
  const maxY = Math.max(...outline.map(({ y }) => y));
  const aboveTopButton = outline.filter(({ y }) => y > stations.at(-1)!.under[1] * 1000);
  if (!aboveTopButton.length) return;
  const upperX = Math.min(...aboveTopButton.map(({ x }) => x));
  const distanceToShoulder = (vertex: number) => {
    const [x, y] = scene.vertices[vertex]!.flat;
    return Math.hypot(x - upperX * 0.001, y - maxY * 0.001);
  };
  const supportIndex = Array.from(
    { length: under.vertexCount },
    (_, index) => under.vertexStart + index,
  ).reduce((best, vertex) =>
    distanceToShoulder(vertex) < distanceToShoulder(best) ? vertex : best,
  );
  const support = scene.triangles.find((face) => face.includes(supportIndex));
  if (!support) return;
  return {
    support,
    supportLocal: support.indexOf(supportIndex),
    buttonIds: stations.map(({ id }) => id),
    ...(stageLastButton && stations.length === 6 && {
      delayedButtonId: stations[0]!.id,
      finishLowerButtonsEarly: true,
    }),
    samples: samples.sort((a, b) => a.vertex - b.vertex),
  };
}
