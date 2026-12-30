import type { ShirtFixture, ShirtPoint } from '../fixture';
import {
  evaluateShirtPom,
  shirtPomSpecs,
  type ShirtMeasurementSpec,
  type ShirtPom,
} from '../points-of-measure';
import { gradeRun, gridLabel, samePosition } from './height-grid';
import { gradeSheetFor } from './document';
import type { PieceGrading } from './operations';
import type { adjacentGradeArcs } from './contour';
import { stepBreaks, type GradeSeries } from './rules';
import { gradeSpan, type gradeReadings, type GradeScene } from './view';

type Reading = NonNullable<ReturnType<typeof evaluateShirtPom>>;
type Tolerance = { lowerMm?: number; upperMm?: number };
export type MeasureChoice = {
  key: string;
  label: string;
  pom?: ShirtPom;
  side?: 'before' | 'after';
  endpoint?: string;
};

export function measurementChoices(
  poms: readonly ShirtPom[],
  pieceId: string,
  selected: string,
  arcs?: ReturnType<typeof adjacentGradeArcs>,
) {
  const rows: MeasureChoice[] = poms
    .filter((p) => !p.excluded && p.parts.some((part) => part.a.pieceId === pieceId))
    .map((pom) => ({ key: 'pom:' + pom.id, label: pom.code + ' · ' + pom.name, pom }));
  if (arcs)
    for (const side of ['before', 'after'] as const) {
      const other = arcs[side].id;
      const label = side === 'before' ? other + '–' + selected : selected + '–' + other;
      rows.push({ key: JSON.stringify([side, selected, other]), label, side, endpoint: other });
    }
  return rows;
}

// Only an explicit spec or a declared rule can supply a target. A measured
// value alone must not cause a green tolerance check. A size step never
// interpolates from the last size of one height to the first of another.
export function measurementTarget(
  fixture: ShirtFixture,
  spec: ShirtMeasurementSpec,
  pom: ShirtPom,
  series: GradeSeries,
  key: string,
) {
  const explicit = pom.specMm?.[key];
  if (explicit !== undefined) return explicit;
  const grade = pom.grade;
  if (!grade || grade.type === 'manual' || pom.spatial || pom.torsoSection) return;
  const sizes = gradeRun({ ...series, gridAxis: 'size' }, key).keys;
  const index = sizes.indexOf(key);
  if (index < 0) return;
  const base =
    grade.baseSize ??
    sizes.find((s) => s && pom.specMm?.[s] !== undefined) ??
    spec.sampleSize ??
    fixture.projection.sizeToken;
  const origin = sizes.indexOf(base);
  // An anchor without its own spec is a reference, never a successful check.
  if (!base || origin < 0 || origin === index) return;
  if (sizes.slice(Math.min(origin, index), Math.max(origin, index) + 1).includes('')) return;
  return shirtPomSpecs(fixture, pom, sizes, base, spec)[index];
}

export function measureCut(
  fixture: ShirtFixture,
  scene: GradeScene,
  readings: ReturnType<typeof gradeReadings>,
  choice: MeasureChoice,
  size: string,
): Reading | undefined {
  if (!size || !scene.rows.has(size)) return;
  if (choice.side) {
    const arc = gradeSpan(scene, readings, { side: choice.side, size });
    if (!arc || (choice.endpoint && arc.id !== choice.endpoint)) return;
    return {
      mm: arc.mm,
      segments: [{ pieceId: scene.sheet.pieceId, points: arc.points, mm: arc.mm }],
    };
  }
  const pom = choice.pom;
  if (!pom || pom.spatial || pom.torsoSection) return;
  return evaluateShirtPom(fixture, pom, size);
}

export type MeasureCheck = {
  key: string;
  label: string;
  actual?: number;
  target?: number;
  gap?: ReturnType<typeof measurementGap>;
  fromReference?: number;
  step?: number;
  cut?: { outline: readonly ShirtPoint[]; points: readonly ShirtPoint[]; mm: number };
  issue?: string;
  selectable: boolean;
};

