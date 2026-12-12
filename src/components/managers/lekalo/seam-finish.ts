import { Clipper, FillRule, Path64, Point64 } from 'clipper2-js';
import { z } from 'zod';
import { finishMaterialSchema } from './finish-material';
import { signedArea } from 'lib/pattern-import/write/geom';
import { OFFSET_SCALE } from 'lib/pattern-import/semantics/offset';
import { inside } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { seamChains } from './seam-chain';
import { previewShirtStitchingSide, shirtConstructionFeatures } from './sewing';

export const seamFinishKind = z.enum([
  'plain-open', 'plain-to-one-side', 'french', 'flat-felled', 'mock-felled', 'lapped',
  'welt', 'overlocked', 'safety-four', 'safety-five', 'double-welt', 'piped',
  'plain-open-overlocked', 'hong-kong', 'bound', 'taped', 'bonded', 'flatlock', 'butted-zigzag',
]);
export const seamFinishSchema = z.object({
  article: finishMaterialSchema.optional(),
  kind: seamFinishKind,
  allowances: z.enum(['preset', 'keep']),
});
export type SeamFinish = z.infer<typeof seamFinishSchema>;
export const seamFinishPresets: Record<SeamFinish['kind'], {
  label: string;
  allowances: readonly [number, number] | null;
}> = {
  'plain-open': { label: 'Plain seam, open', allowances: [10, 10] },
  'plain-to-one-side': { label: 'Plain seam, to one side', allowances: [10, 10] },
  french: { label: 'French seam', allowances: [12, 12] },
  'flat-felled': { label: 'Flat-felled seam', allowances: [15, 7] },
  'mock-felled': { label: 'Mock-felled seam', allowances: [10, 10] },
  lapped: { label: 'Lapped seam', allowances: [10, 6] },
  welt: { label: 'Welt seam', allowances: [12, 10] },
  overlocked: { label: 'Overlocked seam', allowances: [7, 7] },
  'safety-four': { label: 'Safety seam, 4 threads', allowances: [8, 8] },
  'safety-five': { label: 'Safety seam, 5 threads', allowances: [10, 10] },
  'double-welt': { label: 'Double welt seam', allowances: [12, 12] },
  piped: { label: 'Piped seam', allowances: [12, 12] },
  'plain-open-overlocked': { label: 'Plain seam, open with overlocked edges', allowances: [10, 10] },
  'hong-kong': { label: 'Hong Kong finish', allowances: [10, 10] },
  bound: { label: 'Bound seam', allowances: [10, 10] },
  taped: { label: 'Taped seam (seam-sealed)', allowances: [10, 10] },
  bonded: { label: 'Bonded seam (welded)', allowances: null },
  flatlock: { label: 'Flatlock 607', allowances: null },
  'butted-zigzag': { label: 'Butted zigzag seam', allowances: null },
};

type AddAllowance = { path: readonly ShirtPoint[]; width: number };
function polygon(outline: readonly ShirtPoint[]) {
  const path = new Path64();
  const ordered = signedArea(outline) < 0 ? [...outline].reverse() : outline;
  ordered.forEach(({ x, y }) => path.push(new Point64(
    Math.round(x * OFFSET_SCALE), Math.round(y * OFFSET_SCALE),
  )));
  return path;
}

function strips(input: AddAllowance, insideRing: readonly ShirtPoint[]) {
  const { path, width } = input;
  const outline: Path64[] = [];
  let previous: readonly [ShirtPoint, ShirtPoint] | undefined;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!;
    const size = Math.hypot(b.x - a.x, b.y - a.y);
    if (size < 0.001) continue;
    const nx = (b.y - a.y) / size, ny = (a.x - b.x) / size;
    const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const sign = inside({ x: middle.x + nx * 0.02, y: middle.y + ny * 0.02 }, insideRing) ? -1 : 1;
    const outer = (point: ShirtPoint) => ({ x: point.x + sign * nx * width, y: point.y + sign * ny * width });
    const overlap = (point: ShirtPoint) => ({ x: point.x - sign * nx * 0.04, y: point.y - sign * ny * 0.04 });
    const pull = [outer(a), outer(b)] as const;
    outline.push(polygon([overlap(a), overlap(b), pull[1], pull[0]]));
    if (previous) outline.push(polygon([a, previous[1], pull[0]]));
    previous = pull;
  }
  return outline;
}

/** Add only the cloth required by the finish along the selected seam chains. */
export function finishingCutOutlines(fixture: ShirtFixture) {
  const edits = new Map<string, AddAllowance[]>();
  for (const seam of fixture.seams) {
    if (seam.finish?.allowances !== 'preset') continue;
    const widths = seamFinishPresets[seam.finish.kind].allowances;
    if (!widths) continue;
    seamChains(seam).forEach((parts, side) => {
      for (const part of parts) {
        const station = previewShirtStitchingSide(fixture, part, 'sewing') ?? part;
        const prior = edits.get(part.pieceId) ?? [];
        prior.push({ path: station.samples, width: widths[side]! });
        edits.set(part.pieceId, prior);
      }
    });
  }
  const cuts = new Map<string, readonly ShirtPoint[]>();
  for (const [pieceId, entries] of edits) {
    const piece = fixture.pieces.find((value) => value.pieceId === pieceId);
    if (!piece) continue;
    const base = piece.contours[0].vertices.map(({ pointMm }) => pointMm);
    const allowance = shirtConstructionFeatures(fixture, pieceId)?.seamAllowance;
    const cut = allowance?.cut ?? base;
    const sewing = allowance?.sewing ?? base;
    const extra = entries.flatMap((entry) => strips(entry, sewing));
    const result = Clipper.Union([polygon(cut), ...extra], [], FillRule.NonZero);
    if (result.length !== 1 || result[0]!.length < 3)
      throw new Error('The finish needs a single cut outline. Try keeping the current allowance.');
    cuts.set(pieceId, result[0]!.map(({ x, y }) => ({ x: Number(x) / OFFSET_SCALE, y: Number(y) / OFFSET_SCALE })));
  }
  return cuts;
}
