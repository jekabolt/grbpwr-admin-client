import { dist, lerp, pathOf, pointInRing, project, signedArea } from 'lib/grade-map/geom';
import { allowanceCutPoint } from '../seam-allowance';
import type { GradeArtwork, ShirtPoint } from '../fixture';
import { anchorIndices, type BoundOutline } from './contour';
import { gradeSheetSchema, saveGradeSheet, type MarkRule } from './document';
import type { GradeEditPreview, PieceGrading } from './operations';
import { closestSegment } from './stations';
import { gradeScene, type GradeScene } from './view';
import { lineBounds, linePivot, moveInternal, sameLine } from './internal';
import { gradeDart, sourceDart } from './dart';
import { gradeTurn, verifyTurn } from './turn';
import { gradePleat, pleatGroup, pleatFrame } from './pleat';
import { notchGeometry, notchRef, placeNotch, sameNotch } from './notches';
import { notchTrace } from './allowance-notches';
import { guidePosition } from './mark-guides';

type Artwork = ReadonlyMap<string, GradeArtwork>;
type Features = NonNullable<GradeArtwork['features']>;
type Placement = MarkRule['placement'];
export type MarkSelection = Pick<MarkRule, 'kind' | 'size'> & { index: number };
export function markRef(
  art: GradeArtwork | undefined,
  kind: MarkRule['kind'],
  index: number,
): MarkRule['from'] {
  const m = art?.features?.[kind][index];
  if (!m) throw new Error('Review the selected mark.');
  if (art?.fastenerMarks?.has(m)) throw new Error('Edit the pair in Fasteners.');
  if (m.kind === 'internal') {
    const group = pleatGroup(art!.features!.internal, index);
    if (m.label?.startsWith('pleat:') && (!group || group[0].index !== index))
      throw new Error('Review the complete pleat before grading.');
    const dart = sourceDart(art, index);
    if (['draft-cad:dart', 'draft-cad:fish-eye'].includes(m.label ?? '') && !dart)
      throw new Error('Review the source dart before grading.');
    if (
      dart?.dart.kind === 'edge' &&
      ((dart.dart.style === 'keep-edge' && !dart.dart.fixedMouth) || dart.dart.blend)
    )
      throw new Error('This dart changes the cut. Review the graded opening first.');
    return {
      index,
      markId: dart?.dart.id,
      fixedMouth: dart?.dart.kind === 'edge' ? dart.dart.fixedMouth : undefined,
      at: group ? pleatFrame(group).center : lineBounds(m.pts).center,
      line: {
        allowance: m.authoredTurnAllowance,
        group,
        points: m.pts,
        closed: m.closed,
        label: m.label,
        quadratic: m.authoredQuadratic ? [...m.authoredQuadratic] : undefined,
      },
    };
  }
  if (m.kind === 'notch') {
    return notchRef(art!.features!.notches, index);
  }
  if (art?.darts?.some((d) => d.drills.some((q) => dist(q, m.at) < 1e-6)))
    throw new Error('Use the dart rule to move its drill.');
  return { index, at: m.at, form: m.form, diameter: m.sizeMm };
}

function witness(art: GradeArtwork | undefined, kind: MarkRule['kind'], ref: MarkRule['from']) {
  const actual = markRef(art, kind, ref.index);
  if (
    dist(actual.at, ref.at) > 1e-6 ||
    actual.markId !== ref.markId ||
    actual.fixedMouth !== ref.fixedMouth ||
    actual.form !== ref.form ||
    actual.diameter !== ref.diameter ||
    !sameNotch(actual, ref) ||
    !sameLine(actual.line, ref.line) ||
    !!actual.segment !== !!ref.segment ||
    actual.segment?.some((p, i) => dist(p, ref.segment![i]) > 1e-6)
  )
    throw new Error('Mark changed. Confirm the match again.');
}

