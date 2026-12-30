import { readDxf, segmentDxf } from 'lib/pattern-import/adapters/dxf';
import { rankSizes } from 'lib/pattern-import/adapters/dxf/segment';
import { matchLineCorners } from 'lib/pattern-import/adapters/rul/correspond';
import { CONTOUR_CORNER_THRESHOLDS } from 'lib/fusing-dxf/zone-grade';
import { bboxOf, dist } from 'lib/grade-map/geom';
import type { ShirtPoint } from '../fixture';
import { assertPatternOutline } from '../workspace-pieces';
import type { PieceGrading } from './operations';
import { fitRevision } from './revision-fit';
import { matchRuleRing } from './rul';

export type Pair = [number, number];
export type DxfCut = {
  identity: string;
  block: string;
  token: string;
  points: readonly ShirtPoint[];
  size: string;
  use: boolean;
  pairs?: Pair[];
  marks?: string[];
};
export type DxfBatch = {
  file: string;
  digest: string;
  units: string;
  originalScale: number;
  scale?: number;
  position: 'base' | 'drawn' | 'shift' | '';
  x: string;
  y: string;
  cuts: DxfCut[];
};
export type ContourSet = { files: DxfBatch[]; order: string[] };

export async function readContourFiles(model: PieceGrading, files: File[]): Promise<ContourSet> {
  return assignContourSources(model, await readCutSources(files));
}
export async function readCutSources(files: File[]) {
  const parsed = [];
  if (!files.length || files.some((f) => !f.name.toLowerCase().endsWith('.dxf')))
    throw new Error('Choose one or more DXF files.');
  for (const file of files) {
    const read = await readDxf(
      { id: 'grade-' + parsed.length, name: file.name, bytes: await file.arrayBuffer() },
      { sagittaMm: 0.05, keepFills: true },
    );
    const { units } = read.meta;
    const { pieces } = segmentDxf(read);
    parsed.push({ file, units, pieces, digest: read.doc.file.sha256 });
  }
  return parsed;
}
export function assignContourSources(
  model: PieceGrading,
  parsed: Awaited<ReturnType<typeof readCutSources>>,
): ContourSet {
  const sources: DxfBatch[] = [];
  const series = [...model.sheet.sizes];
  for (const { file, units, pieces, digest } of parsed) {
    const prior = model.sheet.rows.filter(
      (r) => r.revision?.registration && r.revision.digest === digest,
    );
    const registration = prior[0]?.revision?.registration;
    const remembered =
      registration &&
      prior.every(({ revision }) => {
        const r = revision?.registration;
        return (
          r?.mmPerUnit === registration.mmPerUnit && dist(r.offset, registration.offset) < 1e-6
        );
      })
        ? registration
        : undefined;
    const cuts = pieces.flatMap(
      ({ identity, block, size, cut, seam, grain, notches, drills, roles }): DxfCut[] => {
        if (!cut || cut.pts.length < 3) return [];
        const matched = prior.filter(
          (r) =>
            r.revision?.registration?.block === block &&
            r.revision.registration.size === (size ?? ''),
        );
        const priorSize = matched.length === 1 ? matched[0].size : undefined;
        const use =
          !!priorSize ||
          (identity === model.sheet.pieceId && (!prior.length || size === model.sheet.base));
        const target =
          priorSize ?? model.sheet.rows.find((r) => r.sourceSize === size)?.size ?? size ?? '';
        if (use && target && !series.includes(target)) series.push(target);
        const marks = [];
        if (seam) marks.push('sewing line');
        if (notches.length)
          marks.push(notches.length === 1 ? '1 notch' : notches.length + ' notches');
        if (drills.length) marks.push(drills.length === 1 ? '1 drill' : drills.length + ' drills');
        if (grain) marks.push('grain');
        if (Object.values(roles).includes('internal')) marks.push('internal lines');
        return [{ identity, block, token: size ?? '', points: cut.pts, use, size: target, marks }];
      },
    );
    if (!cuts.length) throw new Error(file.name + ' · No closed cuts found.');
    sources.push({
      file: file.name,
      digest: digest,
      originalScale: units.mmPerUnit,
      units: units.evidence,
      scale:
        remembered?.mmPerUnit ??
        (units.source === 'insunits' || units.source === 'units-text'
          ? units.mmPerUnit
          : undefined),
      position: remembered
        ? 'shift'
        : cuts.some((c) => c.use && c.size === model.sheet.base)
          ? 'base'
          : '',
      x: String(remembered?.offset.x ?? 0),
      y: String(remembered?.offset.y ?? 0),
      cuts,
    });
  }
  const ranked = rankSizes(series);
  const known = ranked.filter((s) => model.sheet.sizes.includes(s));
  return {
    files: sources,
    order: known.every((s, i) => s === model.sheet.sizes[i]) ? ranked : series,
  };
}

