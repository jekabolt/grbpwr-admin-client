import { contourFindingPaths, type ProductionIssue } from './production-issue';
import { assertGradeOutline } from './grading/contour';
import { readPieceGrading, type PieceGrading } from './grading/operations';
import { registeredCutSamples, storeContourGrades } from './desk-grade-studio';
import { protectedContourSize, savedGradeSheet } from './grading/document';
import {
  GradeMatchError,
  matchCutSamples,
  matchSizeStations,
  markerOnGrade,
} from './grade-correspondence';
import { gradeDarts } from './desk-grade-darts';
import { dartPaths } from './darts';
import { allowanceLayout, initialAllowanceProfile } from './seam-allowance';
import { applyEase, easeSignature } from './desk-ease';
import type { SizeMove } from './size-move';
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
import { gradeReferences, projectReferences, referenceLines } from './desk-grade-references';
import { seamChanges } from './grading/seam-report';
import { checkShirtSize } from './size-range';
import { shirtConstructionFeatures, shirtSeamDisplayLengths } from './sewing';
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
  // A local edit must not re-centre the size under the pointer.
  alignment?: { cx: number; cy: number };
  allowance?: Point[];
  notches?: Point[][];
  drawings?: Point[][];
  references?: Point[][];
  sewing: boolean;
  vertices?: string[];
  material?: Point[];
  stage?: Point[];
  mapped?: Point[];
  problem?: Point[];
  width?: number;
  darts?: Point[][];
  widthLocal?: boolean;
  studio?: PieceGrading;
};
export type GradeRow = {
  size: string;
  shapes: Shape[];
  blocked?: string;
  warnings: string[];
  notes: string[];
  change?: NonNullable<DeskCommit['range']>[number];
  embedded?: boolean;
  moves?: SizeMove[];
  editable?: boolean;
  audit?: ReturnType<typeof gradeAudit>;
  references?: ReturnType<typeof projectReferences>['notes'];
  checks?: {
    name: string;
    detail: string;
    label: string;
    pieceId: string;
    seam: string;
    paths: Point[][];
    existing: boolean;
    issue: boolean;
    context?: Shape;
  }[];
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
function centered(p: Point[], base: Point[], alignment?: Shape['alignment']) {
  const a = alignment ?? box(p),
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
  assertGradeOutline(result, grade);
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
type Checks = ReturnType<typeof checkShirtSize>;
export function gradeAudit(current: Checks, prior: Checks = current) {
  const { state, lost } = seamChanges(current, prior, []);
  const unplanned = current.filter(
    (c) => c.report.source === 'No target' && c.report.raw !== undefined,
  ).length;
  const entries = current.map((c) => {
    const { report, seam } = c;
    const sections = report.sections.filter((s) => s.outside);
    const raw = report.source === 'No target' && report.raw !== undefined;
    const before = prior.find((p) => p.seam.id === seam.id);
    const rawChanged =
      raw &&
      (before?.report.raw === undefined || Math.abs(before.report.raw - report.raw!) >= 0.02);
    const unknown = report.length === 'NOT CHECKED' && (!raw || !!report.reason);
    const issue = !!(c.lengthIssue || c.notchIssue || sections.length || unknown || rawChanged);
    const summary = [
      c.notchIssue?.includes('different numbers of corresponding notches')
        ? 'Notch counts differ'
        : c.notchIssue,
      unknown
        ? report.reason || 'Stitch line not verified'
        : raw
          ? 'Difference ' +
            (rawChanged && before?.report.raw != null
              ? mm(Math.abs(before.report.raw)) + ' → '
              : '') +
            mm(Math.abs(report.raw!))
          : c.lengthIssue && report.deviation !== undefined
            ? 'Off plan by ' + mm(Math.abs(report.deviation))
            : c.notchIssue || sections.length
              ? ''
              : 'Within tolerance',
      sections.length ? sections.length + ' intervals outside tolerance' : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const detail = raw && !unknown ? summary + ' · no planned ease' : summary;
    return { check: c, existing: !state.has(seam.id), detail, summary, issue };
  });
  const findings = entries.filter((entry) => entry.issue);
  return {
    total: current.length,
    unplanned,
    entries,
    findings,
    lost: lost.map((c) => c.seam.name),
  };
}
// A report can mention a line segment or an intersection far from any
// material station. Never arm an arbitrary point for precision entry.
export function checkedSizePoint(shape: Shape | undefined, issue: ProductionIssue) {
  if (!shape?.vertices || shape.id !== issue.pieceId) return -1;
  const point = contourFindingPaths(issue)?.find((p) => p.length === 1)?.[0];
  if (!point) return -1;
  const matches = shape.before.flatMap((p, i) => (dist(p, point) < 0.001 ? [i] : []));
  return matches.length === 1 && shape.vertices[matches[0]!] ? matches[0]! : -1;
}

// The saved size in a production check may differ from the size proposed by
// this draft. This read-only drawing is never inserted into GradeRow.shapes.
export function checkedSizeDrawing(base: ShirtFixture, issue: ProductionIssue, size: string) {
  if (
    size !== issue.size ||
    size === base.projection.sizeToken ||
    !issue.pieceId ||
    !issue.checkedPiece
  )
    return;
  const id = issue.pieceId;
  const { cut, seam } = issue.checkedPiece;
  const ring = seam?.length ? seam : cut;
  if (!base.pieces.some((p) => p.pieceId === id)) return;
  const original = (ring === seam && ringAt(base, id, true)) || ringAt(base, id, false);
  if (!original?.length || cut.length < 3) return;
  const ref = points(original),
    alignment = box(ring);
  const shift = (pts: Point[]) => centered(pts, ref, alignment);
  const shape: Shape = {
    id,
    name: base.pieceDisplayNames.get(id) ?? id,
    base: ref,
    before: ring,
    sewing: ring === seam,
    overlay: shift(ring),
    allowance: ring === seam ? shift(cut) : undefined,
  };
  return { shape, paths: contourFindingPaths(issue)?.map(shift), detail: issue.detail };
}

// An issue on a neighbouring piece needs a drawing, but that piece must
// never enter the transfer just because it is being inspected.
function contextShape(base: ShirtFixture, next: ShirtFixture, id: string): Shape | undefined {
  const sewing = !!ringAt(base, id, true) && !!ringAt(next, id, true);
  const a = ringAt(base, id, sewing),
    b = ringAt(next, id, sewing);
  if (!a?.length || !b?.length) return;
  const before = points(b),
    original = points(a);
  return {
    id,
    name: base.pieceDisplayNames.get(id) ?? id,
    sewing,
    base: original,
    before,
    after: before,
    overlay: centered(before, original),
  };
}
function addGradeChecks(
  row: GradeRow,
  audit: ReturnType<typeof gradeAudit>,
  next: ShirtFixture,
  base: ShirtFixture,
) {
  const context = new Map<string, Shape>();
  row.checks = audit.entries
    .flatMap(({ check: c, existing, detail, summary, issue }) => {
      const parts = c.stitching?.flat() ?? [];
      const selected = row.shapes.find((v) => parts.some((p) => p.pieceId === v.id));
      const id = parts[0]?.pieceId ?? c.seam.sideA.pieceId;
      const s = selected ?? context.get(id) ?? contextShape(base, next, id);
      if (s && !selected) context.set(id, s);
      if (!s) {
        if (issue)
          row.warnings.push((existing ? 'Existing · ' : '') + c.seam.name + ' · ' + detail);
        return [];
      }
      const a = s.alignment ?? box(s.after ?? s.before),
        b = box(s.base);
      const paths = parts
        .filter((p) => p.pieceId === s.id)
        .map((p) => p.samples.map((v) => ({ x: v.x + b.cx - a.cx, y: v.y + b.cy - a.cy })));
      return [
        {
          pieceId: s.id,
          seam: c.seam.id,
          paths,
          name: c.seam.name,
          detail: audit.unplanned === audit.total ? summary : detail,
          label: c.seam.name + ' · ' + detail,
          existing,
          issue,
          context: selected ? undefined : s,
        },
      ];
    })
    .sort(
      (a, b) =>
        Number(b.issue) - Number(a.issue) ||
        Number(a.existing) - Number(b.existing) ||
        Number(!!a.context) - Number(!!b.context),
    );
}
export function baseGradeRow(state: DeskState, review: Review, active: string): GradeRow {
  const { unit, limit } = review.tolerance;
  const next = state.plan.candidate;
  const audit = gradeAudit(
    checkShirtSize(next, unit, limit),
    checkShirtSize(state.source, unit, limit),
  );
  const shape = contextShape(next, next, active);
  if (shape)
    shape.references = referenceLines(next, state.plan.geometry?.fitLandmarks ?? [], active);
  const row: GradeRow = {
    size: review.size,
    shapes: shape ? [shape] : [],
    audit,
    notes: [],
    warnings: audit.lost.map((name) => 'Missing seam · ' + name),
  };
  addGradeChecks(row, audit, next, next);
  return row;
}
export async function inspectGrade(
  size: string,
  state: DeskState,
  review: Review,
  active: string,
  load: GradeReader | undefined,
  pins: Watch[],
  proportional = false,
  label?: (id: string) => string,
  moves: SizeMove[] = [],
): Promise<GradeRow> {
  const row: GradeRow = { size, shapes: [], warnings: [], notes: [] };
  row.moves = moves;
  const { source, plan } = state;
  const references = gradeReferences(state, review.changedIds);
  const ids = Array.from(
    new Set([
      ...review.changedIds,
      ...references.map((r) => r.anchor.pieceId),
      ...moves.map((m) => m.piece),
    ]),
  );
  const inspection = !ids.length;
  if (inspection) ids.push(active);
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
      name: label?.(id) ?? source.pieceDisplayNames.get(id) ?? id,
      sewing,
      base: points(base),
      before,
      vertices: ring?.map((v) => v.vertexId),
      overlay: centered(before, points(base)),
    });
  }
  try {
    row.editable = !!(
      doc &&
      target &&
      grade?.check &&
      !grade.independent &&
      doc.raw.gradeSource?.sha256 === source.sha256 &&
      doc.raw.archiveId === source.archiveId &&
      target.projection.sizeToken === size
    );
    if (embedded && (moves.length || plan.easeEdits?.length))
      throw Error('Stitch editing needs a verified size document.');
    const prior = target && checkShirtSize(target, review.tolerance.unit, review.tolerance.limit);
    if (prior && target) {
      row.audit = gradeAudit(prior);
      if (
        inspection &&
        target.projection.sizeToken === size &&
        doc?.raw.gradeSource?.sha256 === source.sha256 &&
        doc.raw.archiveId === source.archiveId
      ) {
        addGradeChecks(row, row.audit, target, plan.candidate);
        if (grade?.independent) row.notes.push('Independent size · saved version');
        return row;
      }
    }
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
    if (embedded && references.length)
      throw Error('Cut outlines only. Fit references need a full size document.');
    if (inspection && embedded) throw Error('Cut outlines only. No seam assembly to check.');
    if (row.shapes.length !== ids.length) throw Error('A changed piece has no matching grade.');
    if (!geometry) throw Error('Missing pattern geometry.');
    if (state.past.some((step) => 'operation' in step && step.operation.kind === 'production'))
      throw Error(
        'A source mark or a missing outline needs confirmation on each size. Keep this repair on the current size.',
      );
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
    const samples = new Map<string, number[]>();
    const remappedCuts = new Set<string>();
    let edits = { ...doc?.edits };
    let structure = doc?.geometry;
    let base = doc && applyWorkspacePattern(doc.raw, doc.geometry);
    const columns: NonNullable<RangeChange['columns']> = [];
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    for (const s of row.shapes) {
      const { id, sewing } = s;
      let a = ringAt(source, id, sewing)!;
      let b = ringAt(plan.candidate, id, sewing)!;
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
      // Respect the same independent rows and material rules as Grading Studio.
      const sheet = savedGradeSheet(geometry, id) ?? source.importedGrading?.get(id);
      const sheets = new Set([
        sheet,
        doc && savedGradeSheet(doc.geometry, id),
        target?.gradingOrigin && savedGradeSheet(target.gradingOrigin.geometry, id),
      ]);
      for (const rule of sheets) {
        if (!rule) continue;
        if (protectedContourSize(rule, size)) {
          row.editable = false;
          throw Error(s.name + ' · check the ' + size + ' lock or size mapping in Grading Studio.');
        }
        if (
          review.marked.has(id) &&
          rule.marks?.some((m) => {
            const name = m.dart?.id ?? m.from.markId;
            if (m.size !== size || !name) return false;
            const ref = (f: ShirtFixture) =>
              f.authoredPatternMarks?.find((v) => v.id === name) ??
              f.authoredDarts?.find((v) => v.dart.id === name)?.dart;
            return !same(ref(source), ref(plan.candidate));
          })
        )
          throw Error(s.name + ' · this mark has its own Grading Studio rule for ' + size + '.');
      }
      function match<T>(resolve: () => T) {
        try {
          return resolve();
        } catch (e) {
          if (e instanceof GradeMatchError && e.indices.length)
            s.problem = e.indices.map((i) => s.overlay[i]!);
          throw e;
        }
      }
      const topology = !matches(a, b);
      const peer = target && ringAt(target, id, sewing);
      if (peer && !matches(a, peer)) {
        const shift = box(s.before),
          home = box(s.base);
        s.problem = markerOnGrade(a, peer).map((p) => ({
          x: p.x + home.cx - shift.cx,
          y: p.y + home.cy - shift.cy,
        }));
        if (topology)
          throw Error(s.name + ' · Match the original points before adding or deleting a point.');
        const aligned = match(() => matchSizeStations(a, b, peer));
        a = aligned.old;
        b = aligned.moved;
        s.problem = undefined;
        samples.set(id, aligned.extra);
        row.notes.push(s.name + ' · matched ' + aligned.anchors + ' anchors along the outline');
      }
      if (embedded && sheet && !topology) {
        const model = readPieceGrading(source, geometry, id);
        const ref = normalized(points(a)),
          raw = normalized(s.before);
        const ordered = ref.length === raw.length && ref.every((p, i) => dist(p, raw[i]!) < 0.08);
        const links = model.sheet.anchors.flatMap((anchor) =>
          anchor.links.filter((l) => l.size === size),
        );
        const conflict = links.filter(
          (l) => l.exception || !s.before[l.index] || dist(l.at, s.before[l.index]!) > 1e-6,
        );
        s.problem = (conflict.length ? conflict : links).flatMap((l) =>
          s.overlay[l.index] ? [s.overlay[l.index]!] : [],
        );
        const aligned = match(() => registeredCutSamples(model, size, a, b, s.before, ordered));
        s.problem = undefined;
        if (!ordered) remappedCuts.add(id);
        s.studio = model;
        a = aligned.old;
        b = aligned.moved;
        samples.set(id, aligned.extra);
        if (aligned.anchors)
          row.notes.push(s.name + ' · ' + aligned.anchors + ' matched in Grading Studio');
      } else if (embedded && !topology) {
        const ref = normalized(points(a)),
          raw = normalized(s.before);
        if (ref.length !== raw.length || ref.some((p, i) => dist(p, raw[i]!) >= 0.08)) {
          const aligned = match(() => matchCutSamples(a, b, s.before, normalized));
          a = aligned.old;
          b = aligned.moved;
          samples.set(id, aligned.extra);
          remappedCuts.add(id);
          row.notes.push(s.name + ' · matched ' + aligned.anchors + ' corners on the cut');
        }
      }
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
          structure.fitLandmarks,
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
        embedded && !s.studio,
      );
      if (doc && base && working) {
        const other = ringAt(working, id, sewing)!;
        s.material = points(other);
        s.vertices = other.map((v) => v.vertexId);
        const local = moves.filter((v) => v.piece === id);
        if (local.length) {
          s.alignment = box(next);
          s.stage = next.map((p) => ({ ...p }));
        }
        for (const m of local) {
          const i = s.vertices.indexOf(m.vertex);
          if (i < 0 || m.sewing !== sewing || dist(s.material[i]!, m) > 0.001)
            throw Error('The selected size point has changed.');
          next[i] = { x: next[i]!.x + m.dx, y: next[i]!.y + m.dy };
        }
        assertGradeOutline(next, points(other));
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
        const studioAllowance = [...sheets].some((rule) =>
          rule?.rows.some((r) => r.size === size && r.allowance),
        );
        const inherited = source.allowanceProfiles?.get(id);
        const individual = working.allowanceProfiles?.get(id);
        const requested = plan.candidate.allowanceProfiles?.get(id);
        let profile = individual;
        if (!same(requested, inherited)) {
          if (studioAllowance || (!same(individual, inherited) && !same(individual, requested))) {
            row.warnings.push(
              s.name + ' · kept the allowance for ' + size + '. Check widths before applying.',
            );
            s.widthLocal = true;
          } else profile = requested;
        }
        const custom = local.filter((m) => m.allowanceMm !== undefined).at(-1)?.allowanceMm;
        if (studioAllowance) {
          if (custom !== undefined)
            throw Error('Use the saved allowance rule for ' + size + ' in Grading Studio.');
          row.notes.push(s.name + ' · allowance set in Grading Studio');
        } else if (sewing || profile) {
          const features = shirtConstructionFeatures(working, id);
          const origin =
            profile ??
            initialAllowanceProfile(
              allowanceLayout(other, features?.fold ?? undefined),
              undefined,
              features?.seamAllowance?.cut,
            );
          if (custom !== undefined) {
            if (!Number.isFinite(custom) || custom < 0 || custom > 100)
              throw Error('Use an allowance between 0 and 100 mm.');
            profile = { ...origin, defaultMm: custom };
            s.widthLocal = true;
          }
          s.width = profile?.defaultMm ?? origin.defaultMm;
        } else if (custom !== undefined)
          throw Error('Verify the stitching line before changing the allowance.');
        if (!same(profile, individual)) {
          edits[id] = { ...(edits[id] ?? edit), allowanceProfile: profile };
          row.notes.push(
            s.name + ' · ' + size + ' allowance ' + (profile ? mm(profile.defaultMm) : 'restored'),
          );
        }
        if (edits[id] && !isShirtPieceEdit(edits[id]))
          throw Error('This grade cannot store the change.');
      }
      s.after = next;
      if (s.studio) storeContourGrades(geometry, [{ model: s.studio, size, outline: next }]);
      const prior = perimeter(points(a)) - perimeter(s.before),
        future = perimeter(s.base) - perimeter(next);
      if (prior * future < 0 && Math.abs(prior) > 0.1)
        row.warnings.push(s.name + ' · size order changed');
    }
    if (doc && target && base && grade?.check && grade.before !== undefined && structure && prior) {
      edits = syncSymmetryEdits(base, structure.symmetryLinks ?? [], doc.edits, edits);
      let seamEdits = doc.seams;
      let next = doc.rebuild(base, edits);
      if (plan.easeEdits?.length) {
        if (
          grade.seamsBefore === undefined ||
          (grade.seamsBefore !== null && !same(JSON.parse(grade.seamsBefore), doc.seams))
        )
          throw Error('Review the saved seams first.');
        for (const change of plan.easeEdits) {
          const a = source.seams.find((v) => v.id === change.seam),
            b = target.seams.find((v) => v.id === change.seam);
          if (
            !a ||
            !b ||
            a.direction !== b.direction ||
            a.sideA.pieceId !== b.sideA.pieceId ||
            a.sideB.pieceId !== b.sideB.pieceId ||
            easeSignature(a) !== easeSignature(b)
          )
            throw Error('Independent ease or different seam in this size.');
          seamEdits = applyEase(next, seamEdits, change);
        }
        next = doc.rebuild(base, edits, undefined, seamEdits);
        columns.push({ index: 3, before: grade.seamsBefore, after: JSON.stringify(seamEdits) });
        row.notes.push('Planned ease · ' + plan.easeEdits.length);
      }
      if (moves.length) row.notes.push(size + ' only · ' + moves.length + ' local adjustments');
      const projected = projectReferences(
        references,
        plan.candidate,
        next,
        structure.fitLandmarks,
        label,
      );
      if (references.length) {
        row.references = projected.notes;

        if (
          projected.result !== structure.fitLandmarks &&
          (projected.result.length || structure.fitLandmarks?.length)
        )
          structure = { ...structure, fitLandmarks: projected.result };
      }
      if (structure !== doc.geometry) {
        if (
          grade.geometryBefore === undefined ||
          (grade.geometryBefore !== null && !same(JSON.parse(grade.geometryBefore), doc.geometry))
        )
          throw Error('Unresolved grade geometry. Review separately.');
        columns.push({ index: 2, before: grade.geometryBefore, after: JSON.stringify(structure) });
      }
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
        if (changed.size || !same(before, after))
          columns.push({ index: 1, before: grade.marksBefore, after: JSON.stringify(marks) });
        const graded = gradeDarts(source, plan.candidate, target, next, doc.darts, proportional);
        if (graded.changed.size) {
          if (
            grade.dartsBefore === undefined ||
            !same(JSON.parse(grade.dartsBefore ?? '[]'), doc.darts)
          )
            throw Error('Review the saved darts before grading.');
          columns.push({
            index: 4,
            before: grade.dartsBefore,
            after: JSON.stringify(graded.darts),
          });
          row.notes.push(size + ' · ' + graded.changed.size + ' dart changes');
        }
        next = doc.rebuild(base, edits, marks, seamEdits, graded.darts);
        if (!same(before, after)) {
          for (const m of after.filter(
            (m) =>
              m.notchDistance &&
              !same(
                before.find((b) => b.id === m.id),
                m,
              ),
          )) {
            const n = m.notchDistance!;
            const found = shirtConstructionFeatures(next, m.pieceId)?.notches.filter(
              (v) => v.markId === m.id,
            );
            if (found?.length !== 1) throw Error('Check the measured notch in ' + size + '.');
            row.notes.push(
              mm(n.mm) + ' from ' + n.from + ' · ' + (n.stitching ? 'stitch line' : 'cut edge'),
            );
          }
        }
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
        const a = s.alignment ?? box(s.after!),
          b = box(s.base);
        const translate = (v: Point) => ({ x: v.x + b.cx - a.cx, y: v.y + b.cy - a.cy });
        s.stage = s.stage?.map(translate);
        s.darts = next.authoredDarts
          ?.filter((d) => d.dart.pieceId === s.id)
          .map((d) => dartPaths(d).map(translate));
        s.references = referenceLines(next, projected.result, s.id).map((line) =>
          line.map(translate),
        );
        if (s.sewing) s.allowance = points(ringAt(next, s.id, false)!).map(translate);
        s.drawings = next.authoredPatternMarks
          ?.filter((m) => m.pieceId === s.id && drawings.has(m.id))
          .map((m) => markPath(next, m).map(translate));
        s.notches = shirtConstructionFeatures(next, s.id)?.notches.map((n) => n.seg.map(translate));
      }
      row.warnings.push(...checkChangedPieces(target, next, new Set(ids)));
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
      const all = checkShirtSize(next, review.tolerance.unit, review.tolerance.limit);
      const audit = gradeAudit(all, prior);
      row.audit = audit;
      if (audit.lost.length) throw Error('Missing seams · ' + audit.lost.join(', '));
      const checks = checkHandGrade(
        source,
        plan.candidate,
        next,
        new Set(ids),
        review.tolerance,
        all,
      );

      addGradeChecks(row, audit, next, plan.candidate);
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
      if (!inspection)
        row.change = {
          identity: shirtWorkspaceIdentity(target),
          columns,
          check: () => grade.check!(columns.map((c) => c.index)),
          before: grade.before,
          after: same(edits, doc.edits) ? grade.before : JSON.stringify(edits),
        };
    } else {
      row.warnings.push('Cut outlines only. Stitch lines, allowances and notches not verified.');
      const fixture = (after: boolean) =>
        ({
          ...source,
          pieces: source.pieces.map((p) => {
            const shape = row.shapes.find((s) => s.id === p.pieceId);
            return shape && !remappedCuts.has(p.pieceId)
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
        pins.filter((p) => {
          if (p.pom || !p.parts.every((v) => ids.includes(v.pieceId) && !v.sewing)) return false;
          if (!p.parts.some((v) => remappedCuts.has(v.pieceId))) return true;
          row.warnings.push('Check the pinned measure on the resampled cut.');
          return false;
        }),
        fixture(false),
        fixture(true),
        [],
      );
    }
    for (const s of row.shapes) {
      s.overlay = centered(s.after!, s.base, s.alignment);
      s.mapped = samples.get(s.id)?.map((i) => s.overlay[i]!);
    }
  } catch (e) {
    row.blocked = (e as Error).message;
    delete row.references;
    for (const s of row.shapes) {
      delete s.stage;
      delete s.darts;
      delete s.mapped;
      delete s.after;
      delete s.allowance;
      delete s.notches;
      delete s.drawings;
      delete s.references;
    }
  }
  return row;
}
export function gradeCommit(geometry: WorkspacePatternGeometry, rows: GradeRow[]): DeskCommit {
  if (new Set(rows.map((r) => r.size)).size !== rows.length)
    throw Error('Duplicate size selection.');
  const registered = rows.flatMap((row) =>
    row.shapes.flatMap((s) =>
      s.studio && s.after ? [{ model: s.studio, size: row.size, outline: s.after }] : [],
    ),
  );
  let updated = registered.length ? storeContourGrades(geometry, registered) : geometry;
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
          if (!s || s.studio) return p;
          if (JSON.stringify(p.grades?.[row.size]) !== JSON.stringify(s.before))
            throw Error('Size ' + row.size + ' changed.');
          return { ...p, grades: { ...p.grades, [row.size]: s.after! } };
        }),
      };
    } else throw Error('No size document.');
  }
  return { geometry: updated, range };
}
