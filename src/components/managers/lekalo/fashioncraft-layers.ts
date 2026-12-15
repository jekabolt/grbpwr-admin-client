import { alignedTurn, startsOnSeam } from './sheet-band-stitches';
import { startRegisteredBridge } from './sheet-band-bridge';
import { coveredRow, registeredCover } from './sheet-covered-row';
import { fashionCraftAttachment } from './fashioncraft-attachment';
import type { FashionCraftInput } from './fashioncraft-input';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { registeredSurfaceStitches } from './sheet-surfaces';
import { layerGuidePath, stationsOnLayerGuide, validateLayerGuides } from './layer-guides';
import { sampleAlong } from 'lib/pattern-import/semantics/geom';
import { patternImportDxfPhaseECadTablePieceKeyV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';

// A DXF endpoint can round just inside the edge. For a registered
// boundary-to-boundary line, store that edge as the support, avoiding
// a near-zero triangle when the detailed mesh inserts the endpoint.
export function boundarySupport(
  input: FashionCraftInput,
  hit: ReturnType<typeof fashionCraftAttachment>,
) {
  const { vertices, weights } = hit;
  const pts = vertices.map((i) => input.vertices[i]!.flat);
  const x = pts.reduce((v, p, k) => v + weights[k]! * p[0], 0);
  const y = pts.reduce((v, p, k) => v + weights[k]! * p[1], 0);
  for (let k = 0; k < 3; k++) {
    const j = (k + 1) % 3;
    const [u, v] = pts[k]!,
      dx = pts[j]![0] - u,
      dy = pts[j]![1] - v;
    const length2 = dx * dx + dy * dy;
    if (!length2) continue;
    const t = Math.max(0, Math.min(1, ((x - u) * dx + (y - v) * dy) / length2));
    if (Math.hypot(x - u - dx * t, y - v - dy * t) > 1e-6) continue;
    const a = vertices[k]!,
      b = vertices[j]!;
    if (input.triangles.some((face) => face !== vertices && face.includes(a) && face.includes(b)))
      continue;
    const along: [number, number, number] = [0, 0, 0];
    along[k] = 1 - t;
    along[j] = t;
    return { vertices, weights: along };
  }
  return hit;
}

export function prepareFashionCraftLayerTacks(fixture: ShirtFixture, input: FashionCraftInput) {
  const tacks: {
    id: string;
    afterOperation?: number;
    withSeam?: boolean;
    a: ReturnType<typeof fashionCraftAttachment>;
    b: ReturnType<typeof fashionCraftAttachment>;
  }[] = [];
  validateLayerGuides(fixture, fixture.layerGuides ?? []);
  const operations = [...new Set(input.seams.map(({ operation }) => operation))].sort(
    (a, b) => a - b,
  );
  const stitches = registeredSurfaceStitches(fixture);
  const cover = coveredRow(fixture, fixture.authoredFasteners ?? []);
  const ends = new Map<string, typeof tacks>();
  const original = cover && fixture.sheetLayers?.guides?.find((g) => g.id === cover.guideId);
  for (const guide of fixture.layerGuides ?? []) {
    const requested = fixture.seams.find(({ id }) => id === guide.afterSeamId)?.operationNumber;
    // Fully open zipper sections can remain in the design without a scheduled weld.
    const afterOperation =
      requested === undefined
        ? undefined
        : operations.findLast((operation) => operation <= requested);
    const attach = (a: ShirtPoint[], b: ShirtPoint[], full = false) =>
      a.map((point, i) => {
        const other = b[i]!;
        const target = fashionCraftAttachment(input, guide.b.pieceId, [
          other.x * 0.001,
          other.y * 0.001,
        ]);
        return {
          id: guide.id + ':' + i,
          a: fashionCraftAttachment(input, guide.a.pieceId, [point.x * 0.001, point.y * 0.001]),
          b: full && (i === 0 || i === b.length - 1) ? boundarySupport(input, target) : target,
          afterOperation,
        };
      });
    const exact = stitches.get(guide.id);
    if (exact) {
      // A trimmed mesh may end before a guide. Fall back as a pair,
      // never leave half a row of stitches or prevent Play.
      try {
        const row: typeof tacks = attach(exact.a, exact.b, guide.fullSpan);
        // A registered facing must travel with the cover from the first
        // frame. The closed buttons already pull on the opposite side.
        // Respect a different attachment step or hold chosen in the editor.
        if (
          original?.id === guide.id &&
          original.afterSeamId === guide.afterSeamId &&
          !guide.holdBacking &&
          !guide.stageA &&
          exact.hasCorner &&
          registeredCover(input, row)
        ) {
          for (const stitch of row) stitch.afterOperation = undefined;
        }
        if (
          guide.afterSeamId &&
          fixture.sheetLayers?.turnStitches?.some((t) => t.id === guide.id) &&
          startsOnSeam(
            input,
            guide.afterSeamId,
            exact.a[0]!,
            exact.b[0]!,
            guide.a.pieceId,
            guide.b.pieceId,
          )
        ) {
          if (
            !guide.stageA &&
            !guide.holdBacking &&
            afterOperation === requested &&
            !fixture.panelLayout &&
            !fixture.layerByPiece?.size &&
            !fixture.pieceHolds &&
            !fixture.authoredPins?.length &&
            !fixture.authoredLayers?.length &&
            !fixture.authoredHems?.size &&
            alignedTurn(input, row)
          ) {
            for (const stitch of row) {
              stitch.withSeam = true;
              delete stitch.afterOperation;
            }
          }
          row.shift();
        }
        if (guide.stageA) ends.set(guide.id, row);
        tacks.push(...row);
        continue;
      } catch {
        /* use the original interior tacks below */
      }
    }
    tacks.push(
      ...attach(
        stationsOnLayerGuide(layerGuidePath(fixture, guide.a), guide.stations),
        stationsOnLayerGuide(layerGuidePath(fixture, guide.b), guide.stations),
      ),
    );
  }
  if (ends.size) startRegisteredBridge(fixture, input, ends);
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