export function cornerPairs(left: readonly ShirtPoint[], right: readonly ShirtPoint[]): Pair[] {
  const match = matchLineCorners([[...left], [...right]], true, CONTOUR_CORNER_THRESHOLDS);
  if (!match.ok || match.corners[0].length < 3) return [];
  const a = new Map(left.map((p, i) => [p, i])),
    b = new Map(right.map((p, i) => [p, i]));
  return match.corners[0].map((i, k) => [
    a.get(match.lines[0][i])!,
    b.get(match.lines[1][match.corners[1][k]])!,
  ]);
}
export function localReference(model: PieceGrading, size: string) {
  const row = model.sheet.rows.find((r) => r.size === size);
  return (
    row?.revision?.outline ??
    row?.original ??
    model.rings.get(size)?.outline ??
    model.rings.get(model.sheet.base)!.outline
  );
}
export function scaledPoints(file: DxfBatch, cut: DxfCut) {
  if (!file.scale || !Number.isFinite(file.scale) || file.scale < 0)
    throw new Error(file.file + ' · Confirm the drawing units.');
  const factor = file.scale / file.originalScale;
  return cut.points.map((p) => ({ x: p.x * factor, y: p.y * factor }));
}

function verifyBase(base: readonly ShirtPoint[], aligned: ShirtPoint[], manual?: Pair[]) {
  const map = matchRuleRing(base, aligned);
  if (
    map &&
    base.length === aligned.length &&
    base.every((p, i) => dist(p, aligned[map[i]]) < 1e-5)
  )
    return;
  const fit = fitRevision(base, aligned, manual ?? cornerPairs(base, aligned));
  if (!fit || fit.mm > 1e-5 || fit.outline.some((p, i) => dist(p, base[i]) > 1e-5))
    throw new Error('The base does not match the project. Check units, position and piece.');
}

export function registeredCuts(model: PieceGrading, set: ContourSet) {
  const { base } = model.sheet;
  const sample = model.rings.get(base)!.outline;
  const seen = new Set<string>();
  const names = new Set<string>();
  return set.files.flatMap((file) => {
    const chosen = file.cuts.filter((c) => c.use);
    if (!chosen.length) return [];
    if (names.has(file.file.toLowerCase()))
      throw new Error(
        'Repeated file name · ' + file.file + '. Select one source or rename the file.',
      );
    names.add(file.file.toLowerCase());
    const ref = chosen.find((c) => c.size === base);
    let offset = { x: 0, y: 0 };
    if (file.position === 'base' && ref) {
      const a = bboxOf(sample),
        b = bboxOf(scaledPoints(file, ref));
      offset = { x: a.minX - b.minX, y: a.minY - b.minY };
    } else if (file.position === 'shift') {
      if (![file.x, file.y].every((n) => /^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(n.trim())))
        throw new Error(file.file + ' · Enter the file offset in mm.');
      offset = { x: Number(file.x.replace(',', '.')), y: Number(file.y.replace(',', '.')) };
    } else if (file.position !== 'drawn')
      throw new Error(file.file + ' · Confirm file position or include the base.');
    return chosen.flatMap((cut) => {
      const size = cut.size;
      if (
        !size ||
        (!model.sheet.sizes.includes(size) &&
          (!/^[A-Za-z0-9_-]{1,16}$/.test(size) || size === '__proto__'))
      )
        throw new Error('Check the size for ' + cut.block + '.');
      if (seen.has(size))
        throw new Error('Two cuts assigned to ' + size + '. Select one source per size.');
      seen.add(size);
      const points = scaledPoints(file, cut).map((p) => ({ x: p.x + offset.x, y: p.y + offset.y }));
      assertPatternOutline(points, points);
      if (size === base) {
        verifyBase(sample, points, cut.pairs);
        return [];
      }
      return [{ file, cut, size, offset, points }];
    });
  });
}
