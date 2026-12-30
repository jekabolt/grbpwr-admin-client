import { z } from 'zod';
import type { GradeArtwork } from '../fixture';
import type { AllowanceRule } from './allowance-rule';

const point = z.object({ x: z.number().finite(), y: z.number().finite() });
export const heightArtworkSchema = z.object({
  pieceLabel: z.string(),
  materialLabel: z.string().nullable(),
  quantity: z.number().finite(),
  grain: z.object({ a: point, b: point, angleDeg: z.number().finite() }).optional(),
  grainDirected: z.boolean().optional(),
  boundNotches: z.literal(true).optional(),
});

export function copyHeightArtwork(features: GradeArtwork['features'], allowance?: AllowanceRule) {
  if (!features) return;
  const { pieceLabel, materialLabel, quantity, grainDirected } = features;
  const grain = features.grain?.origin !== 'proposed' ? features.grain : null;
  if (!grain && !allowance?.notchCuts) return;
  return heightArtworkSchema.parse({
    pieceLabel,
    materialLabel,
    quantity,
    grain: grain ?? undefined,
    grainDirected: grain ? grainDirected : undefined,
    boundNotches: allowance?.notchCuts ? true : undefined,
  });
}

// An added height has no DXF block. Its grain and attached strokes must
// remain usable even after its source height has been edited or removed.
export function heightArtwork(
  source: z.infer<typeof heightArtworkSchema>,
  allowance?: AllowanceRule,
): GradeArtwork {
  const { grain, boundNotches, ...properties } = source;
  const originals = boundNotches ? allowance?.notchOrigins : undefined;
  if (boundNotches && !originals)
    throw Error('Review the notches copied with the height allowance.');
  return {
    features: {
      ...properties,
      grain: grain
        ? { ...grain, kind: 'grain', origin: 'derived', confidence: 1, ranges: [] }
        : null,
      fold: null,
      drills: [],
      internal: [],
      notches: (originals ?? []).map(({ at, tip, depthMm, markId, group }) => ({
        kind: 'notch',
        origin: 'derived',
        confidence: 1,
        ranges: [],
        at,
        seg: [at, tip],
        depthMm,
        markId,
        authoredGroup: group,
      })),
    },
  };
}
