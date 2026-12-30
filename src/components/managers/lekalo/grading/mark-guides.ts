import type { GradeArtwork, ShirtPoint, ShirtFixture } from '../fixture';
import { resolveAtHeight } from '../point-line-binding';
import { canOrientLine, patternMarkControls } from '../pattern-marks';
import { dist } from 'lib/grade-map/geom';
import type { GradeScene } from './view';
import type { MarkRule } from './document';
import { gradeFrontLabels } from './front-landmarks';
import { frontRulerOrigins } from './front-ruler';
import { outlineRuns } from './hint-runs';

export type MarkGuides = Extract<MarkRule['placement'], { mode: 'guides' }>;

export function drawingId(feature: unknown) {
  if (
    feature &&
    typeof feature === 'object' &&
    'authoredMarkId' in feature &&
    typeof feature.authoredMarkId === 'string'
  )
    return feature.authoredMarkId;
}

// Native DXF lines precede the added drawings. Their number and order can
// differ by size, so a rendered slot is never a source selection.
export function followDrawing(
  scene: GradeScene,
  fixture: ShirtFixture,
  artwork: ReadonlyMap<string, GradeArtwork>,
  review: ReadonlyMap<MarkRule, { at: ShirtPoint; linePoints?: readonly ShirtPoint[] }> | undefined,
  size: string,
  id: string,
) {
  const source = scene.sheet.projectSize ?? scene.sheet.base;
  const lines = artwork.get(source)?.features?.internal ?? [];
  const index = lines.findIndex((line) => drawingId(line) === id);
  const line = lines[index];
  if (!line?.pts[0] || lines.some((l, i) => i !== index && drawingId(l) === id)) return;
  const binding = line.closed ? inheritedGuides(scene, fixture, id, line.pts[0]) : undefined;
  // The ruler may display the path in reverse. Always take the anchor
  // from the original segment, never from the ruler or its bounding box.
  let end: number | undefined;
  if (!line.closed && line.pts.length === 2) {
    const matches = fixture.authoredPatternMarks?.filter(
      (m) => m.id === id && m.pieceId === scene.sheet.pieceId,
    );
    const m = matches?.length === 1 && matches[0];
    if (!m || !canOrientLine(m) || m.pointBindings?.length !== 1) return;
    const { points, results } = patternMarkControls(fixture, m);
    if (
      !results[0]?.geometry ||
      !results[0].binding.direction ||
      points.length !== 2 ||
      points.some((p, i) => dist(p, line.pts[i]!) > 1e-6)
    )
      return;
    end = results[0].binding.index;
  }
  if (!binding && end === undefined) return;
  const trace = (points: readonly ShirtPoint[]) => (line.closed ? [...points, points[0]!] : points);
  const item = {
    id,
    index,
    name: line.label || (line.closed ? 'Internal shape' : 'Internal line'),
    sourceAt: line.pts[end ?? 0]!,
    sourcePath: trace(line.pts),
    path: undefined,
    guides: undefined,
    at: undefined,
  };
  if (size === source) {
    const guides = binding && guidePosition(scene, size, binding);
    return {
      ...item,
      guides,
      path: item.sourcePath,
      at: guides?.at ?? item.sourceAt,
      status: 'source' as const,
    };
  }
  const rules = scene.sheet.marks?.filter(
    (m) => m.kind === 'internal' && m.size === size && m.from.index === index,
  );
  if (!rules?.length) return { ...item, status: 'missing' as const };
  const [rule] = rules;
  const result = review?.get(rule);
  if (rules.length !== 1 || !result) return { ...item, status: 'invalid' as const };
  if (end !== undefined) {
    if (result.linePoints?.length !== 2) return { ...item, status: 'invalid' as const };
    return {
      ...item,
      path: result.linePoints,
      at: result.linePoints[end]!,
      status: 'graded' as const,
    };
  }
  const guides =
    rule.placement.mode === 'guides' ? guidePosition(scene, size, rule.placement) : undefined;
  return {
    ...item,
    guides,
    path: result.linePoints?.length ? trace(result.linePoints) : undefined,
    at: result.at,
    status: 'graded' as const,
  };
}

