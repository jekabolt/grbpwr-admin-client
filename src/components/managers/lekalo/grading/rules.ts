import type { ShirtPoint } from '../fixture';
import { gradeRun, type GridAxis, type HeightGrid } from './height-grid';

export type GradeSeries = Readonly<{
  base: string;
  sizes: readonly string[];
  locked: readonly string[];
  breaksBefore?: readonly string[];
  heightBreaksBefore?: readonly string[];
  heightGrid?: HeightGrid;
  gridAxis?: GridAxis;
}>;
export type GradeAxis = 'x' | 'y';
export type GradeMode = 'base' | 'step';
export type GradeScope = 'only' | 'outward';
export type GradeValues = ReadonlyMap<string, ShirtPoint>;

export function gradeNumber(input: string): number | undefined {
  const text = input.trim().replace('−', '-').replace(',', '.');
  if (!/^[+-]?(?:[0-9]+(?:[.][0-9]+)?|[.][0-9]+)$/.test(text)) return;
  const n = Number(text);
  return Number.isFinite(n) ? n : undefined;
}

function indices(series: GradeSeries, size: string) {
  const { keys: sizes, zero } = gradeRun(series, size);
  const i = sizes.indexOf(size);
  if (zero < 0 || i < 0 || !size || new Set(series.sizes).size !== series.sizes.length)
    throw new Error('Check the size order and base.');
  return { zero, i, sizes };
}

export function gradeReference(series: GradeSeries, size: string, mode: GradeMode) {
  const { zero, i, sizes } = indices(series, size);
  if (mode === 'base' || size === series.base) return series.base;
  return i === zero ? '' : sizes[i - Math.sign(i - zero)];
}

export function stepBreaks(series: GradeSeries) {
  return series.gridAxis === 'height' && series.heightGrid
    ? series.heightBreaksBefore
    : series.breaksBefore;
}

export function gradeTargets(series: GradeSeries, size: string, scope: GradeScope) {
  const { zero, i, sizes } = indices(series, size);
  if (size === series.base) return [];
  if (scope === 'only' || i === zero) return [size];
  const targets = [size];
  const direction = Math.sign(i - zero);
  for (let j = i + direction; j >= 0 && j < sizes.length; j += direction) {
    // Breaks refer to a gap in list order even after the base changes.
    const right = sizes[direction > 0 ? j : j + 1];
    if (!sizes[j] || stepBreaks(series)?.includes(right)) break;
    targets.push(sizes[j]);
  }
  return targets;
}

const origin: ShirtPoint = { x: 0, y: 0 };

export function gradeValue(
  series: GradeSeries,
  values: GradeValues,
  size: string,
  mode: GradeMode,
): ShirtPoint | undefined {
  const from = gradeReference(series, size, mode);
  if (size === series.base) return origin;
  if (!from) return;
  const value = values.get(size),
    ref = from === series.base ? origin : values.get(from);
  if (!value || !ref) return;
  return { x: value.x - ref.x, y: value.y - ref.y };
}

export type GradeEdit = Readonly<{
  size: string;
  mode: GradeMode;
  scope: GradeScope;
  value: Partial<ShirtPoint>;
}>;

// All inputs (step, absolute, drag, nudge) use this one preflight. Visibility
// is deliberately absent. A partial application would corrupt later steps.
export function proposeGrade(series: GradeSeries, values: GradeValues, edit: GradeEdit) {
  const { size, mode, scope, value } = edit;
  const targets = gradeTargets(series, size, scope);
  if (!targets.length) throw new Error('The base size is protected.');
  const locked = targets.filter((t) => series.locked.includes(t));
  if (locked.length) throw new Error('Locked sizes: ' + locked.join(', '));
  const missing = targets.filter((t) => !values.has(t));
  if (missing.length) throw new Error('Match the point for ' + missing.join(', '));
  const previous = gradeValue(series, values, size, mode);
  if (!previous)
    throw new Error(
      'Missing reference size: ' +
        (gradeReference(series, size, mode) || 'check the adjacent grid cell'),
    );
  if (value.x === undefined && value.y === undefined) throw new Error('Enter X or Y.');
  const delta = {
    x: value.x === undefined ? 0 : value.x - previous.x,
    y: value.y === undefined ? 0 : value.y - previous.y,
  };
  const next = new Map(values);
  for (const key of targets) {
    const p = values.get(key)!;
    const x = p.x + delta.x,
      y = p.y + delta.y;
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Enter a finite displacement.');
    next.set(key, { x, y });
  }
  return { targets, delta, next };
}
