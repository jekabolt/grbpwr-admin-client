import type { PieceSizeSpec } from 'lib/pattern-import/types';
import { polylineLength } from 'lib/pattern-import/write/geom';
import type { GradeArtwork, ShirtPoint } from '../fixture';
import { outlineDistance } from './outline-distance';
import { checkConstruction } from './exchange-check';

type Path = readonly ShirtPoint[];
export type OutlineCheck = {
  piece: string;
  size: string;
  name: string;
  cut: { project: Path; file?: Path; distance?: ReturnType<typeof outlineDistance> };
  sewing?: { project?: Path; file?: Path; distance?: ReturnType<typeof outlineDistance> };
  artwork?: GradeArtwork;
  issues: string[];
};
export class OutlineMismatch extends Error {
  constructor(
    message: string,
    readonly outlines: OutlineCheck[],
  ) {
    super(message);
  }
}
export function inspectOutlines(
  piece: string,
  name: string,
  size: PieceSizeSpec,
  offset: { dx: number; dy: number },
  file: Path | undefined,
  art: GradeArtwork | undefined,
  mode: 'cuts' | 'marks' | 'rules',
) {
  const place = (p: ShirtPoint) => ({ x: p.x + offset.dx, y: p.y + offset.dy });
  const project = size.cut.map(place);
  const distance =
    file?.length && file.length >= 3
      ? outlineDistance(project, file, mode === 'rules' ? 0.1 : 0.001)
      : undefined;
  const row: OutlineCheck = {
    piece,
    size: size.sizeToken,
    name,
    cut: { project, file, distance },
    artwork: mode === 'cuts' ? undefined : art,
    issues: [],
  };
  if (!distance) row.issues.push('missing cut');
  else if (!distance.within) row.issues.push('cut · ' + distance.max.toFixed(4) + ' mm');
  if (mode === 'cuts') return row;
  const expected = size.seam?.map(place);
  const actual = art?.sewing;
  const seam =
    expected && actual && actual.length >= 3 ? outlineDistance(expected, actual, 0.05) : undefined;
  row.sewing = { project: expected, file: actual, distance: seam };
  if (expected && !seam) row.issues.push('missing sewing line');
  else if (!expected && actual?.length) row.issues.push('unexpected sewing line');
  else if (seam && !seam.within) row.issues.push('sewing line · ' + seam.max.toFixed(4) + ' mm');
  if (seam && Math.abs(polylineLength(expected!, true) - polylineLength(actual!, true)) > 0.05)
    row.issues.push('sewing length');
  row.issues.push(...checkConstruction(size, offset, art));
  return row;
}
