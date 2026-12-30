import { compoundMove } from './compound';
import { gradeRun, seriesOf, samePosition } from './height-grid';
import {
  pointValues,
  readPieceGrading,
  type GradeEditPreview,
  type PieceGrading,
} from './operations';
import {
  gradeNumber,
  gradeReference,
  gradeValue,
  type GradeAxis,
  type GradeMode,
  type GradeSeries,
} from './rules';
import type { GradeStack } from './stack';

export type GradeCell = { size: string; axis: GradeAxis };
export const batchOperations = [
  'set',
  'add',
  'subtract',
  'multiply',
  'divide',
  'invert',
  'fill',
  'copy X',
  'copy Y',
  'copy point',
  'paste',
] as const;
export type BatchOperation = (typeof batchOperations)[number];
export type Batch = {
  points: string[];
  cells: GradeCell[];
  operation: BatchOperation;
  unit: 'mm' | 'cm' | 'in';
  text: string;
  mode: GradeMode;
  source?: string;
  sourcePiece?: string;
  reflect?: GradeAxis;
  transpose?: boolean;
  across?: ReadonlyMap<string, readonly string[]>;
};
export function sameCell(a: GradeCell, b: GradeCell) {
  return a.size === b.size && a.axis === b.axis;
}
export function cellRange(sheet: GradeSeries, start: GradeCell, end: GradeCell) {
  const keys = gradeRun(sheet, start.size).keys;
  const a = keys.indexOf(start.size),
    b = keys.indexOf(end.size);
  if (a < 0 || b < 0) return [];
  const sizes = keys.slice(Math.min(a, b), Math.max(a, b) + 1);
  const axes: GradeAxis[] = start.axis === end.axis ? [start.axis] : [start.axis, end.axis];
  return (a > b ? sizes.reverse() : sizes)
    .filter((size) => size && size !== sheet.base)
    .flatMap((size) => axes.map((axis) => ({ size, axis })));
}

function numeric(text: string, unit: Batch['unit']) {
  const n = gradeNumber(text);
  if (n === undefined) throw new Error('Enter a number. Use a period or decimal comma.');
  return n * { mm: 1, cm: 10, in: 25.4 }[unit];
}

// Clipboard positions include the base. A blank is an explicit skip, so
// a missing row can never shift every subsequent size by one.
export function pastedCells(sheet: GradeSeries, batch: Batch) {
  const start = batch.cells[0];
  if (!start) throw new Error('Choose a starting cell.');
  const keys = gradeRun(sheet, start.size).keys;
  const offset = keys.indexOf(start.size);
  if (offset < 0) throw Error('Choose a starting cell in this row.');
  const rows = batch.text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
  if (rows.length > Math.max(2, keys.length) || batch.text.length > 65536)
    throw new Error('Too many rows.');
  return rows.flatMap((line, r) =>
    line.split('\t').flatMap((raw, c) => {
      if (!raw.trim()) return [];
      const size = keys[offset + (batch.transpose ? c : r)];
      const axis = (['x', 'y'] as const)[(start.axis === 'y' ? 1 : 0) + (batch.transpose ? r : c)];
      if (!size || !axis) throw new Error('Paste exceeds the size or axis range.');
      const value = numeric(raw, batch.unit);
      if (size === sheet.base) {
        if (value === 0) return [];
        throw new Error('Leave the base row blank or zero.');
      }
      return [{ size, axis, value }];
    }),
  );
}

export function previewBatch(
  model: PieceGrading,
  batch: Batch,
  stack?: GradeStack,
  axisLock: 'xy' | GradeAxis = 'xy',
): GradeEditPreview {
  const pasted = batch.operation === 'paste' ? pastedCells(seriesOf(model), batch) : undefined;
  const primary = previewPieceBatch(model, batch, pasted, stack, axisLock);
  const claimed = new Set(primary.pieces);
  const others: GradeEditPreview[] = [];
  for (const [id, points] of batch.across ?? []) {
    const name = model.fixture.pieceDisplayNames.get(id) ?? id;
    try {
      if (claimed.has(id)) throw new Error('Already included. Choose one side of a linked pair.');
      const other = readPieceGrading(model.fixture, model.workspace, id);
      other.gridAxis = model.gridAxis;
      if (primary.targets.some((key) => !samePosition(model.sheet, other.sheet, key)))
        throw Error('Match the size and height grid first.');
      if (other.sheet.constant) throw new Error('Fixed piece. Detach it to edit sizes.');
      // Map the first sheet's clipboard by size names, never by row number.
      // A step must still mean the same interval on each construction.
      if (batch.mode === 'step')
        for (const size of primary.targets) {
          const from = gradeReference(seriesOf(model), size, 'step');
          if (
            !other.sheet.sizes.includes(size) ||
            gradeReference(seriesOf(other), size, 'step') !== from ||
            !samePosition(model.sheet, other.sheet, from)
          )
            throw new Error('Missing matching step ' + from + ' → ' + size + '.');
        }
      const child = previewPieceBatch(
        other,
        { ...batch, sourcePiece: batch.sourcePiece ?? model.sheet.pieceId, points: [...points] },
        pasted,
        undefined,
        axisLock,
      );
      for (const key of child.pieces) {
        if (claimed.has(key)) throw new Error('Already included through a linked pair.');
        claimed.add(key);
      }
      others.push(child);
    } catch (error) {
      throw new Error(name + ' · ' + (error instanceof Error ? error.message : String(error)));
    }
  }
  if (!primary.changes.size && !others.some((edit) => edit.changes.size))
    throw new Error('Values already match.');
  return others.length ? { ...primary, others } : primary;
}