export function pathStation(ring: BoundOutline, p: Extract<Placement, { mode: 'path' }>) {
  const ids = anchorIndices(ring),
    a = ids.get(p.start),
    b = ids.get(p.end);
  if (a === undefined || b === undefined || a === b) throw new Error('Choose two matched points.');
  const pts = ring.outline;
  const step = signedArea(pts) < 0 === p.clockwise ? 1 : -1;
  const path = [pts[a]];
  let total = 0;
  for (let i = a; i !== b; ) {
    const next = (i + step + pts.length) % pts.length;
    total += dist(pts[i], pts[next]);
    path.push(pts[next]);
    i = next;
  }
  const mm =
    p.measure === 'fraction' ? total * p.value : p.measure === 'end' ? total - p.value : p.value;
  if (total <= 1e-6 || !Number.isFinite(mm) || mm < 0 || mm > total)
    throw new Error('Distance outside the ' + total.toFixed(2) + ' mm cut.');
  let rest = mm;
  for (let i = 1; i < path.length; i++) {
    const length = dist(path[i - 1], path[i]);
    if (length > 0 && rest <= length + 1e-8)
      return {
        at: lerp(path[i - 1], path[i], Math.min(1, rest / length)),
        total,
        mm,
        points: path,
        segmentEnd: i,
      };
    rest -= length;
  }
  throw new Error('Empty cut interval.');
}

function edgeAngle(outline: readonly ShirtPoint[], at: ShirtPoint, threshold: number) {
  const near = closestSegment(outline, at);
  if (!near || near.distance > threshold)
    throw new Error('Notch is off the cut. Review the position.');
  const a = outline[near.index],
    b = outline[(near.index + 1) % outline.length];
  const sign = signedArea(outline) < 0 ? -1 : 1;
  return Math.atan2(sign * (b.y - a.y), sign * (b.x - a.x));
}

function position(
  scene: GradeScene,
  rule: MarkRule,
  prior?: GradeArtwork['darts'],
  sewing = scene.fixture.gradeArtwork?.get(scene.sheet.pieceId)?.get(rule.size)?.sewing,
) {
  const { size, placement: p, from } = rule;
  const ring = scene.rows.get(size)?.ring;
  if (!ring) throw new Error('Missing target cut.');
  const path = p.mode === 'path' ? pathStation(ring, p) : undefined;
  const origin =
    p.mode === 'point'
      ? ring.anchors.get(p.start)
      : from.line && !from.line.group
        ? linePivot(from.line, rule.shape)
        : from.at;
  if (!origin) throw new Error('Match the grade point.');
  const at =
    p.mode === 'path'
      ? path!.at
      : p.mode === 'guides'
        ? guidePosition(scene, size, p).at
        : { x: origin.x + p.offset.x, y: origin.y + p.offset.y };
  if (!Number.isFinite(at.x) || !Number.isFinite(at.y)) throw new Error('Invalid mark position.');
  if (rule.kind === 'internal') {
    if (!from.line) throw new Error('Choose a line.');
    if (from.line.allowance || rule.replace?.line?.allowance) {
      const internal = gradeTurn(rule, ring.outline, sewing, path?.points);
      return { at: lineBounds(internal.pts).center, path, turn: 0, internal };
    }
    if (rule.pleat || from.line.group || rule.replace?.line?.group) {
      if (
        !rule.pleat ||
        !from.line.group ||
        (rule.replace && (!rule.replace.line?.group || rule.replace.line.label !== from.line.label))
      )
        throw new Error('Match the entire pleat to the same style.');
      return { at, path, turn: 0, pleat: gradePleat(scene.sheet.pieceId, rule, at, ring.outline) };
    }
    if (rule.dart) {
      if (rule.dart.id !== from.markId || rule.replace)
        throw new Error('Add the whole dart and its drills together.');
      const dart = gradeDart(scene, rule, at, path, prior);
      return { at: dart.at, path, turn: 0, internal: { pts: dart.pts }, dart };
    }
    if (from.markId || rule.replace?.markId) throw new Error('Edit this line as a dart.');
    return { at, path, turn: 0, internal: moveInternal(from.line, at, ring.outline, rule.shape) };
  }
  if (rule.kind === 'drills') {
    if (
      !pointInRing(at, ring.outline) &&
      (closestSegment(ring.outline, at)?.distance ?? Infinity) > 1e-6
    )
      throw new Error('Drill lies outside the cut.');
    return { at, path, turn: 0 };
  }
  const physical = scene.sheet.projectSize ?? scene.sheet.base;
  const base = scene.rows.get(physical)!.ring.outline;
  const turn = edgeAngle(ring.outline, at, 0.01) - edgeAngle(base, from.at, 0.5);
  const strokes = notchGeometry(rule, ring.outline, at, turn, sewing);
  return { at, path, turn, strokes };
}

