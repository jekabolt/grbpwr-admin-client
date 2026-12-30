import { gradeDrawings } from './desk-grade-lines';
import { markPath } from './pattern-marks';
import { checkChangedPieces } from './studio-check';
import { rebuildTopology, gradedNotches } from './studio-grade';
import { syncSymmetryEdits } from './symmetry';
import { readConstructionMarks } from './shirt-construction-edits';
import type { RangeChange } from './contour-storage';
import { dist, pathOf } from 'lib/grade-map/geom';
import { shirtWorkspaceIdentity, type ShirtFixture, type ShirtPoint as Point } from './fixture';
import {
  assertPatternOutline,
  applyWorkspacePattern,
  type WorkspacePatternGeometry,
} from './workspace-pieces';
import { contourMove, appendContourMove, type Station } from './contour-geometry';
import { materialMotion } from './contour-stitch';
import { shirtPieceDimensions, isShirtPieceEdit } from './piece-edits';
import { ringAt, readWatch, type Watch } from './desk-measures';
import { assertRules } from './desk-rules';
import { checkHandGrade, type GradeReader } from './hand-grades';
import { contourDependencies } from './contour-dependencies';
import { checkShirtSize } from './size-range';
import {
  shirtConstructionFeatures,
  shirtSeamCheckGeometry,
  shirtSeamDisplayLengths,
} from './sewing';
import { mm, type DeskCommit, type reviewContour } from './contour-review';
import type { DeskState } from './contour-session';
type Review = ReturnType<typeof reviewContour>;
type Shape = {
  id: string;
  name: string;
  base: Point[];
  before: Point[];
  after?: Point[];
  overlay: Point[];
  allowance?: Point[];
  notches?: Point[][];
  drawings?: Point[][];
  sewing: boolean;
};
export type GradeRow = {
  size: string;
  shapes: Shape[];
  blocked?: string;
  warnings: string[];
  notes: string[];
  change?: NonNullable<DeskCommit['range']>[number];
  embedded?: boolean;
  checks?: { label: string; pieceId: string; seam: string; paths: Point[][]; existing: boolean }[];
};
export function displacement(s: Shape) {
  if (!s.after) return;
  if (s.before.length !== s.after.length) return;
  let index = -1,
    value = 0;
  s.after.forEach((v, i) => {
    const d = dist(s.before[i]!, v);
    if (d > value) {
      index = i;
      value = d;
    }
  });
  const to = s.overlay[index];
  if (!to) return;
  const a = s.before[index]!,
    b = s.after[index]!;
  return { value, to, from: { x: to.x + a.x - b.x, y: to.y + a.y - b.y } };
}
const points = (v: readonly Station[]) => v.map((p) => p.pointMm);
const matches = (v: readonly Station[], w: readonly Station[]) =>
  v.length === w.length && v.every((p, i) => p.vertexId === w[i]!.vertexId);
function box(p: Point[]) {
  const x = p.map((v) => v.x),
    y = p.map((v) => v.y),
    l = Math.min(...x),
    t = Math.min(...y);
  const w = Math.max(...x) - l,
    h = Math.max(...y) - t;
  return { l, t, w, h, cx: l + w / 2, cy: t + h / 2 };
}
function centered(p: Point[], base: Point[]) {
  const a = box(p),
    b = box(base);
  return p.map((v) => ({ x: v.x + b.cx - a.cx, y: v.y + b.cy - a.cy }));
}
const normalized = (p: Point[]) => {
  const a = box(p);
  return p.map((v) => ({ x: (v.x - a.l) / a.w, y: (v.y - a.t) / a.h }));
};
const winding = (p: Point[]) =>
  Math.sign(
    p.reduce((s, v, i) => s + v.x * p[(i + 1) % p.length]!.y - v.y * p[(i + 1) % p.length]!.x, 0),
  );