function previewPieceBatch(
  model: PieceGrading,
  batch: Batch,
  pasted: ReturnType<typeof pastedCells> | undefined,
  stack: GradeStack | undefined,
  axisLock: 'xy' | GradeAxis,
): GradeEditPreview {
  const sheet = seriesOf(model);
  const { mode, points, cells, operation, text, unit } = batch;
  const selected = pasted ?? cells;
  if (!selected.length || !points.length) throw new Error('Select points and cells first.');
  const axes = new Map<string, Set<GradeAxis>>();
  for (const { size, axis } of selected) {
    if (!sheet.sizes.includes(size) || size === sheet.base)
      throw new Error('Choose a non-base size.');
    if (axisLock !== 'xy' && axisLock !== axis)
      throw new Error('Unlock the ' + axis.toUpperCase() + ' axis first.');
    if (!axes.has(size)) axes.set(size, new Set());
    axes.get(size)!.add(axis);
  }
  const { keys, zero: base } = gradeRun(sheet, selected[0].size);
  const targets = keys.filter((s) => axes.has(s));
  if (targets.length !== axes.size) throw Error('Select one size or height row at a time.');
  const order = [...targets].sort(
    (a, b) => Math.abs(keys.indexOf(a) - base) - Math.abs(keys.indexOf(b) - base),
  );
  const movement = compoundMove(model, points[0], targets, stack);
  let source: ReturnType<typeof pointValues> | undefined;
  if (operation === 'copy point') {
    if (!batch.source) throw new Error('Choose a source point.');
    const from =
      batch.sourcePiece && batch.sourcePiece !== sheet.pieceId
        ? readPieceGrading(model.fixture, model.workspace, batch.sourcePiece)
        : model;
    for (const size of targets) {
      const ref = gradeReference(sheet, size, mode);
      if (
        !from.sheet.sizes.includes(size) ||
        !samePosition(sheet, from.sheet, size) ||
        !samePosition(sheet, from.sheet, ref) ||
        !from.sheet.sizes.includes(ref) ||
        from.stale.has(size) ||
        from.stale.has(ref) ||
        from.stale.has(sheet.base) ||
        from.stale.has(from.sheet.base)
      )
        throw new Error('Review source sizes ' + ref + ' and ' + size + '.');
    }
    // Measure against the destination's reference size even if the source
    // has another grading zero, order or intermediate sizes.
    const raw = pointValues(from, batch.source);
    const origin = raw.get(sheet.base);
    if (!origin) throw new Error('Match the source point on ' + sheet.base + '.');
    source = new Map([...raw].map(([size, p]) => [size, { x: p.x - origin.x, y: p.y - origin.y }]));
    for (const size of targets) {
      const ref = gradeReference(sheet, size, mode);
      if (!source.has(size) || !source.has(ref))
        throw new Error('Match the source point on ' + ref + ' and ' + size + '.');
    }
  }
  for (const id of new Set(points)) {
    const original = pointValues(model, id);
    const next = new Map(original);
    function read(cell: GradeCell, values = original) {
      const n = gradeValue(sheet, values, cell.size, mode)?.[cell.axis];
      if (n === undefined) throw new Error('Match point for ' + cell.size + ' and its reference.');
      return n;
    }
    function calculate(cell: GradeCell) {
      const old = read(cell);
      switch (operation) {
        case 'paste':
          return pasted!.find((c) => sameCell(c, cell))!.value;
        case 'set':
          return numeric(text, unit);
        case 'add':
          return old + numeric(text, unit);
        case 'subtract':
          return old - numeric(text, unit);
        case 'multiply':
          return old * numeric(text, 'mm');
        case 'divide': {
          const factor = numeric(text, 'mm');
          if (!factor) throw new Error('Cannot divide by zero.');
          return old / factor;
        }
        case 'invert':
          return -old;
        case 'fill':
          return read(cells[0]);
        case 'copy X':
          return read({ ...cell, axis: 'x' });
        case 'copy Y':
          return read({ ...cell, axis: 'y' });
        case 'copy point':
          return (batch.reflect && batch.reflect !== cell.axis ? -1 : 1) * read(cell, source);
      }
    }
    // Step inputs are evaluated against the snapshot, then integrated from
    // the base on each side. Unselected coordinates stay physically fixed.
    for (const size of order) {
      const ref = gradeReference(sheet, size, mode);
      if (model.stale.has(ref)) throw new Error('Check reference bindings for ' + ref + '.');
      const value = { ...original.get(size)! };
      for (const axis of axes.get(size)!) {
        const n = calculate({ size, axis });
        value[axis] = n + next.get(ref)![axis];
      }
      next.set(size, value);
      movement.set(id, size, value);
    }
  }
  return movement.finish();
}