export type AllowanceMarkTrace = {
  at: ShirtPoint;
  after: ShirtPoint;
  measured: readonly ShirtPoint[];
  line?: { points: readonly ShirtPoint[]; closed: boolean };
} & (
  | { kind: 'internal' | 'drills'; placement: Extract<Placement, { mode: 'path' }> }
  | (NonNullable<ReturnType<typeof notchTrace>> & { placement?: never })
);

// Point and XY marks stay on the fabric. A station along the cut instead
// keeps its distance or fraction, evaluated between the same two anchors.
function rebaseInteriorMark(
  before: GradeScene,
  after: GradeScene,
  rule: MarkRule,
  shifted: AllowanceMarkTrace[],
) {
  const { placement, from, replace, size } = rule;
  if (
    rule.kind === 'notches' ||
    rule.dart ||
    rule.pleat ||
    from.line?.allowance ||
    from.line?.group ||
    replace?.line?.allowance ||
    replace?.line?.group
  ) {
    throw Error('Review the dart, pleat or turn before changing the allowance.');
  }
  if (replace) {
    for (const scene of [before, after]) {
      witness(scene.fixture.gradeArtwork?.get(scene.sheet.pieceId)?.get(size), rule.kind, replace);
    }
  }
  const old = position(before, rule);
  let kept = rule;
  if (placement.mode === 'point') {
    const origin = after.rows.get(size)?.ring.anchors.get(placement.start);
    if (!origin) throw Error('Match the grade point for this mark.');
    const previous = before.rows.get(size)?.ring.anchors.get(placement.start);
    if (!previous || dist(previous, origin) > 0) {
      const offset = { x: old.at.x - origin.x, y: old.at.y - origin.y };
      kept = { ...rule, placement: { ...placement, offset } };
    }
  }
  // Rebuild against the new cut. This checks every segment including the
  // closing edge on pockets and concave sections between inside endpoints.
  const next = position(after, kept);
  if (placement.mode === 'path') {
    if (dist(old.at, next.at) > 1e-6) {
      const { points, segmentEnd } = next.path!;
      const measured =
        placement.measure === 'end'
          ? points.slice(segmentEnd).reverse()
          : points.slice(0, segmentEnd);
      if (dist(measured[measured.length - 1], next.at) > 1e-8) measured.push(next.at);
      shifted.push({
        kind: rule.kind,
        at: old.at,
        after: next.at,
        placement,
        measured,
        line: old.internal && { points: old.internal.pts, closed: !!from.line?.closed },
      });
    }
    return rule;
  }
  if (
    dist(old.at, next.at) > 1e-6 ||
    old.internal?.pts.some((p, i) => !next.internal?.pts[i] || dist(p, next.internal.pts[i]) > 1e-6)
  ) {
    throw Error('The mark would move. Check its anchor before changing the allowance.');
  }
  return kept;
}

