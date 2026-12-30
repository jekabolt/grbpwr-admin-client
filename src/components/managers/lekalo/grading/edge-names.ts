import { bboxOf } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtSeam } from '../fixture';
import assembly from '../assembly.json';
import { seamChains } from '../seam-chain';

const capSeams = new Set(assembly.seams.filter((s) => s.previousSleeveSpans).map((s) => s.id));

// A sleeve's apparent left and right swap when mirrored. Name each edge
// from the panel sewn to its end at the cap, if both connections are proven.
export function samePieceEdges(fixture: Pick<ShirtFixture, 'seams'>, seam: ShirtSeam) {
  const edges = [seam.sideA, seam.sideB];
  const id = edges[0].pieceId;
  if (id !== edges[1].pieceId || seam.sideATail?.length || seam.sideBTail?.length) return;
  const sleeve = assembly.panelLayout.arms.find((arm) => arm.piece === id);
  if (sleeve) {
    const labels = edges.map((edge) => {
      const ends = [edge.vertexIds[0], edge.vertexIds.at(-1)];
      const peers = fixture.seams.flatMap((join) => {
        if (!capSeams.has(join.id) || join.id === seam.id) return [];
        const chains = seamChains(join);
        if (chains.some((c) => c.length !== 1)) return [];
        const index = join.sideA.pieceId === id ? 0 : 1;
        const segment = chains[index][0];
        if (segment.pieceId !== id || segment.contourId !== edge.contourId) return [];
        const touches = [segment.vertexIds[0], segment.vertexIds.at(-1)].filter(
          (key) => key && ends.includes(key),
        );
        return touches.length === 1 ? [chains[1 - index][0].pieceId] : [];
      });
      if (peers.length !== 1) return;
      if (peers[0] === sleeve.front) return 'Front edge';
      if (peers[0] === assembly.patternViews.back) return 'Back edge';
    });
    if (labels[0] && labels[1] && labels[0] !== labels[1]) return [labels[0], labels[1]];
  }
  // With no verified anatomy only describe the two edges on the flat drawing.
  if (edges.every((e) => e.samples.length)) {
    const [a, b] = edges.map((e) => bboxOf(e.samples));
    if (a.maxX < b.minX) return ['Left edge', 'Right edge'];
    if (b.maxX < a.minX) return ['Right edge', 'Left edge'];
    if (a.minY > b.maxY) return ['Upper edge', 'Lower edge'];
    if (b.minY > a.maxY) return ['Lower edge', 'Upper edge'];
  }
  return ['First edge', 'Second edge'];
}

// Resolve the sewing start on both sides. A mismatch in walking direction
// should not turn an ordinary endpoint into a labelled armhole.
export function seamEndNames(fixture: Pick<ShirtFixture, 'seams'>, seam: ShirtSeam) {
  const [a, b] = seamChains(seam);
  if (a.length !== 1 || b.length !== 1) return;
  const sleeve = samePieceEdges(fixture, seam)?.includes('Front edge');
  if (!sleeve && !assembly.patternViews.sideSeams.includes(seam.id)) return;
  const capAtStart = [a[0], b[0]].map((side, i) => {
    const ids = fixture.seams
      .filter((s) => capSeams.has(s.id))
      .flatMap((s) => seamChains(s).flat())
      .filter((s) => s.pieceId === side.pieceId && s.contourId === side.contourId)
      .flatMap((s) => [s.vertexIds[0], s.vertexIds.at(-1)]);
    const starts = ids.includes(side.vertexIds[0]),
      ends = ids.includes(side.vertexIds.at(-1));
    if (starts === ends) return;
    return starts !== (!!side.walkBackward !== (i === 1 && seam.direction === 'reversed'));
  });
  if (capAtStart[0] === undefined || capAtStart[0] !== capAtStart[1]) return;
  const upper = sleeve ? 'Sleeve cap' : 'Armhole';
  return capAtStart[0] ? [upper, 'Hem'] : ['Hem', upper];
}
