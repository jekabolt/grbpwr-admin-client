import type { GrowthComparison } from '../types';

/** Compare cut areas with the largest earlier size. Allow 0.5% for offset noise. */
export function growthComparison(
  sizes: readonly GrowthComparison['peak'][],
  printedPair?: (peak: GrowthComparison['peak'], drop: GrowthComparison['drop']) => boolean,
): GrowthComparison | undefined {
  let peak = sizes[0];
  for (const drop of sizes) {
    if (drop.areaMm2 < peak.areaMm2 * 0.995 && !printedPair?.(peak, drop)) {
      const measurement = ({ rank, sizeToken, areaMm2 }: GrowthComparison['peak']) => ({
        rank,
        sizeToken,
        areaMm2,
      });
      return { peak: measurement(peak), drop: measurement(drop) };
    }
    if (drop.areaMm2 > peak.areaMm2) peak = drop;
  }
}
