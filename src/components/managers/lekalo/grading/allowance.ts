import { inside, staysInside } from './containment';
import { notchChanges, notchSources } from './allowance-notches';
import { importedRegistration } from './allowance-registration';
import { transferNotches, type NotchQuestion } from './allowance-stations';
import type { GradeArtwork } from '../fixture';
import { gradeScene } from './view';
import { remapAllowanceMarks, type AllowanceMarkTrace } from './marks';
import type { AllowanceProfile } from '../seam-allowance';
import { remapCorners, type AllowanceConfirmation } from './allowance-match';
import { shirtHasUnverifiedStitchContour } from '../sewing';
import { allowanceRule, cutFromNet, gradedSewing } from './allowance-rule';
import {
  applyGradeOverlays,
  gradeDimensionsOf,
  gradeRow,
  sameGradeOutline,
  saveGradeSheet,
  saveGradeOutlines,
} from './document';
import { readPieceGrading, type GradeEditPreview, type PieceGrading } from './operations';

type Choice =
  | { master: 'cut'; mm: number }
  | { master: 'sewing'; profile: AllowanceProfile }
  | { master: 'independent' };

export class AllowanceNotchDecision extends Error {
  constructor(
    readonly source: PieceGrading,
    readonly size: string,
    readonly questions: NotchQuestion[],
    readonly cut: readonly import('../fixture').ShirtPoint[],
    readonly profile: AllowanceProfile,
  ) {
    super('Notch position cannot be matched automatically. Review the stitching.');
  }
}
export type NotchApproval = { review: AllowanceNotchDecision; accepted: ReadonlySet<number> };
export function previewAllowance(
  model: PieceGrading,
  size: string,
  choice: Choice,
  physicalArtwork?: GradeArtwork,
  confirmation?: AllowanceConfirmation,
  approval?: NotchApproval,
): GradeEditPreview {
  const { fixture, workspace, sheet } = model;
  const id = sheet.pieceId;
  const ring = model.rings.get(size);
  const row = sheet.rows.find((r) => r.size === size);
  if (
    !ring ||
    model.stale.has(size) ||
    sheet.locked.includes(size) ||
    sheet.base === size ||
    sheet.projectSize === size ||
    sheet.constant
  )
    throw new Error('Choose an unlocked graded size with verified matches.');
  if (row?.facing || workspace.symmetryLinks?.some((link) => link.a === id || link.b === id))
    throw new Error('Review the linked facing or mirror before editing its allowance.');
  if (shirtHasUnverifiedStitchContour(fixture, id))
    throw new Error('Verify the sewing contour first.');
  const art = fixture.gradeArtwork?.get(id)?.get(size);
  const prior = art?.sewing;
  if (choice.master !== 'cut' && !prior?.length)
    throw new Error('No sewing contour in this size. Choose Cut to create it.');
  const rule = allowanceRule.parse(choice.master === 'cut' ? choice : { ...choice, sewing: prior });
  const registration =
    ring.bindings.size && !confirmation && rule.master === 'sewing'
      ? importedRegistration(model, size, rule, () => cutFromNet(rule.sewing, rule.profile))
      : undefined;
  if (registration && rule.master === 'sewing') rule.registration = registration.source;
  const cut =
    registration?.outline ??
    (rule.master === 'sewing' ? cutFromNet(rule.sewing, rule.profile) : ring.outline);
  const sewing = gradedSewing(rule, cut);
  const newCut = !sameGradeOutline(cut, ring.outline);
  const newSeam = !sameGradeOutline(sewing, prior);
  const notches = art?.features?.notches ?? [];
  if (
    approval &&
    (!newCut ||
      !registration ||
      approval.review.source !== model ||
      approval.review.size !== size ||
      rule.master !== 'sewing' ||
      JSON.stringify(approval.review.profile) !== JSON.stringify(rule.profile) ||
      !sameGradeOutline(approval.review.cut, cut))
  )
    throw Error('The cut changed. Review the notches again.');
  if (
    rule.master === 'independent' &&
    row?.allowance?.master === 'sewing' &&
    row.allowance.notchOrigins?.some((n) => n.reviewed)
  )
    rule.reviewCut = row.allowance.registration?.cut;
  if (newCut && registration && art?.features) {
    // These are the fixed marks from the imported piece. Authored path
    // bindings are remapped independently after applying the overlay.
    const f = art.features;
    const lost = (p: (typeof cut)[number]) => inside(p, ring.outline) && !inside(p, cut);
    const clipped = (p: (typeof cut)[number], q: (typeof cut)[number]) =>
      staysInside(p, q, ring.outline) && !staysInside(p, q, cut);
    if (
      f.drills.some((d) => lost(d.at)) ||
      f.pointMarks?.some((d) => lost(d.at)) ||
      [f.grain, f.fold, ...(f.savedFoldAxes ?? [])].some((a) => a && clipped(a.a, a.b)) ||
      f.internal.some((line) =>
        line.pts.some((p, i, v) => lost(p) || ((i > 0 || line.closed) && clipped(v.at(i - 1)!, p))),
      )
    )
      throw Error('This width would cut through a mark or internal line. Increase the allowance.');
  }
  const bound = row?.allowance?.notchCuts;
  if (newSeam && row?.allowance?.notchOrigins?.some((n) => n.reviewed))
    throw Error('Return the notches to the original cut before changing the stitching.');
  if (row?.allowance?.notchOrigins)
    rule.notchOrigins = newSeam
      ? row.allowance.notchOrigins.map((n) => ({ ...n, station: undefined, reviewed: undefined }))
      : row.allowance.notchOrigins;
  if (newSeam && notches.length && !bound && notches.some((n) => n.seamSourceAt))
    throw Error('Review the notches already linked to stitching.');
  if (bound || (newSeam && notches.length))
    rule.notchCuts = bound ?? notches.map(({ at }) => ({ ...at }));
  if (rule.notchCuts && !rule.notchOrigins && notches.some((n) => n.authoredGroup))
    rule.notchOrigins = notchSources(notches);
  const marks = sheet.marks?.filter((m) => m.size === size) ?? [];
  const replaced = new Set(
    marks.flatMap((m) => (m.kind === 'notches' && m.replace ? [m.replace.index] : [])),
  );
  if (
    ((newCut || newSeam) && art?.darts?.length) ||
    (newSeam && marks.some((m) => m.kind === 'notches'))
  )
    throw new Error('Review the graded marks before rebuilding the allowance.');
  if (
    newCut &&
    (row?.splits?.length ||
      workspace.grading?.dependencies?.some((d) =>
        [d.lead, d.follow].some((t) => t.pieceId === id && t.size === size),
      ) ||
      sheet.prints?.some((p) => p.size === size) ||
      workspace.grading?.fasteners?.some((p) =>
        [p.a, p.b].some((t) => t.pieceId === id && t.size === size),
      ))
  )
    throw new Error('Review matched cut points and artwork before replacing this cut.');
  if (
    (newCut || newSeam) &&
    workspace.grading?.sheets.some((s) =>
      s.rows.some(
        (r) =>
          r.facing?.sourceId === id && r.facing.sourceSize === size && r.facing.state === 'follow',
      ),
    )
  )
    throw new Error('Freeze the linked facing before changing its source line.');
  const remap = newCut && ring.bindings.size > 0;
  if (confirmation && !remap) throw Error('The cut changed. Review the corner again.');
  const registered =
    registration?.sheet ?? (remap ? remapCorners(model, size, rule, cut, confirmation) : sheet);
  const gradeArtwork = new Map(fixture.gradeArtwork);
  let kept = 0;
  if (newCut && notches.length && art?.features) {
    const transfer = transferNotches(notches, row?.allowance, sewing, ring.outline, cut, rule);
    if (transfer.questions.length && rule.master === 'sewing') {
      const questions = transfer.questions;
      if (questions.some((q) => replaced.has(q.index)))
        throw Error(
          'A notch rule hides the original mark. Review the rule before changing the allowance.',
        );
      if (
        !approval ||
        approval.accepted.size !== questions.length ||
        questions.some((q) => !approval.accepted.has(q.index)) ||
        JSON.stringify(questions) !== JSON.stringify(approval.review.questions)
      )
        throw new AllowanceNotchDecision(model, size, questions, cut, rule.profile);
    } else if (approval) throw Error('The notches changed. Review the cut again.');
    rule.notchCuts = transfer.targets;
    rule.notchOrigins = transfer.origins;
    gradeArtwork.set(
      id,
      new Map(gradeArtwork.get(id)).set(size, {
        ...art,
        features: { ...art.features, notches: transfer.raw },
      }),
    );
  }
  const target = gradeRow(registered, size, {
    allowance: rule,
    ...(newCut && {
      original: row?.original ?? [...ring.outline],
      lineage: undefined,
      derived: undefined,
    }),
  });
  const next = saveGradeOutlines(workspace, target, newCut ? new Map([[size, cut]]) : new Map());
  const gradeContours = new Map(fixture.gradeContours);
  const gradeDimensions = new Map(fixture.gradeDimensions);
  if (newCut) {
    gradeContours.set(id, new Map(gradeContours.get(id)).set(size, cut));
    gradeDimensions.set(id, new Map(gradeDimensions.get(id)).set(size, gradeDimensionsOf(cut)));
  }
  const updated = applyGradeOverlays(
    { ...fixture, gradeContours, gradeDimensions, gradeArtwork },
    next,
  );
  let layer = readPieceGrading(updated, next, id);
  if (layer.stale.has(size) || layer.rings.get(size)?.bindings.size !== ring.bindings.size)
    throw new Error('Review matched cut points before changing the allowance.');
  const shifted: AllowanceMarkTrace[] = [];
  if (newCut || newSeam) {
    const change = notchChanges(notches, newCut ? rule.notchCuts : undefined, replaced);
    kept = change.kept;
    shifted.push(...change.shifted);
  }
  if ((newCut || newSeam) && marks.length) {
    const moved = remapAllowanceMarks(
      gradeScene(model),
      gradeScene(layer),
      size,
      sewing,
      physicalArtwork,
    );
    shifted.push(...moved.shifted);
    kept += moved.keptNotches;
    layer = readPieceGrading(
      updated,
      saveGradeSheet(next, { ...layer.sheet, marks: moved.marks }),
      id,
    );
  }
  return {
    model,
    pointId: confirmation?.review.corners[0]?.anchor ?? '',
    targets: [size],
    pieces: [id],
    changes: new Map(),
    layer,
    allowancePreview: {
      size,
      line: newCut ? 'cut' : newSeam ? 'sewing' : undefined,
      before: newCut ? ring.outline : newSeam ? prior : undefined,
      after: newCut ? cut : newSeam ? sewing : undefined,
      inset: rule.master === 'cut' ? rule.mm : undefined,
      shifted,
      matched: remap ? ring.bindings.size : 0,
      kept,
      moved: shifted.filter((m) => m.kind === 'notches').length,
      drills: newCut || newSeam ? marks.filter((m) => m.kind === 'drills').length : 0,
      internal: newCut || newSeam ? marks.filter((m) => m.kind === 'internal').length : 0,
    },
  };
}

export function previewAllowanceArtwork(
  draft: GradeEditPreview | undefined,
  art: ReturnType<typeof import('./layers').gradeArtwork>,
) {
  if (!draft?.sewingPreview?.size) return art;
  const result = new Map(art);
  for (const [size, sewing] of draft.sewingPreview) {
    result.set(size, { ...art.get(size), sewing });
  }
  return result;
}