// Always compare the same cut ends or POM across a single grade run. A
// missing binding must not silently lengthen the path to the next anchor.
export function measurementChecks(
  model: PieceGrading,
  fixture: ShirtFixture,
  spec: ShirtMeasurementSpec,
  scene: GradeScene,
  readings: ReturnType<typeof gradeReadings>,
  choice: MeasureChoice,
  active: string,
): MeasureCheck[] {
  const run = gradeRun(scene.series, active);
  const pom = choice.pom;
  const ids = new Set(pom?.parts.flatMap(({ a, b }) => [a.pieceId, b.pieceId]));
  const rows: MeasureCheck[] = run.keys.map((key, i) => {
    const row: MeasureCheck = {
      key,
      label: key ? gridLabel(scene.sheet, key) : run.labels[i],
      selectable: !!key && scene.rows.has(key),
    };
    if (!row.selectable) return { ...row, issue: key ? 'NO CUT' : 'EMPTY' };
    try {
      if (pom?.spatial || pom?.torsoSection) return { ...row, issue: '3D CAPTURE' };
      if (choice.side && (model.stale.has(key) || model.stale.has(scene.sheet.base)))
        return { ...row, issue: 'CHECK POINTS', selectable: false };
      for (const id of ids) {
        if (id === scene.sheet.pieceId) continue;
        const sheet = gradeSheetFor(model.fixture, model.workspace, id);
        if (!samePosition(scene.sheet, sheet, key)) return { ...row, issue: 'CHECK HEIGHT' };
      }
      if (pom) row.target = measurementTarget(fixture, spec, pom, scene.series, key);
      const length = measureCut(fixture, scene, readings, choice, key);
      row.actual = length?.mm;
      if (choice.side && length)
        row.cut = {
          outline: scene.rows.get(key)!.ring.outline,
          points: length.segments[0].points,
          mm: length.mm,
        };
      if (row.actual === undefined)
        return { ...row, issue: choice.side ? 'CHECK ENDS' : 'NO PATH', selectable: !choice.side };
      if (row.target !== undefined) row.gap = measurementGap(row.actual, row.target, pom);
      return row;
    } catch {
      return { ...row, issue: 'NOT CHECKED', selectable: false };
    }
  });
  const ref = rows[run.zero]?.actual;
  if (run.zero >= 0)
    rows.forEach((row, i) => {
      if (row.issue || row.actual === undefined) return;
      if (ref !== undefined && !rows[run.zero].issue) row.fromReference = row.actual - ref;
      if (i === run.zero) return;
      const neighbor = i - Math.sign(i - run.zero);
      const previous = rows[neighbor];
      if (
        previous.issue ||
        previous.actual === undefined ||
        stepBreaks(scene.series)?.includes(rows[Math.max(i, neighbor)].key)
      )
        return;
      row.step = row.actual - previous.actual;
    });
  return rows;
}

export function measurementGap(actual: number, target: number, tolerance: Tolerance = {}) {
  if (
    !Number.isFinite(actual) ||
    !Number.isFinite(target) ||
    actual <= 0 ||
    target <= 0 ||
    target > 100000
  )
    throw Error('Check the length in mm.');
  const change = target - actual;
  const within =
    tolerance.lowerMm === undefined && tolerance.upperMm === undefined
      ? undefined
      : change <= (tolerance.lowerMm ?? 0) + 1e-5 && change >= -(tolerance.upperMm ?? 0) - 1e-5;
  return { change, within };
}

// The share is a contribution to the garment measurement. For mirrored
// pieces a 6 mm contribution may require only 3 mm per physical piece.
// Protected shares remain unallocated until the user changes the split.
export function splitMeasurement(
  change: number,
  rows: readonly { weight: number; factor: number; locked: boolean }[],
) {
  const total = rows.reduce((n, r) => n + r.weight, 0);
  if (
    !Number.isFinite(change) ||
    !Number.isFinite(total) ||
    total <= 0 ||
    rows.some((r) => r.weight < 0 || !Number.isFinite(r.factor) || r.factor <= 0)
  )
    throw Error('Check the shares and piece counts.');
  const pieces = rows.map((r) => {
    const contribution = r.locked ? 0 : change * (r.weight / total);
    return { contribution, perPiece: contribution / r.factor };
  });
  const remaining = change - pieces.reduce((n, p) => n + p.contribution, 0);
  return { pieces, remaining: Math.abs(remaining) < 1e-7 ? 0 : remaining };
}
