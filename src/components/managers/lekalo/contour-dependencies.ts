import { dist } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { markPath, patternMarkControls } from './pattern-marks';
import { evaluateShirtPom, evaluateShirtPomPin, type ShirtPom } from './points-of-measure';
import { shirtConstructionFeatures } from './sewing';
import { shownPrecisionCut } from './precision-pattern-preview';

export type MeasurementChange = {
  id: string;
  name: string;
  before: number;
  after: number;
  segments: NonNullable<ReturnType<typeof evaluateShirtPom>>['segments'];
};
export type Consequence = {
  pieceId: string;
  label: string;
  blocked?: boolean;
  measurement?: MeasurementChange;
  paths?: readonly (readonly ShirtPoint[])[];
};
const mm = (n: number) => Number(n.toFixed(2)) + ' mm';

// Compare resolved anchors, including indirect changes and construction-only edits.
// A pre-existing unresolved annotation must not prevent an unrelated correction.
export function contourDependencies(
  before: ShirtFixture,
  after: ShirtFixture,
  poms: readonly ShirtPom[] = [],
) {
  const effects: Consequence[] = [];
  const affected = new Set<string>();
  const old = new Map(before.pieces.map((p) => [p.pieceId, p]));
  const size = before.projection.sizeToken;
  for (const piece of after.pieces) {
    const id = piece.pieceId;
    const source = old.get(id);
    if (!source) continue;
    const a = shownPrecisionCut(before, source),
      b = shownPrecisionCut(after, piece);
    const from = shirtConstructionFeatures(before, id),
      to = shirtConstructionFeatures(after, id);
    const cuts = a.length !== b.length || a.some((p, i) => dist(p, b[i]!) > 1e-6);
    const allowance =
      JSON.stringify(before.allowanceProfiles?.get(id)) !==
      JSON.stringify(after.allowanceProfiles?.get(id));
    const changed =
      cuts ||
      allowance ||
      JSON.stringify(from?.seamAllowance?.sewing) !== JSON.stringify(to?.seamAllowance?.sewing) ||
      JSON.stringify(from?.notches) !== JSON.stringify(to?.notches);
    if (!changed) continue;
    affected.add(id);
    const note = (label: string, paths?: Consequence['paths']) =>
      effects.push({ pieceId: id, label, paths });
    if (allowance) {
      const profile = after.allowanceProfiles?.get(id);
      note(
        profile
          ? [
              'Allowance · ' + mm(profile.defaultMm),
              profile.edges.length ? profile.edges.length + ' custom edges' : '',
              profile.corners.length ? profile.corners.length + ' corners' : '',
            ]
              .filter(Boolean)
              .join(' · ')
          : 'Original allowance restored',
        b.length ? [[...b, b[0]!]] : undefined,
      );
    }
    if (cuts) {
      const holes =
        after.tableProjection.pieces
          .find((p) => p.pieceId === id)
          ?.contours.filter((c) => c.role === 'hole') ?? [];
      if (holes.length) note('Check cut-outs · ' + holes.length);
      if (after.authoredFinishes?.has(id) || after.authoredDartCuts?.has(id))
        note('Check finished cut');
    }
    const previous = from?.notches ?? [],
      current = to?.notches ?? [];
    const newMarks = current.filter(
      (n) => n.markId && !previous.some((p) => p.markId === n.markId),
    );
    const removed = previous.filter((n) => n.markId && !current.some((p) => p.markId === n.markId));
    const moved = current.filter((n, i) => {
      const old = n.markId ? previous.find((p) => p.markId === n.markId) : previous[i];
      return old && old.markId === n.markId && dist(n.at, old.at) > 0.01;
    });
    const describe = (list: typeof current, action: string) => {
      if (list.length)
        note(
          list.length + ' ' + (list.length === 1 ? 'notch' : 'notches') + ' ' + action,
          list.map((n) => [n.at]),
        );
    };
    describe(newMarks, 'added');
    describe(removed, 'removed');
    describe(moved, 'moved');
    const diff = current.length - previous.length - newMarks.length + removed.length;
    if (diff)
      note(
        Math.abs(diff) +
          ' imported ' +
          (Math.abs(diff) === 1 ? 'notch' : 'notches') +
          (diff > 0 ? ' added' : ' removed'),
      );
  }
  const prior = new Map(before.authoredPatternMarks?.map((m) => [m.id, m]));
  for (const mark of after.authoredPatternMarks ?? []) {
    const source = prior.get(mark.id);
    if (!source) continue;
    const pieceId = mark.pieceId;
    if (!affected.has(pieceId) && !mark.pointBindings?.length && source === mark) continue;
    if (mark.pointBindings?.length) {
      const oldBindings = patternMarkControls(before, source).results;
      if (
        patternMarkControls(after, mark).results.some(
          (r, i) => !r.geometry && oldBindings[i]?.geometry,
        )
      ) {
        effects.push({ pieceId, label: 'Lost ' + mark.mode + ' anchor', blocked: true });
        continue;
      }
    }
    const initial = markPath(before, source),
      now = markPath(after, mark);
    if (initial.length && !now.length)
      effects.push({ pieceId, label: 'Lost ' + mark.mode + ' reference', blocked: true });
    else if (
      mark.mode !== 'notch' &&
      (initial.length !== now.length || initial.some((p, i) => dist(p, now[i]!) > 0.01))
    )
      effects.push({
        pieceId,
        label: (mark.mode === 'line' ? 'Internal line' : mark.mode.replaceAll('-', ' ')) + ' moved',
        paths: [now],
      });
  }
  for (const pom of poms) {
    const pieceId = [pom.pin?.pieceId, ...pom.parts.map((p) => p.a.pieceId)].find(
      (id) => id && affected.has(id),
    );
    if (!pieceId) continue;
    const initial = evaluateShirtPom(before, pom, size),
      next = evaluateShirtPom(after, pom, size);
    if (
      (initial && !next) ||
      (pom.pin &&
        evaluateShirtPomPin(before, pom.pin, size) &&
        !evaluateShirtPomPin(after, pom.pin, size))
    )
      effects.push({ pieceId, label: pom.name + ' · check the endpoints. Reduce the change or move the measurement first.', blocked: true });
    else if (initial && next && Math.abs(next.mm - initial.mm) > 0.01)
      effects.push({
        pieceId,
        label: pom.name,
        measurement: {
          id: pom.id,
          name: pom.name,
          before: initial.mm,
          after: next.mm,
          segments: next.segments,
        },
      });
  }
  return effects;
}