// A change of width can move both ends of a measured interval. Recompute the
// stored distance/fraction from the original seam contacts, keeping its unit.
export function remapAllowanceMarks(
  before: GradeScene,
  after: GradeScene,
  size: string,
  sewing: readonly ShirtPoint[],
  source: GradeArtwork | undefined,
) {
  const ring = after.rows.get(size)!.ring;
  const invalid = 'Review graded marks. Match each notch to an unambiguous sewing edge.';
  let keptNotches = 0;
  const shifted: AllowanceMarkTrace[] = [];
  const marks = after.sheet.marks!.map((rule) => {
    if (rule.size !== size) return rule;
    const p = rule.placement;
    witness(source, rule.kind, rule.from);
    if (rule.kind !== 'notches') return rebaseInteriorMark(before, after, rule, shifted);
    if (p.mode !== 'path') throw new Error(invalid);
    let replace = rule.replace;
    if (replace) {
      const id = after.sheet.pieceId;
      witness(before.fixture.gradeArtwork?.get(id)?.get(size), rule.kind, replace);
      const updated = markRef(
        after.fixture.gradeArtwork?.get(id)?.get(size),
        rule.kind,
        replace.index,
      );
      if (
        updated.markId !== replace.markId ||
        updated.notchGroup?.id !== replace.notchGroup?.id ||
        updated.notchGroup?.shape !== replace.notchGroup?.shape
      )
        throw new Error(invalid);
      replace = updated;
    }
    const original = position(before, rule).strokes;
    if (!original?.length) throw new Error(invalid);
    const targets = original.map(({ seamSourceAt: q }) => {
      if (!q || sewing.some((v) => dist(q, v) < 1e-6)) throw new Error(invalid);
      const on = closestSegment(sewing, q);
      if (!on || on.distance > 1e-6) throw new Error(invalid);
      const at = allowanceCutPoint({ seg: on.index, q }, sewing, ring.outline);
      if (!at) throw new Error(invalid);
      return at;
    });
    const centre = targets.reduce(
      (sum, v) => ({ x: sum.x + v.x / targets.length, y: sum.y + v.y / targets.length }),
      { x: 0, y: 0 },
    );
    const path = pathOf(pathStation(ring, { ...p, value: 0 }).points, false);
    if (!path) throw new Error(invalid);
    const { s, d } = project(path, centre);
    if (d > 1e-6) throw new Error(invalid);
    const value =
      p.measure === 'fraction' ? s / path.total : p.measure === 'end' ? path.total - s : s;
    const updated = { ...rule, replace, placement: { ...p, value } };
    const moved = position(after, updated).strokes;
    if (
      !moved ||
      moved.length !== original.length ||
      moved.some(
        (stroke, i) =>
          !stroke.seamSourceAt ||
          dist(stroke.at, targets[i]) > 1e-6 ||
          dist(stroke.seamSourceAt, original[i].seamSourceAt!) > 1e-6,
      )
    )
      throw new Error(invalid);
    const trace = notchTrace(original, targets, rule.from.notchGroup?.shape);
    if (trace) shifted.push(trace);
    else keptNotches++;
    return updated;
  });
  return { marks, shifted, keptNotches };
}

export function checkMarkEdit(edit: GradeEditPreview) {
  const { model, changes } = edit;
  const { sheet } = model;
  if (!sheet.marks?.length || !changes.size) return;
  const sourceMoved = changes.has(sheet.projectSize ?? sheet.base);
  const scene = gradeScene(model, undefined, edit);
  const grouped = new Map<string, NonNullable<GradeArtwork['darts']>>();
  for (const rule of sheet.marks) {
    if (!changes.has(rule.size) && !sourceMoved) continue;
    try {
      const prior = grouped.get(rule.size) ?? [];
      if (rule.from.line?.allowance && sourceMoved) {
        const physical = sheet.projectSize ?? sheet.base;
        verifyTurn(
          rule.from.line,
          scene.rows.get(physical)?.ring.outline,
          scene.fixture.gradeArtwork?.get(sheet.pieceId)?.get(physical)?.sewing,
        );
      }
      if (rule.replace?.line?.allowance)
        verifyTurn(
          rule.replace.line,
          scene.rows.get(rule.size)?.ring.outline,
          scene.fixture.gradeArtwork?.get(sheet.pieceId)?.get(rule.size)?.sewing,
        );
      const after = position(scene, rule, prior, edit.sewingPreview?.get(rule.size));
      if (after.dart) grouped.set(rule.size, [...prior, after.dart.projected]);
      if (
        sourceMoved &&
        rule.kind === 'notches' &&
        (rule.size === sheet.base || sheet.locked.includes(rule.size))
      ) {
        const before = position(gradeScene(model), rule);
        if (Math.abs(Math.cos(after.turn - before.turn) - 1) > 1e-10)
          throw new Error('Protected notch direction.');
      }
    } catch (error) {
      throw new Error(
        sheet.pieceId +
          ' / ' +
          rule.size +
          ' · ' +
          rule.kind +
          ' ' +
          (rule.from.index + 1) +
          ' · ' +
          (error instanceof Error ? error.message : String(error)),
      );
    }
  }
}

