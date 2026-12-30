import { z } from 'zod';
import { dist } from 'lib/grade-map/geom';
import { offsetContour } from 'lib/pattern-import/semantics/offset';
import { ringStrictlyInside } from './vendor/lib/fusing-dxf/spline';
import type { ShirtFixture, ShirtPoint as Point } from './fixture';
import {
  assertPatternOutline,
  fitWorkspaceGrain,
  type WorkspacePatternPiece,
} from './workspace-pieces';
import { shirtConstructionFeatures } from './sewing';

export const extractOperation = z.object({
  kind: z.literal('extract'),
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(100),
  sewing: z
    .array(z.object({ x: z.number().finite(), y: z.number().finite() }))
    .min(3)
    .max(4096),
  allowance: z.number().positive().max(100),
});
export type ExtractOperation = z.infer<typeof extractOperation>;
export function unfoldPath(ring: Point[], i: number) {
  if (!ring[i]) throw Error('Pick a straight fold edge.');
  const chain = [...ring.slice(i + 1), ...ring.slice(0, i + 1)];
  const a = chain[0]!,
    b = chain.at(-1)!;
  const dx = b.x - a.x,
    dy = b.y - a.y,
    d = dx * dx + dy * dy;
  if (d < 1e-8) throw Error('Choose a longer fold edge.');
  const sides = chain.slice(1, -1).map((p) => Math.sign((p.x - a.x) * dy - (p.y - a.y) * dx));
  if (!sides[0] || sides.some((s) => s !== sides[0]))
    throw Error('The entire shape must be on one side of the fold.');
  const other = chain
    .slice(1, -1)
    .reverse()
    .map((q) => {
      const t = ((q.x - a.x) * dx + (q.y - a.y) * dy) / d;
      return { x: 2 * (a.x + t * dx) - q.x, y: 2 * (a.y + t * dy) - q.y };
    });
  const full = [...chain, ...other];
  assertPatternOutline(full);
  return full;
}
export function extractPiece(
  f: ShirtFixture,
  pieceId: string,
  request: ExtractOperation,
): WorkspacePatternPiece {
  const { id, name, sewing, allowance } = extractOperation.parse(request);
  if (f.pieces.some((p) => p.pieceId === id)) throw Error('Piece already exists.');
  assertPatternOutline(sewing, sewing);
  const offset = offsetContour(sewing, allowance);
  if (!offset.report.ok || !ringStrictlyInside(sewing, offset.pts))
    throw Error('Reduce the allowance to form a single cutting outline.');
  const outline = offset.pts;
  assertPatternOutline(outline, outline);
  const source = shirtConstructionFeatures(f, pieceId);
  const grain = source?.grain;
  let fitted = null;
  if (grain) {
    const a = sewing.reduce(
      (p, q) => ({ x: p.x + q.x / sewing.length, y: p.y + q.y / sewing.length }),
      { x: 0, y: 0 },
    );
    const length = dist(grain.a, grain.b);
    if (length > 0) {
      const dx = ((grain.b.x - grain.a.x) / length) * 10000,
        dy = ((grain.b.y - grain.a.y) / length) * 10000;
      fitted = fitWorkspaceGrain(
        { ...grain, a: { x: a.x - dx, y: a.y - dy }, b: { x: a.x + dx, y: a.y + dy } },
        sewing,
      );
    }
  }
  return {
    id,
    name,
    outline,
    sewing,
    features: {
      pieceLabel: name,
      materialLabel: source?.materialLabel ?? null,
      quantity: 1,
      grain: fitted,
      fold: null,
      internal: [],
      notches: [],
      drills: [],
    },
  };
}