// Only inherit a measured corner if both edges can be identified on the
// working cut. A coincident point alone is not proof of a link.
export function inheritedGuides(
  scene: GradeScene,
  fixture: ShirtFixture,
  id: string,
  at: ShirtPoint,
) {
  const mark = fixture.authoredPatternMarks?.find(
    (m) => m.id === id && m.pieceId === scene.sheet.pieceId,
  );
  const link = mark?.pointBindings?.[0];
  if (!link?.translate || link.index !== 0 || !link.level) return;
  const { reference, level } = link;
  if (
    reference.kind !== 'boundary' ||
    reference.role !== 'cut-boundary' ||
    level.reference.kind !== 'boundary' ||
    level.reference.role !== 'cut-boundary'
  )
    return;
  const ids = scene.rows.get(scene.sheet.projectSize ?? scene.sheet.base)?.ring.bindings;
  if (!ids) return;
  const shoulder = level.end ? level.reference.to : level.reference.from;
  const front = [reference.from, reference.to];
  for (const origin of ['neck', 'tip'] as const) {
    let rule;
    try {
      rule = frontGuideRule(scene, at, origin);
    } catch {
      return;
    }
    if (
      rule &&
      ids.get(rule.shoulder) === shoulder &&
      front.includes(ids.get(rule.start) ?? '') &&
      front.includes(ids.get(rule.end) ?? '') &&
      Math.abs(rule.across - link.offsetMm) < 1e-6 &&
      Math.abs(rule.down - level.dropMm) < 1e-6
    )
      return { ...rule, across: link.offsetMm, down: level.dropMm };
  }
}

// Measure on the native cut before applying the Stack display transform.
// The three point IDs outlive vertex insertion and a reversed target outline.
export function frontGuideRule(
  scene: GradeScene,
  at: ShirtPoint,
  origin: MarkGuides['origin'],
): MarkGuides | undefined {
  const size = scene.sheet.projectSize ?? scene.sheet.base;
  const corners = frontRulerOrigins(scene, size, gradeFrontLabels(scene, size));
  const start = corners.find((c) => c.name === 'Front neck')?.id;
  const end = corners.find((c) => c.name === 'Front hem')?.id;
  const shoulder = corners.find(
    (c) => c.name === (origin === 'neck' ? 'Neck point' : 'Shoulder tip'),
  )?.id;
  const ring = scene.rows.get(size)?.ring;
  if (!start || !end || !shoulder || !ring) return;
  const down = ring.anchors.get(shoulder)!.y - at.y;
  const rule: MarkGuides = { mode: 'guides', start, end, shoulder, origin, across: 0, down };
  const ref = guidePosition(scene, size, rule);
  return { ...rule, across: at.x - ref.base.x };
}

export function guidePosition(scene: GradeScene, size: string, p: MarkGuides) {
  const ring = scene.rows.get(size)?.ring;
  const start = ring?.anchors.get(p.start),
    end = ring?.anchors.get(p.end),
    shoulder = ring?.anchors.get(p.shoulder);
  if (!ring || !start || !end || !shoulder) throw Error('Match the front edge and shoulder first.');
  const matches = outlineRuns(ring.outline).filter(
    ({ points }) =>
      (points[0] === start && points.at(-1) === end) ||
      (points[0] === end && points.at(-1) === start),
  );
  if (matches.length !== 1) throw Error('Check the front edge between the neckline and hem.');
  const row = resolveAtHeight(matches[0], shoulder.y - p.down, p.across);
  if (!row) throw Error('This height must cross the front edge once.');
  return { shoulder, base: row.base, at: row.target };
}