function place(
  scene: GradeScene,
  rule: MarkRule,
  source: Features,
  target: Features,
  physical: string,
  prior?: GradeArtwork['darts'],
  sewing?: GradeArtwork['sewing'],
) {
  const { from, replace } = rule;
  const { at, path, strokes, internal: line, dart, pleat } = position(scene, rule, prior, sewing);
  const graded = { from: [physical], answered: true };
  if (pleat) {
    const internal = target.internal.slice();
    for (const [i, pts] of pleat.paths.entries()) {
      const m = source.internal[from.line!.group![i].index];
      internal[replace?.line?.group?.[i].index ?? internal.length] = {
        ...m,
        pts,
        graded,
        chain: undefined,
      };
    }
    return { features: { ...target, internal }, at, path, pleat };
  }
  if (rule.kind === 'internal' && line) {
    const internal = target.internal.slice();
    internal[replace?.index ?? internal.length] = {
      ...source.internal[from.index],
      ...line,
      chain: undefined,
      graded,
    };
    const drills = dart
      ? [
          ...target.drills,
          ...dart.projected.drills.map((p) => ({
            kind: 'drill' as const,
            origin: 'derived' as const,
            ranges: [],
            confidence: 1,
            at: p,
            form: 'circle' as const,
            sizeMm: 1.5,
            graded,
          })),
        ]
      : target.drills;
    return { features: { ...target, internal, drills }, at, path, dart, linePoints: line.pts };
  }
  if (rule.kind === 'drills') {
    const m = source.drills[from.index];
    const drills = target.drills.slice();
    drills[replace?.index ?? drills.length] = { ...m, at, graded, chain: undefined };
    return { features: { ...target, drills }, at, path };
  }
  if (!strokes) throw new Error('Review the notch.');
  const notches = placeNotch(rule, strokes, source.notches, target.notches, physical);
  return { features: { ...target, notches }, at, path };
}

export function markOverlay(scene: GradeScene, artwork: Artwork, marks = scene.sheet.marks) {
  const physical = scene.sheet.projectSize ?? scene.sheet.base;
  const source = artwork.get(physical);
  const result = new Map(artwork);
  const review = new Map<
    MarkRule,
    {
      at: ShirtPoint;
      path?: ReturnType<typeof pathStation>;
      linePoints?: readonly ShirtPoint[];
      dart?: ReturnType<typeof gradeDart>;
      pleat?: ReturnType<typeof gradePleat>;
    }
  >();
  const errors = new Map<MarkRule, string>();
  for (const rule of marks ?? []) {
    const { size, kind, from, replace } = rule;
    try {
      witness(source, kind, from);
      if (from.line?.allowance)
        verifyTurn(from.line, scene.rows.get(physical)?.ring.outline, source?.sewing);
      const origin = source!.features!;
      if (replace) witness(artwork.get(size), kind, replace);
      if (replace?.line?.allowance)
        verifyTurn(replace.line, scene.rows.get(size)?.ring.outline, artwork.get(size)?.sewing);
      const row = result.get(size);
      if (
        from.line?.allowance &&
        row?.features?.internal.some(
          (line, i) => line.authoredTurnAllowance && i !== replace?.index,
        )
      )
        throw new Error('Match the existing turn allowance.');
      const target = row?.features ?? {
        pieceLabel: origin.pieceLabel,
        materialLabel: origin.materialLabel,
        quantity: origin.quantity,
        grain: null,
        fold: null,
        internal: [],
        notches: [],
        drills: [],
      };
      const { features, at, path, dart, pleat, linePoints } = place(
        scene,
        rule,
        origin,
        target,
        physical,
        row?.darts,
        row?.sewing,
      );
      result.set(size, {
        ...row,
        features,
        ...(dart ? { darts: [...(row?.darts ?? []), dart.projected] } : {}),
      });
      review.set(rule, { at, path, dart, pleat, linePoints });
    } catch (e) {
      errors.set(rule, size + ' · ' + (e instanceof Error ? e.message : String(e)));
    }
  }
  return { artwork: result, review, errors };
}

