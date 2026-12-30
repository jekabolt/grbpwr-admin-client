import { dist, pathOf, project } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint } from '../fixture';
import {
  canLinkPatternMark,
  markPath,
  patternMarkControls,
  patternReferences,
} from '../pattern-marks';
import { shirtConstructionFeatures } from '../sewing';
import type { HintLine } from './line-hints';

export type DrawingReading = HintLine & {
  id: string;
  name: string;
  piece: string;
  free: boolean;
  previous: readonly ShirtPoint[];
  links: ReturnType<typeof patternMarkControls>['results'];
};

// Screen-space distances keep the target usable as the paper zooms.
// Only offer lines near the closest one, never every mark inside the hit box.
export function drawingCandidates(
  lines: readonly DrawingReading[],
  point: ShirtPoint,
  unit: number,
  radius: number,
) {
  const hits = lines
    .flatMap((line) => {
      const path = pathOf(line.points, !!line.ring);
      if (!path) return [];
      const distance = project(path, point).d / unit;
      return distance <= radius ? [{ distance, line }] : [];
    })
    .sort((a, b) => a.distance - b.distance);
  const tolerance = radius >= 14 ? 5 : 2;
  return hits.filter((hit) => hit.distance - hits[0].distance < tolerance).map((hit) => hit.line);
}

// Keep the measurement on the visible line. Report a displacement only for
// a rigid translation, never for a contour whose controls moved differently.
export function offsetReadings(before: ShirtFixture, after: ShirtFixture, id: string) {
  const lines: DrawingReading[] = [];
  const visible = shirtConstructionFeatures(after, id)?.internal;
  if (!visible?.length) return lines;
  const prior = new Map(
    before.authoredPatternMarks?.filter((m) => m.pieceId === id).map((m) => [m.id, m]),
  );
  for (const mark of after.authoredPatternMarks ?? []) {
    if (mark.pieceId !== id || !canLinkPatternMark(mark) || mark.mode === 'drill') continue;
    const old = prior.get(mark.id);
    if (!old) continue;
    const a = markPath(before, old),
      b = markPath(after, mark);
    if (a.length !== b.length || b.length < 2) continue;
    const feature = visible.find(
      (m) =>
        m.pts.length + Number(m.closed) === b.length && m.pts.every((p, i) => dist(p, b[i]) < 1e-6),
    );
    if (!feature) continue;
    const dx = b[0].x - a[0].x,
      dy = b[0].y - a[0].y;
    const delta = Math.hypot(dx, dy);
    const rigid = b.every((p, i) => Math.hypot(p.x - a[i].x - dx, p.y - a[i].y - dy) < 1e-6);
    const name =
      mark.text?.trim() ||
      (mark.stitchMm ? 'Topstitch' : feature.closed ? 'Internal shape' : 'Internal line');
    const links = patternMarkControls(after, mark).results;
    const hint: DrawingReading = {
      id: mark.id,
      name,
      piece: id,
      free: patternReferences(mark).length === 0,
      previous: a,
      links,
      label: feature.closed ? name + ' · edge' : name,
      points: feature.pts,
      ring: feature.closed,
      priority: 2,
    };
    if (before !== after) hint.change = !rigid ? 'Reshaped' : delta < 0.005 ? 'Unchanged' : delta;
    const ref = links[0]?.binding.reference;
    if (links.length === 1 && links[0].geometry?.level) {
      const { offsetMm, level } = links[0].binding;
      const drop = level!.dropMm;
      hint.stroke = {
        label:
          Math.abs(Number(offsetMm.toFixed(2))) +
          ' mm ' +
          (offsetMm < 0 ? 'left' : 'right') +
          ' · ' +
          (drop < 0 ? 'Up' : 'Down'),
        lengthMm: Math.abs(drop),
      };
    } else if (
      ref?.kind === 'boundary' &&
      links.every(
        ({ binding, geometry }) =>
          geometry &&
          !binding.level &&
          binding.reference.kind === 'boundary' &&
          binding.reference.role === ref.role &&
          binding.reference.from === ref.from &&
          binding.reference.to === ref.to &&
          binding.offsetMm === links[0].binding.offsetMm,
      )
    ) {
      const base = ref.role === 'sewing-boundary' ? 'stitching' : 'cut';
      hint.stroke = {
        label:
          (links.length === 1
            ? 'Anchor from '
            : mark.mode === 'line'
              ? 'Ends from '
              : 'Points from ') + base,
        lengthMm: Math.abs(links[0].binding.offsetMm),
      };
    }
    lines.push(hint);
  }
  return lines;
}
