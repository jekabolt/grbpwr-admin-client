import { fashionCraftAttachment } from './fashioncraft-attachment';
import type { FashionCraftInput } from './fashioncraft-input';
import type { ShirtFixture } from './fixture';
import { layerGuidePath, stationsOnLayerGuide, validateLayerGuides } from './layer-guides';
import { sampleAlong } from 'lib/pattern-import/semantics/geom';
import { patternImportDxfPhaseECadTablePieceKeyV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';

export function prepareFashionCraftLayerTacks(
  fixture: ShirtFixture,
  input: FashionCraftInput,
  limit: number,
) {
  const tacks: {
    id: string;
    afterOperation?: number;
    a: ReturnType<typeof fashionCraftAttachment>;
    b: ReturnType<typeof fashionCraftAttachment>;
  }[] = [];
  validateLayerGuides(fixture, fixture.layerGuides ?? []);
  const operations = [...new Set(input.seams.map(({ operation }) => operation))].sort((a, b) => a - b);
  for (const guide of fixture.layerGuides ?? []) {
    const a = stationsOnLayerGuide(layerGuidePath(fixture, guide.a), guide.stations);
    const b = stationsOnLayerGuide(layerGuidePath(fixture, guide.b), guide.stations);
    const requested = fixture.seams.find(({ id }) => id === guide.afterSeamId)?.operationNumber;
    // Fully open zipper sections can remain in the design without a scheduled weld.
    const afterOperation = requested === undefined ? undefined : operations.findLast((operation) => operation <= requested);
    for (const [i, point] of a.entries()) {
      const other = b[i]!;
      tacks.push({
        id: guide.id + ':' + i,
        a: fashionCraftAttachment(input, guide.a.pieceId, [point.x * 0.001, point.y * 0.001]),
        b: fashionCraftAttachment(input, guide.b.pieceId, [other.x * 0.001, other.y * 0.001]),
        afterOperation,
      });
    }
  }
  for (const { pieceId, sourceId } of fixture.authoredLayers ?? []) {
    const source = fixture.pieces.find(({ pieceId }) => pieceId === sourceId)!;
    const layer = fixture.pieces.find((piece) => piece.pieceId === pieceId)!;
    const key = patternImportDxfPhaseECadTablePieceKeyV1(sourceId, source.pieceLineKey);
    const features = fixture.pieceFeatures.get(key);
    const dx = layer.sourceCenterMm.x - source.sourceCenterMm.x;
    const dy = layer.sourceCenterMm.y - source.sourceCenterMm.y;
    for (const { pts, closed } of features?.internal ?? []) {
      const samples = sampleAlong(pts, closed, 35);
      const stride = Math.max(1, Math.ceil(samples.length / 8));
      for (const [i, { x, y }] of samples.entries()) {
        if (i % stride !== 0) continue;
        if (tacks.length >= limit) return tacks;
        try {
          tacks.push({
            id: 'layer-' + tacks.length,
            a: fashionCraftAttachment(input, sourceId, [x * 0.001, y * 0.001]),
            b: fashionCraftAttachment(input, pieceId, [(x + dx) * 0.001, (y + dy) * 0.001]),
          });
        } catch {
          // A construction guide can overhang the cloth and has no physical stitch there.
        }
      }
    }
  }
  return tacks;
}