export function markProtection(model: PieceGrading, selection: MarkSelection, size: string) {
  const { sheet } = model;
  if (size === (sheet.projectSize ?? sheet.base)) return 'Source';
  if (size === sheet.base) return 'Base';
  if (sheet.locked.includes(size)) return 'Locked';
  if (!model.rings.has(size) || model.stale.has(size)) return 'Check cut';
  if (
    sheet.marks?.some(
      (m) => m.size === size && m.kind === selection.kind && m.from.index === selection.index,
    )
  )
    return 'Has rule';
}

export function markPreview(
  model: PieceGrading,
  scene: GradeScene,
  artwork: Artwork,
  selection: MarkSelection,
  placement?: Placement,
  replaceIndex?: number,
  shape?: MarkRule['shape'],
  dart?: MarkRule['dart'],
  pleat?: MarkRule['pleat'],
  additional: readonly string[] = [],
) {
  const { sheet, workspace } = model;
  const { size, kind, index } = selection;
  const physical = sheet.projectSize ?? sheet.base;
  if (scene.sheet !== sheet || !scene.rows.has(size) || size === physical || size === sheet.base)
    throw new Error('Choose a non-base graded size.');
  if (sheet.locked.includes(size)) throw new Error('Unlock ' + size + ' first.');
  const keep = (sheet.marks ?? []).filter(
    (m) => !(m.kind === kind && m.size === size && m.from.index === index),
  );
  const prior = sheet.marks?.find(
    (m) => m.kind === kind && m.size === size && m.from.index === index,
  );
  if (placement && prior) {
    try {
      witness(artwork.get(physical), kind, prior.from);
      if (prior.replace && prior.replace.index === replaceIndex)
        witness(artwork.get(size), kind, prior.replace);
    } catch {
      throw new Error('Mark changed. Remove the old rule and match the new mark.');
    }
  }
  if (!placement && keep.length === (sheet.marks?.length ?? 0))
    throw new Error('No rule to remove.');
  if (placement && (model.stale.has(size) || model.stale.has(physical)))
    throw new Error('Review point bindings first.');
  const replace =
    placement && replaceIndex !== undefined
      ? markRef(artwork.get(size), kind, replaceIndex)
      : undefined;
  if (
    kind === 'drills' &&
    replace &&
    workspace.grading?.fasteners?.some((f) =>
      [f.a, f.b].some(
        (s) => s.pieceId === sheet.pieceId && s.size === size && s.match?.index === replace.index,
      ),
    )
  )
    throw new Error('Edit this drill with its fastener.');
  if (
    replace &&
    keep.some((m) => m.size === size && m.kind === kind && m.replace?.index === replace.index)
  )
    throw new Error('That mark already has a rule.');
  const rule = placement && {
    pleat,
    size,
    kind,
    shape,
    dart,
    from: markRef(artwork.get(physical), kind, index),
    placement,
    replace,
  };
  if (rule) keep.push(rule);
  const additions: MarkRule[] = [];
  if (additional.length) {
    if (!rule || replace || new Set([size, ...additional]).size !== additional.length + 1)
      throw Error('Choose distinct sizes for a new mark. Match replacements separately.');
    for (const extra of additional) {
      const skip = markProtection(model, selection, extra);
      if (skip || !scene.rows.has(extra)) throw Error(extra + ' · ' + (skip ?? 'Check cut'));
      // Replacement indices are private to each size. A batch adds only
      // the new drawing and never replaces an imported or local mark.
      additions.push({ ...rule, size: extra });
    }
    keep.push(...additions);
  }
  const overlay = markOverlay(scene, artwork, keep);
  if (rule && overlay.errors.has(rule)) throw new Error(overlay.errors.get(rule));
  for (const item of additions) if (overlay.errors.has(item)) throw Error(overlay.errors.get(item));
  const next = gradeSheetSchema.parse({ ...sheet, marks: keep.length ? keep : undefined });
  return {
    ...overlay,
    guides: placement?.mode === 'guides' ? guidePosition(scene, size, placement) : undefined,
    position: rule && overlay.review.get(rule),
    state: saveGradeSheet(workspace, next),
  };
}
