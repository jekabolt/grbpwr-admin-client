import type { ShirtFixture } from '../fixture';
import { chestPomId, readShirtChest } from '../chest-adjustment';
import { evaluateShirtPom, type ShirtPom } from '../points-of-measure';
import type { SeamLengthUnit } from '../seam-length-check';
import { checkShirtSize, type ShirtSizeRangeEdits } from '../size-range';
import { forecastChestSteps, type ChestStepInputs } from './chest-step';
import { seamChanges } from './seam-report';

export type ChestSeries = {
  base: ShirtFixture;
  sizes: readonly string[];
  views: ReadonlyMap<string, ShirtFixture>;
  pom?: ShirtPom;
  stepInputs?: ChestStepInputs;
  unit: SeamLengthUnit;
  limit: number;
};

export function halfSpec(pom: ShirtPom | undefined, size: string) {
  const target = pom?.specMm?.[size];
  if (!pom || pom.id !== chestPomId || target === undefined) return;
  const divisor = pom.fullRound ? 2 : 1;
  return {
    target: target / divisor,
    lower: pom.lowerMm === undefined ? undefined : pom.lowerMm / divisor,
    upper: pom.upperMm === undefined ? undefined : pom.upperMm / divisor,
  };
}

// A read-only view over the same snapshots as the local preview. Never create
// a neighbouring size from the sample or substitute an unmeasured input.
export function chestRange(
  series: ChestSeries,
  saved: ShirtSizeRangeEdits,
  preview?: ShirtFixture,
  keepStepShare?: number,
) {
  const { base, sizes, views, unit, limit, pom } = series;
  const forecast =
    preview && series.stepInputs && keepStepShare !== undefined
      ? forecastChestSteps(series, series.stepInputs, saved, preview, keepStepShare)
      : undefined;
  return sizes.map((size) => {
    const sample = size === base.projection.sizeToken;
    const original = sample ? base : views.get(size);
    const projected = forecast?.get(size);
    const local = preview?.projection.sizeToken === size;
    const changed = local || !!projected?.fixture;
    const current = local ? preview : projected?.fixture ?? original;
    const source = projected?.fixture
      ? 'Forecast'
      : projected?.reason && !local
        ? 'Not shifted'
        : local
          ? 'Preview'
          : sample
            ? 'Base'
            : saved[size]?.independent
              ? 'Separate cut'
              : saved[size]
                ? 'Edited'
                : 'Pattern';
    try {
      if (!current || !original || original.projection.sizeToken !== size)
        throw Error('Pattern unavailable');
      const before = readShirtChest(original);
      const measured = changed ? readShirtChest(current) : before;
      const half = measured.front + measured.back;
      if (!Number.isFinite(half) || half <= 0) throw Error('Check chest line');
      const checks = checkShirtSize(current, unit, limit);
      const diff = changed
        ? seamChanges(checks, checkShirtSize(original, unit, limit), [])
        : undefined;
      const worst = checks
        .flatMap(({ seam, report }) =>
          report.sections.flatMap((section) =>
            section.deviation === undefined || !Number.isFinite(section.deviation)
              ? []
              : [{ seam, section, mm: section.deviation }],
          ),
        )
        .sort((a, b) => Math.abs(b.mm) - Math.abs(a.mm))[0];
      const attached = pom?.id === chestPomId && evaluateShirtPom(current, pom, size);
      return {
        size,
        source,
        reason: projected?.reason,
        hidden:
          !!projected?.fixture &&
          !!series.stepInputs?.visible &&
          !series.stepInputs.visible.includes(size),
        data: {
          before,
          original,
          current,
          measured,
          half,
          changed,
          checks,
          worst,
          spec: attached ? halfSpec(pom, size) : undefined,
          changedCount: diff ? diff.state.size + diff.lost.length : 0,
        },
      };
    } catch (reason) {
      return { size, source, error: reason instanceof Error ? reason.message : 'Check pattern' };
    }
  });
}
