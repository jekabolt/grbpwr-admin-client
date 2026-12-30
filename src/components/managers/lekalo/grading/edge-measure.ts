import type { ShirtFixture, ShirtPoint } from '../fixture';
import { chestPomId } from '../chest-adjustment';
import { evaluateShirtPom, type ShirtMeasurementSpec, type ShirtPom } from '../points-of-measure';
import { withGradeSizeGeometry } from '../size-range';
import {
  locateMeasure,
  measurePart,
  readWatch,
  ringAt,
  type MeasureAnchor,
  type Watch,
  type MeasureValue,
} from '../desk-measures';
import { measurementGap, measurementTarget } from './measurement';
import type { GradeSeries } from './rules';

export type EdgeBook = {
  owner: ShirtFixture;
  poms: readonly ShirtPom[];
  spec: ShirtMeasurementSpec;
  series: GradeSeries;
};
export function edgeMeasures(book: EdgeBook, local: readonly ShirtPom[], ids: readonly string[]) {
  return [book.poms, local].flatMap((all, index) =>
    all.flatMap((pom) => {
      const ref = pom.spatial;
      const relevant =
        pom.parts.some((p) => ids.includes(p.a.pieceId)) ||
        (ref && [ref.from, ref.to].some((p) => ids.includes(p.pieceId))) ||
        pom.torsoSection?.paths.some((p) => ids.includes(p.pieceId));
      if (pom.excluded || !relevant) return [];
      return [
        {
          pom,
          local: !!index,
          id: (index ? 'local:' : 'pom:') + pom.id,
          label: pom.name + (index ? ' · local' : ''),
        },
      ];
    }),
  );
}

type Choice = ReturnType<typeof edgeMeasures>[number];
type Reading = {
  label: string;
  before?: MeasureValue;
  after?: MeasureValue;
  stored?: number;
  target?: number;
  calculated?: boolean;
  invalidTarget?: boolean;
  tolerance?: { lower: number; upper: number };
  gap?: ReturnType<typeof measurementGap>;
  issue?: string;
};
function measured(book: EdgeBook, f: ShirtFixture, choice: Choice) {
  const size = f.projection.sizeToken;
  const { pom, local } = choice;
  if (!pom.parts.length || pom.spatial || pom.torsoSection) return;
  if (
    pom.parts.some(
      ({ a, b }) => a.pieceId !== b.pieceId || !f.pieces.some((p) => p.pieceId === a.pieceId),
    )
  )
    return;
  // A grade assembled from RUL can have a different vertex count. Carry
  // anchors by the same correspondence as Measurements, never by index.
  const owner =
    local || book.owner.projection.sizeToken === size || pom.id === chestPomId
      ? f
      : withGradeSizeGeometry(book.owner, new Map([[size, f]]));
  return evaluateShirtPom(owner, pom, size);
}
export function readEdgeMeasure(
  book: EdgeBook,
  source: ShirtFixture,
  after: ShirtFixture,
  watch: Watch,
  choices: Choice[],
): Reading {
  const size = source.projection.sizeToken;
  const choice = choices.find((c) => c.id === watch.pom);
  const label =
    choice?.label ??
    (watch.pom ? 'Measurement' : watch.parts[0]?.mode === 'along' ? 'Along edge' : 'Distance');
  if (after.projection.sizeToken !== size) return { label, issue: 'Check size' };
  const pom = choice?.pom;
  if (watch.pom && !choice) return { label, issue: 'Measurement removed. Choose another.' };
  const capture = pom?.spatial ?? pom?.torsoSection;
  if (capture)
    return capture.size === size
      ? { label, stored: capture.capturedMm }
      : { label, issue: '3D capture · ' + capture.size + ' only' };
  try {
    const read = (f: ShirtFixture) =>
      choice ? measured(book, f, choice) : readWatch(f, watch, []);
    const before = read(source);
    const current = source === after ? before : read(after);
    if (!before || !current || ![before, current].every((r) => Number.isFinite(r.mm) && r.mm > 0))
      return {
        label,
        issue: watch.pom ? 'Check anchors in Measurements' : 'Pick both points again',
      };
    const explicit = pom?.specMm?.[size];
    const target =
      watch.goal ??
      explicit ??
      (choice && !choice.local
        ? measurementTarget(book.owner, book.spec, choice.pom, book.series, size)
        : undefined);
    // A blank spec imported as zero must not hide a valid measurement.
    if (target !== undefined && (!Number.isFinite(target) || target <= 0 || target > 100000))
      return { label, before, after: current, invalidTarget: true };
    return {
      label,
      before,
      after: current,
      target,
      calculated: !watch.goal && explicit === undefined && target !== undefined,
      tolerance:
        pom && (pom.lowerMm !== undefined || pom.upperMm !== undefined)
          ? { lower: pom.lowerMm ?? 0, upper: pom.upperMm ?? 0 }
          : undefined,
      gap: target === undefined ? undefined : measurementGap(current.mm, target, pom),
    };
  } catch {
    return { label, issue: 'Check the measurement anchors' };
  }
}

export type StartMeasure = { pieceId: string; sewing: boolean; a: MeasureAnchor };
export function edgeAnchor(
  f: ShirtFixture,
  pieceId: string,
  sewing: boolean,
  point: ShirtPoint,
  unit: number,
  corners: readonly string[],
) {
  const ring = ringAt(f, pieceId, sewing);
  const a = ring && locateMeasure(ring, point, unit, new Set(corners));
  if (a) return { pieceId, sewing, a };
}
export function finishMeasure(
  f: ShirtFixture,
  first: StartMeasure,
  second: StartMeasure,
  along: boolean,
): Watch | undefined {
  if (first.pieceId !== second.pieceId || first.sewing !== second.sewing) return;
  const ring = ringAt(f, first.pieceId, first.sewing);
  if (!ring) return;
  const part = {
    pieceId: first.pieceId,
    sewing: first.sewing,
    a: first.a,
    b: second.a,
    mode: along ? ('along' as const) : ('distance' as const),
  };
  const normal = measurePart(ring, part);
  if (!normal || normal.mm < 0.005) return;
  const other = along && measurePart(ring, { ...part, reverse: true });
  if (other && other.mm < 0.005) return;
  return { id: 'edge', parts: [other && other.mm < normal.mm ? { ...part, reverse: true } : part] };
}
