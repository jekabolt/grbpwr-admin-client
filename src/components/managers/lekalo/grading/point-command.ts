import type { ShirtPoint } from '../fixture';
import { pointValues, previewGradeEdit, type PieceGrading } from './operations';
import {
  gradeReference,
  gradeTargets,
  gradeValue,
  type GradeAxis,
  type GradeMode,
  type GradeScope,
} from './rules';
import type { GradeStack } from './stack';
import { seriesOf } from './height-grid';

type PointCommand = {
  source?: string;
  transform: 'copy' | 'invert' | 'repeat';
  size: string;
  mode: GradeMode;
  axes: GradeAxis | 'xy';
  scope: GradeScope;
};

// All values are read from the same snapshot. In Step mode, reconstruct
// absolute offsets using the preceding *new* offset towards the base.
export function previewPointCommand(
  model: PieceGrading,
  point: string,
  command: PointCommand,
  stack?: GradeStack,
) {
  const { size, mode, axes, scope, transform, source } = command;
  const sheet = seriesOf(model);
  const targets = gradeTargets(sheet, size, scope);
  if (!targets.length) throw new Error('The base size is protected.');
  if (transform === 'copy' && (!source || source === point))
    throw new Error('Choose a different source point.');
  const current = pointValues(model, point);
  const from = transform === 'copy' ? pointValues(model, source!) : current;
  const step = transform === 'repeat' || mode === 'step';
  const ref = gradeReference(sheet, size, 'step');
  let prior = step ? current.get(ref) : { x: 0, y: 0 };
  if (!prior) throw new Error(ref ? 'Match the point for ' + ref : 'Missing adjacent grid cell.');
  const changes = new Map<string, readonly ShirtPoint[]>();
  let pieces: string[] = [];
  for (const key of targets) {
    const vector = gradeValue(
      sheet,
      from,
      transform === 'repeat' ? size : key,
      step ? 'step' : 'base',
    );
    if (!vector) throw new Error('Check the source value for ' + key);
    const k = transform === 'invert' ? -1 : 1;
    const value: ShirtPoint = { x: prior.x + k * vector.x, y: prior.y + k * vector.y };
    const row = previewGradeEdit(
      model,
      point,
      {
        size: key,
        scope: 'only',
        mode: 'base',
        value: axes === 'xy' ? value : { [axes]: value[axes] },
      },
      stack,
    );
    pieces = row.pieces;
    const updated = row.changes.get(key);
    if (updated) changes.set(key, updated);
    if (step) prior = value;
  }
  return { model, pointId: point, targets, pieces, changes };
}
