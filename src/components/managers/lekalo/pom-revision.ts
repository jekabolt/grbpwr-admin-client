import { sha256Hex } from 'lib/features/sha256';
import { readShirtProjectArchive } from './export-project';
import { gridLabel } from './grading/height-grid';
import type { GradeSheet } from './grading/document';
import type { ShirtPom } from './points-of-measure';

export function measurementLabels(sizes: readonly string[], sheets: readonly GradeSheet[] = []) {
  return sizes.map((key) => {
    const names = new Set(
      sheets.filter((sheet) => sheet.sizes.includes(key)).map((sheet) => gridLabel(sheet, key)),
    );
    return names.size === 1 ? [...names][0] : key;
  });
}

export async function readMeasurementRevision(file: File) {
  const { project, editable } = await readShirtProjectArchive(file);
  const rows = project.pointsOfMeasure ?? [];
  if (!rows.length) throw Error('This project has no saved garment measurements.');
  const sizes = [...new Set(rows.flatMap((r) => Object.keys(r.specMm ?? {})))];
  const labels = measurementLabels(sizes, editable.geometry.grading?.sheets);
  return {
    file: file.name,
    version: (await sha256Hex(file)).slice(0, 12),
    source: project.source.fileName,
    sample: project.measurementSpec?.sampleSize ?? project.size,
    rows,
    sizes,
    labels,
  };
}
export type MeasurementRevision = Awaited<ReturnType<typeof readMeasurementRevision>>;

type Snapshot = { rows: readonly ShirtPom[]; sizes: readonly string[]; labels: readonly string[] };
function targets(state: Snapshot, row?: ShirtPom) {
  const entries = new Map<string, number>();
  for (const [size, value] of Object.entries(row?.specMm ?? {})) {
    const label = state.labels[state.sizes.indexOf(size)] ?? size;
    if (entries.has(label)) throw Error('Ambiguous size ' + label + ' on ' + row?.code + '.');
    entries.set(label, value);
  }
  return entries;
}

// Compare only the saved targets. A geometry-derived reading or a 3D capture
// may have been taken in a different pose and must never become a target.
export function compareMeasurementRevision(before: Snapshot, working: Snapshot) {
  const archive = new Map(before.rows.map((r) => [r.code.toLowerCase(), r]));
  const live = new Map(working.rows.map((r) => [r.code.toLowerCase(), r]));
  const result = [];
  for (const key of new Set([...archive.keys(), ...live.keys()])) {
    const a = archive.get(key),
      b = live.get(key);
    const row = (b ?? a)!;
    const old = targets(before, a),
      now = targets(working, b);
    const changes = [...new Set([...old.keys(), ...now.keys()])].flatMap((size) => {
      const from = old.get(size),
        to = now.get(size);
      return from === to ? [] : [{ size, from, to }];
    });
    const details: string[] = [];
    if (a && b) {
      if (a.name !== b.name) details.push('Name · ' + a.name + ' → ' + b.name);
      if (!!a.excluded !== !!b.excluded) details.push(b.excluded ? 'Excluded' : 'Included');
      if (!!a.qc !== !!b.qc) details.push(b.qc ? 'QC on' : 'QC off');
      if (a.instructions !== b.instructions) details.push('Instructions changed');
      if (!!a.fullRound !== !!b.fullRound)
        details.push(b.fullRound ? 'Full round' : 'Measured path');
      if (JSON.stringify(a.grade) !== JSON.stringify(b.grade)) details.push('Grading rule changed');
      if (JSON.stringify([a.pin, a.parts]) !== JSON.stringify([b.pin, b.parts]))
        details.push('Measurement path changed');
      for (const field of ['lowerMm', 'upperMm'] as const) {
        if (a[field] !== b[field])
          details.push(
            (field === 'lowerMm' ? 'Tol −' : 'Tol +') +
              ' · ' +
              (a[field] ?? '—') +
              ' → ' +
              (b[field] ?? '—') +
              ' mm',
          );
      }
    }
    if (!a || !b || changes.length || details.length)
      result.push({
        code: row.code,
        name: row.name,
        status: !a ? 'NEW' : !b ? 'REMOVED' : 'CHANGED',
        changes,
        details,
      });
  }
  return result;
}