export function transfer(
  before: Point[],
  after: Point[],
  grade: Point[],
  proportional: boolean,
  embedded: boolean,
) {
  if (
    grade.length !== before.length ||
    before.length !== after.length ||
    winding(grade) !== winding(before)
  )
    throw Error('Different point count or direction. Match the contours first.');
  if (embedded) {
    // Outline-only grades have no material IDs. Require the same ordered construction.
    const a = normalized(before),
      b = normalized(grade);
    if (a.some((p, i) => !(dist(p, b[i]!) < 0.08)))
      throw Error('Point order or shape differs. Check the grade.');
  }
  const a = box(before),
    b = box(grade);
  const result = grade.map((p, i) => ({
    x: p.x + (after[i]!.x - before[i]!.x) * (proportional ? b.w / a.w : 1),
    y: p.y + (after[i]!.y - before[i]!.y) * (proportional ? b.h / a.h : 1),
  }));
  assertPatternOutline(result, grade);
  if (winding(result) !== winding(grade)) throw Error('This change reverses the outline.');
  return result;
}
const perimeter = (p: Point[]) => pathOf(p, true)?.total ?? 0;
function addMeasures(
  row: GradeRow,
  pins: Watch[],
  before: ShirtFixture,
  after: ShirtFixture,
  poms: NonNullable<DeskState['plan']['poms']>,
) {
  for (const [i, pin] of pins.entries()) {
    const label = poms.find((p) => p.id === pin.pom)?.name ?? 'Pinned measure ' + (i + 1);
    const a = readWatch(before, pin, poms),
      b = readWatch(after, pin, poms);
    if (!a || !b) row.warnings.push(label + ' unavailable');
    else row.notes.push(label + ' · ' + mm(a.mm) + ' → ' + mm(b.mm));
  }
}
export async function inspectGrade(
  size: string,
  state: DeskState,
  review: Review,
  active: string,
  load: GradeReader | undefined,
  pins: Watch[],
  proportional = false,
): Promise<GradeRow> {
  const row: GradeRow = { size, shapes: [], warnings: [], notes: [] };
  const { source, plan } = state;
  const ids = review.changedIds.size ? [...review.changedIds] : [active];
  const geometry = plan.geometry;
  const entries = ids.map((id) => geometry?.pieces.find((p) => p.id === id));
  const embedded = entries.some((p) => !!p?.grades?.[size]);
  let grade: Awaited<ReturnType<GradeReader>> | undefined;
  let reason = '';
  if (!embedded)
    try {
      grade = await load?.(size);
    } catch (e) {
      reason = (e as Error).message;
    }
  const doc = grade?.document;
  row.embedded = embedded;
  const target = doc?.fixture ?? grade?.fixture;
  for (const id of ids) {
    const sewing = !!target && !!ringAt(source, id, true) && !!ringAt(target, id, true);
    const base = ringAt(plan.candidate, id, sewing);
    const ring = target && ringAt(target, id, sewing);
    const data = ring
      ? points(ring)
      : geometry?.pieces.find((p) => p.id === id)?.grades?.[size] ??
        source.gradeContours.get(id)?.get(size);
    if (!base || !data?.length) continue;
    const before = [...data];
    row.shapes.push({
      id,
      name: source.pieceDisplayNames.get(id) ?? id,
      sewing,
      base: points(base),
      before,
      overlay: centered(before, points(base)),
    });
  }
  try {
    if (grade?.independent) throw Error('Independent size or open draft. Changes protected.');
    if (
      !embedded &&
      (!doc ||
        !target ||
        target.projection.sizeToken !== size ||
        !grade?.check ||
        grade.before === undefined ||
        !source.canonicalShirt ||
        !doc.raw.gradedShirt ||
        doc.raw.gradeSource?.sha256 !== source.sha256 ||
        doc.raw.archiveId !== source.archiveId)
    )
      throw Error(reason || 'No verified grade assembly. View only.');
    if (!review.changedIds.size) throw Error('Keep a contour change in the draft to transfer it.');
    if (row.shapes.length !== ids.length) throw Error('A changed piece has no matching grade.');
    if (state.past.some((s) => 'internal' in s && s.internal.darts !== undefined))
      throw Error('Grade dart changes with their own construction.');
    if (!geometry) throw Error('Missing pattern geometry.');
    if (state.past.some((step) => 'operation' in step && step.operation.kind === 'dart'))
      throw Error('Dart transfer needs a graded dart reference.');
    if (
      embedded &&
      (review.marked.size ||
        ids.some(
          (id) =>
            JSON.stringify(source.allowanceProfiles?.get(id)) !==
            JSON.stringify(plan.candidate.allowanceProfiles?.get(id)),
        ))
    )
      throw Error(
        'This size stores cut outlines only. Notches and allowances require a full size document.',
      );
    // The tolerant reader can skip obsolete vertex references. Never overwrite those edits.
    if (grade?.before != null) {
      const raw: unknown = JSON.parse(grade.before);
      if (
        !raw ||
        typeof raw !== 'object' ||
        Array.isArray(raw) ||
        Object.entries(raw).some(
          ([id, edit]) => JSON.stringify(doc?.edits[id]) !== JSON.stringify(edit),
        )
      )
        throw Error('This size has unresolved edits. Review it separately.');
    }
    let edits = { ...doc?.edits };
    let structure = doc?.geometry;
    let base = doc && applyWorkspacePattern(doc.raw, doc.geometry);
    const columns: NonNullable<RangeChange['columns']> = [];
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    for (const s of row.shapes) {
      const { id, sewing } = s;
      let a = ringAt(source, id, sewing)!;
      const b = ringAt(plan.candidate, id, sewing)!;
      if (
        !a ||
        !b ||
        !!ringAt(source, id, true) !== sewing ||
        !!ringAt(plan.candidate, id, true) !== sewing ||
        !!(target && ringAt(target, id, true)) !== sewing
      )
        throw Error(s.name + ' · stitch line or anchors differ.');
      if (source.unverifiedStitchContours.has(id) || target?.unverifiedStitchContours.has(id))
        throw Error(s.name + ' · verify stitch line first.');
      const links = (g?: WorkspacePatternGeometry) =>
        g?.symmetryLinks?.filter((v) => v.a === id || v.b === id) ?? [];
      if (
        !same(links(geometry), links(doc?.geometry)) ||
        links(geometry).some((l) => !ids.includes(l.a) || !ids.includes(l.b))
      )
        throw Error('Keep both matching mirrored pieces in the transfer.');
      if (target && !matches(a, ringAt(target, id, sewing)!))
        throw Error(s.name + ' · material anchors differ.');
      const topology = !matches(a, b);
      let working = target;
      if (topology) {
        if (!doc || !structure || !target || !base || links(geometry).length)
          throw Error(s.name + ' · unmatched construction. Check the grade separately.');
        const removed = a.filter((v) => !b.some((u) => u.vertexId === v.vertexId));
        const refs = JSON.stringify([
          doc.seams,
          doc.marks,
          doc.fasteners,
          doc.elastic,
          doc.poms,
          doc.darts,
          structure.contourRules,
        ]);
        if (removed.some((v) => refs.includes(JSON.stringify(v.vertexId))))
          throw Error('A seam, lock or mark depends on a removed station.');
        const update = rebuildTopology(state, doc.raw, structure, edits, id, sewing);
        a = update.baseline;
        structure = update.geometry;
        base = applyWorkspacePattern(doc.raw, structure);
        working = doc.rebuild(base, edits);
        if (!matches(a, ringAt(working, id, sewing)!))
          throw Error(s.name + ' · station mapping changed.');
        row.notes.push(s.name + ' · points ' + s.before.length + ' → ' + a.length);
      }
      if (
        embedded &&
        (!entries.find((p) => p?.id === id)?.grades?.[size] || source.allowanceProfiles?.has(id))
      )
        throw Error('No corresponding construction in this grade.');
      const next = transfer(
        points(a),
        points(b),
        working ? points(ringAt(working, id, sewing)!) : s.before,
        proportional,
        embedded,
      );
      if (doc && base && working) {
        const other = ringAt(working, id, sewing)!;
        if (!matches(a, other)) throw Error(s.name + ' · material anchors differ.');
        const original = base.pieces.find((v) => v.pieceId === id)!;
        const edit = edits[id] ?? { name: s.name, ...shirtPieceDimensions(original), moves: [] };
        const offsets = other.flatMap((v, i) =>
          dist(v.pointMm, next[i]!) > 1e-7
            ? [{ vertexId: v.vertexId, dx: next[i]!.x - v.pointMm.x, dy: next[i]!.y - v.pointMm.y }]
            : [],
        );
        if (offsets.length)
          edits[id] = appendContourMove(edit, materialMotion(working, id, contourMove(offsets)));
        const profile = plan.candidate.allowanceProfiles?.get(id);
        if (!same(profile, source.allowanceProfiles?.get(id))) {
          if (!same(source.allowanceProfiles?.get(id), working.allowanceProfiles?.get(id)))
            throw Error('Independent allowance in this size.');
          edits[id] = { ...(edits[id] ?? edit), allowanceProfile: profile };
          row.notes.push(s.name + ' · allowance ' + (profile ? mm(profile.defaultMm) : 'restored'));
        }
        if (edits[id] && !isShirtPieceEdit(edits[id]))
          throw Error('This grade cannot store the change.');
      }
      s.after = next;
      const prior = perimeter(points(a)) - perimeter(s.before),
        future = perimeter(s.base) - perimeter(next);
      if (prior * future < 0 && Math.abs(prior) > 0.1)
        row.warnings.push(s.name + ' · size order changed');
    }
    if (doc && target && base && grade?.check && grade.before !== undefined) {
      if (structure !== doc.geometry) {
        if (
          grade.geometryBefore === undefined ||
          (grade.geometryBefore !== null && !same(JSON.parse(grade.geometryBefore), doc.geometry))
        )
          throw Error('Unresolved grade geometry. Review separately.');
        columns.push({ index: 2, before: grade.geometryBefore, after: JSON.stringify(structure) });
      }
      edits = syncSymmetryEdits(base, structure?.symmetryLinks ?? [], doc.edits, edits);
      let next = doc.rebuild(base, edits);
      let drawings = new Set<string>();
      if (review.marked.size) {
        if (
          grade.marksBefore === undefined ||
          (grade.marksBefore !== null && !same(JSON.parse(grade.marksBefore), doc.marks))
        )
          throw Error('Unresolved construction marks.');
        const notches = (f: ShirtFixture) =>
          f.authoredPatternMarks?.filter((m) => m.mode === 'notch') ?? [];
        const before = notches(source),
          after = notches(plan.candidate);
        const mapped = gradedNotches(
          before,
          after,
          next,
          readConstructionMarks(next, { original: doc.raw }),
        );
        const { marks, changed } = gradeDrawings(
          source,
          plan.candidate,
          target,
          next,
          mapped,
          proportional,
        );
        drawings = changed;
        if (changed.size) row.notes.push('Internal changes · ' + changed.size);
        if (!same(before, after)) row.notes.push('Notches mapped to matching edges');
        columns.push({ index: 1, before: grade.marksBefore, after: JSON.stringify(marks) });
        next = doc.rebuild(base, edits, marks);
      }
      for (const s of row.shapes) {
        const ring = ringAt(next, s.id, s.sewing);
        if (
          !ring ||
          ring.length !== s.after!.length ||
          ring.some((v, i) => dist(v.pointMm, s.after![i]!) > 0.02)
        )
          throw Error(s.name + ' · grade conflicts with existing edits.');
        assertPatternOutline(
          points(ringAt(next, s.id, false)!),
          points(ringAt(structure === doc.geometry ? target : base, s.id, false)!),
        );
      }
      for (const s of row.shapes) {
        const a = box(s.after!),
          b = box(s.base);
        const translate = (v: Point) => ({ x: v.x + b.cx - a.cx, y: v.y + b.cy - a.cy });
        if (s.sewing) s.allowance = points(ringAt(next, s.id, false)!).map(translate);
        s.drawings = next.authoredPatternMarks
          ?.filter((m) => m.pieceId === s.id && drawings.has(m.id))
          .map((m) => markPath(next, m).map(translate));
        s.notches = shirtConstructionFeatures(next, s.id)?.notches.map((n) => n.seg.map(translate));
      }
      row.warnings.push(...checkChangedPieces(target, next, review.changedIds));
      assertRules(next, doc.geometry.contourRules, doc.poms);
      for (const lock of doc.seams.filter((v) => v.equalLength)) {
        const seam = next.seams.find((v) => v.id === lock.id);
        if (!seam) throw Error('Missing locked seam.');
        const [a, b] = shirtSeamDisplayLengths(next, seam);
        if (Math.abs(a - b) >= 0.35) throw Error(seam.name + ' · equal length locked.');
      }
      const effects = contourDependencies(target, next, doc.poms);
      for (const e of effects) {
        if (e.blocked) throw Error(e.label);
        if (e.measurement)
          row.notes.push(
            e.measurement.name + ' · ' + mm(e.measurement.before) + ' → ' + mm(e.measurement.after),
          );
        else row.notes.push(e.label);
      }
      const checks = checkHandGrade(
        source,
        plan.candidate,
        next,
        review.changedIds,
        review.tolerance,
      );
      row.notes.push(checks.count + ' seams checked');
      const prior = checkShirtSize(target, review.tolerance.unit, review.tolerance.limit);
      row.checks = checks.checks
        .flatMap((c) => {
          if (!c.lengthIssue && !c.notchIssue) return [];
          const old = prior.find((v) => v.seam.id === c.seam.id);
          const geometry = shirtSeamCheckGeometry(next, c.seam);
          const parts = geometry?.sides.flat() ?? [];
          const s = row.shapes.find((v) => parts.some((p) => p.pieceId === v.id));
          if (!s) return [];
          const a = box(s.after!),
            b = box(s.base);
          const paths = parts
            .filter((p) => p.pieceId === s.id)
            .map((p) => p.samples.map((v) => ({ x: v.x + b.cx - a.cx, y: v.y + b.cy - a.cy })));
          const difference = c.lengthIssue
            ? c.lengthDeltaMm == null
              ? 'Stitch unavailable'
              : 'Gap ' +
                (old?.lengthDeltaMm != null ? mm(Math.abs(old.lengthDeltaMm)) + ' → ' : '') +
                mm(Math.abs(c.lengthDeltaMm))
            : '';
          return [
            {
              pieceId: s.id,
              seam: c.seam.id,
              paths,
              label: [c.seam.name, difference, c.notchIssue].filter(Boolean).join(' · '),
              existing:
                !!old &&
                c.notchIssue === old.notchIssue &&
                c.lengthIssue === old.lengthIssue &&
                Math.abs((c.lengthDeltaMm ?? 0) - (old.lengthDeltaMm ?? 0)) < 0.02,
            },
          ];
        })
        .sort((a, b) => Number(a.existing) - Number(b.existing));
      row.warnings.push(
        ...checks.warnings.filter(
          (w) =>
            !checks.checks.some(
              (c) =>
                w.startsWith(c.seam.name + ' · ') && row.checks?.some((v) => v.seam === c.seam.id),
            ),
        ),
      );
      addMeasures(row, pins, target, next, doc.poms);
      row.change = {
        identity: shirtWorkspaceIdentity(target),
        columns,
        check: () => grade.check!(columns.map((c) => c.index)),
        before: grade.before,
        after: JSON.stringify(edits),
      };
    } else {
      row.warnings.push('Cut outlines only. Stitch lines, allowances and notches not verified.');
      const fixture = (after: boolean) =>
        ({
          ...source,
          pieces: source.pieces.map((p) => {
            const shape = row.shapes.find((s) => s.id === p.pieceId);
            return shape
              ? {
                  ...p,
                  contours: [
                    {
                      ...p.contours[0],
                      vertices: p.contours[0].vertices.map((v, i) => ({
                        ...v,
                        pointMm: (after ? shape.after! : shape.before)[i]!,
                      })),
                    },
                  ],
                }
              : p;
          }),
        }) as ShirtFixture;
      addMeasures(
        row,
        pins.filter((p) => !p.pom && p.parts.every((v) => ids.includes(v.pieceId) && !v.sewing)),
        fixture(false),
        fixture(true),
        [],
      );
    }
    for (const s of row.shapes) s.overlay = centered(s.after!, s.base);
  } catch (e) {
    row.blocked = (e as Error).message;
    for (const s of row.shapes) {
      delete s.after;
      delete s.allowance;
      delete s.notches;
      delete s.drawings;
    }
  }
  return row;
}
export function gradeCommit(geometry: WorkspacePatternGeometry, rows: GradeRow[]): DeskCommit {
  let updated = geometry;
  const range: NonNullable<DeskCommit['range']> = [];
  for (const row of rows) {
    if (row.blocked || !row.shapes.length || row.shapes.some((s) => !s.after))
      throw Error('Review size ' + row.size + ' again.');
    if (row.change) range.push(row.change);
    else if (row.embedded) {
      updated = {
        ...updated,
        pieces: updated.pieces.map((p) => {
          const s = row.shapes.find((v) => v.id === p.id);
          if (!s) return p;
          if (JSON.stringify(p.grades?.[row.size]) !== JSON.stringify(s.before))
            throw Error('Size ' + row.size + ' changed.');
          return { ...p, grades: { ...p.grades, [row.size]: s.after! } };
        }),
      };
    } else throw Error('No size document.');
  }
  return { geometry: updated, range };
}
