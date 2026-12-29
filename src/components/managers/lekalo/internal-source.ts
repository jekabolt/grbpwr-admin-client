import type { DrillFeature, InternalFeature } from 'lib/pattern-import/types';

// A DXF can contain coincident lines. Never identify a source by its position.
// Path ranges survive material transforms. Use the ordinal among equal ranges
// for sources without a unique range (including hand-authored pieces).
export function sourceKeys(features: readonly (InternalFeature | DrillFeature)[]) {
  const seen = new Map<string, number>();
  return features.map((feature) => {
    const ref =
      feature.kind +
      '/' +
      feature.origin +
      '/' +
      feature.ranges.map((r) => [r.path, r.from, r.to].join('.')).join(',');
    const ordinal = seen.get(ref) ?? 0;
    seen.set(ref, ordinal + 1);
    return ref + '/' + ordinal;
  });
}
