import { misplacedMarks, needsCut } from './native-marks';
import { roleChoices } from './seam-role';
import { importReview } from './import-review';
import { pathOf } from 'lib/grade-map/geom';
import { sameCut } from './outline-readback';
export { sameCut } from './outline-readback';
import { verifiedPatternDxf } from './desk-export-check';
import { drawingFromDxf } from './vendor/lib/pattern-export/drawing';
import { shirtPatternWriteJob } from './export-pattern';
import type { ShirtDxfSource } from './export-project';
import type { ShirtFixture, ShirtPoint as Point } from './fixture';
import { productionLayers } from './production-layers';
import { checkShirtSize } from './size-range';
import { shirtSeamCheckGeometry } from './sewing';
import { assertPatternOutline, assertPatternLayers, LayerError } from './outline-quality';
import { closedDartPreview } from './canvas-display';
import { allowanceLayout, projectAllowance } from './seam-allowance';
import { inspectCornerFold, cornerFoldToleranceMm } from './corner-fold-check';
import { markPath } from './pattern-marks';
import { material } from './desk-fit';
import { assertRules } from './desk-rules';
import { mm, signed, type ContourPlan } from './contour-review';
import type { Tolerance } from './contour-seams';

export type Finding = {
  level: 'check' | 'blocked' | 'ok';
  id: string;
  title: string;
  why: string;
  paths?: Point[][];
  mark?: string;
  markIndex?: number;
  seam?: string;
  noTarget?: boolean;
  peer?: string;
};
const issue = (e: unknown) => (e instanceof Error ? e.message : String(e));
function inspectPieces(f: ShirtFixture, ids?: ReadonlySet<string>) {
  const out: Finding[] = [];
  for (const p of f.pieces) {
    const id = p.pieceId;
    if (ids && !ids.has(id)) continue;
    try {
      const piece = f.tableProjection.pieces.find((item) => item.pieceId === id);
      if (!piece) throw Error('Missing production piece.');
      const { cut, seam: sew, features: feature, pendingCut } = productionLayers(f, piece);
      if (pendingCut)
        out.push({ id, title: 'Cut edge', level: 'blocked', why: needsCut, paths: [cut] });
      if (!pendingCut && feature) {
        for (const item of misplacedMarks({ cut, seam: sew, notches: feature.notches })) {
          out.push({
            id,
            title: 'Imported notch',
            mark: item.key,
            markIndex: item.index,
            level: 'blocked',
            why: item.why,
            paths: [[item.n.at], [item.n.at, item.q]],
          });
        }
      }
      if (feature?.grain?.recenteredNative)
        out.push({
          id,
          title: 'Grainline',
          level: 'check',
          why: 'Grain arrow moved inside. Direction unchanged.',
          paths: [[feature.grain.a, feature.grain.b]],
        });
      assertPatternLayers(cut, sew);
      const profile = f.allowanceProfiles?.get(id);
      if (!sew) {
        out.push({
          id,
          title: 'Stitch line',
          level: 'check',
          why: f.unverifiedStitchContours.has(id)
            ? 'Verify the stitching line before cutting.'
            : 'Cut only · sewing and allowances unverified',
        });
      }
      if (profile) {
        const { ring } = material(f, id);
        const fold = feature?.fold ?? undefined;
        if (!f.authoredFinishes?.has(id)) {
          const allowance = projectAllowance(ring, profile, fold);
          assertPatternOutline(allowance.cut, allowance.cut);
        }
        const layout = allowanceLayout(ring, fold);
        for (const entry of profile.corners) {
          if (!entry.kind.startsWith('foldback-')) continue;
          const corner = layout.corners.find((c) => c.at === entry.at);
          if (!corner) throw Error('Missing allowance corner.');
          const report = inspectCornerFold(
            layout,
            corner,
            profile,
            cut,
            entry.kind === 'foldback-before' ? 'before' : 'after',
          );
          const gap = Math.max(report.gap?.mm ?? 0, report.overhang?.mm ?? 0);
          if (gap > cornerFoldToleranceMm || report.limited || report.tangentApproximation)
            out.push({
              id,
              level: 'check',
              title: 'Fold back allowance',
              why:
                gap > cornerFoldToleranceMm
                  ? 'Fold gap ' + mm(gap)
                  : 'Check the folded corner manually.',
              paths: [[corner.point]],
            });
        }
      }
      const darts =
        f.authoredDarts?.filter((d) => d.dart.pieceId === id && d.dart.kind === 'edge') ?? [];
      if (darts.length) {
        const flat = closedDartPreview(f, id, cut);
        if (!flat?.outline || darts.some((d) => !flat.closed.has(d.dart.id)))
          throw Error('The edge darts do not close. Check both legs.');
        assertPatternOutline(flat.outline, flat.outline);
        out.push({
          id,
          level: 'ok',
          title: 'Closed darts',
          why: darts.length + ' closed',
          paths: [[...flat.outline, flat.outline[0]!]],
        });
      }
      for (const mark of f.authoredPatternMarks ?? [])
        if (mark.mode === 'notch' && mark.pieceId === id && !markPath(f, mark).length)
          throw Error('A notch lost its contour anchor.');
      out.push({
        id,
        level: 'ok',
        title: 'Outline',
        why:
          'Cut ' +
          mm(pathOf(cut, true)!.total) +
          (sew ? ' · stitch ' + mm(pathOf(sew, true)!.total) : ''),
      });
    } catch (e) {
      out.push({
        id,
        level: 'blocked',
        title: 'Outline',
        why: issue(e),
        paths: e instanceof LayerError ? e.paths : undefined,
      });
    }
  }
  return out;
}

// Loading a damaged source must still allow inspection and repair.
export function openingWarning(fixture: ShirtFixture) {
  const blocked = inspectPieces(fixture).filter((item) => item.level === 'blocked');
  const first = blocked[0];
  if (!first) return;
  return [
    fixture.pieceDisplayNames.get(first.id) ?? first.id,
    first.why,
    blocked.length > 1 ? '+' + (blocked.length - 1) + ' more' : undefined,
    'Review before export.',
  ]
    .filter(Boolean)
    .join(' · ');
}

// Imported legacy defects remain visible to the cutter. Only new invalid
// geometry on affected pieces prevents a draft or a grade from being saved.
export function checkChangedPieces(
  before: ShirtFixture,
  after: ShirtFixture,
  ids: ReadonlySet<string>,
) {
  const found = inspectPieces(after, ids).filter(
    (v) =>
      (v.level === 'blocked' && v.title !== 'Imported notch' && v.title !== 'Cut edge') ||
      (v.level === 'check' && v.title === 'Fold back allowance'),
  );
  if (!found.length) return [];
  const existing = inspectPieces(before, new Set(found.map((v) => v.id)));
  const added = found.filter(
    (v) =>
      !existing.some(
        (old) =>
          old.id === v.id && old.level === v.level && old.why === v.why && old.title === v.title,
      ),
  );
  const describe = (v: Finding) => (after.pieceDisplayNames.get(v.id) ?? v.id) + ' · ' + v.why;
  const blocked = added.find((v) => v.level === 'blocked');
  if (blocked) throw Error(describe(blocked));
  return added.map(describe);
}

export function inspectPattern(
  plan: ContourPlan | Pick<ContourPlan, 'candidate' | 'geometry' | 'edits' | 'rules' | 'poms'>,
  skipped: ReadonlySet<string>,
  tolerance: Tolerance,
) {
  const f = plan.candidate;
  const out = inspectPieces(f);
  if (!f.canonicalShirt && !f.gradedShirt && f.sourceSizeTokens.length) {
    for (const { pieceId: id } of f.pieces) {
      const review = importReview(f, id, plan.geometry?.symmetryLinks);
      if (review.reason || plan.edits?.[id]?.importStamp !== review.stamp)
        out.push({
          id,
          title: 'Scale and cutting',
          level: 'check',
          why: review.description + ' · ' + (review.reason ?? 'Confirm in Cutting & materials.'),
        });
    }
  }
  const first = f.pieces[0]!.pieceId;
  if (!f.seams.length && f.pieces.length > 1)
    out.push({
      id: first,
      level: 'check',
      title: 'Assembly not checked',
      why: 'No seams assigned. Select two edges in Sewing and confirm the seam role.',
    });
  try {
    assertRules(f, plan.rules, plan.poms);
  } catch (e) {
    out.push({ id: first, level: 'blocked', title: 'Construction locks', why: issue(e) });
  }
  try {
    for (const c of checkShirtSize(f, tolerance.unit, tolerance.limit)) {
      const s = c.seam;
      const id = s.sideA.pieceId,
        peer = s.sideB.pieceId;
      const paths = shirtSeamCheckGeometry(f, s)
        ?.sides.flat()
        .filter((v) => v.pieceId === id)
        .map((v) => [...v.samples]);
      const excluded = skipped.has(s.id);
      const noTarget = c.report.source === 'No target';
      out.push({
        id,
        peer,
        seam: s.id,
        noTarget,
        title: s.constructionRole
          ? s.name +
            ' · ' +
            roleChoices(
              f.pieceDisplayNames.get(id) ?? id,
              f.pieceDisplayNames.get(peer) ?? peer,
            ).find((v) => v.value === s.constructionRole)!.label
          : s.name,
        paths,
        level:
          excluded ||
          c.lengthDeltaMm == null ||
          c.lengthIssue ||
          c.notchIssue ||
          (!noTarget && c.report.length === 'NOT CHECKED')
            ? 'check'
            : 'ok',
        why: excluded
          ? 'Excluded from seam checks'
          : c.notchIssue ??
            (c.lengthDeltaMm == null
              ? 'Stitch lengths unavailable'
              : noTarget
                ? 'Length difference ' + mm(Math.abs(c.lengthDeltaMm)) + ' · no ease target'
                : c.report.length === 'NOT CHECKED'
                  ? 'Check seam target'
                  : 'Off plan ' + signed(c.lengthDeltaMm) + ' · ' + c.notchCount + ' notch pairs'),
      });
    }
  } catch (e) {
    out.push({ id: first, title: 'Seams', level: 'blocked', why: issue(e) });
  }
  const weight = { blocked: 0, check: 1, ok: 2 };
  return out.sort((a, b) => weight[a.level] - weight[b.level]);
}
export function checkDxf(f: ShirtFixture, source: ShirtDxfSource) {
  const job = shirtPatternWriteJob(f, source);
  const { dxfText, plan } = verifiedPatternDxf(job);
  const model = drawingFromDxf(new TextEncoder().encode(dxfText).buffer, source.fileName, 'mm');
  const cuts = model.strokes
    .filter((s) => s.closed && s.kind === 'cut')
    .map((s) => s.pts.map(([x, y]) => ({ x, y })));
  const count = cuts.length;
  if (!count || !plan.blocks.length) throw Error('DXF contains no cut outlines.');
  for (const piece of plan.blocks) {
    for (const loop of [piece.cut, ...piece.cutLoops]) {
      const points = loop.map((p) => {
        const [x, y] = model.mapSourceMm(p.x, p.y);
        return { x, y };
      });
      const index = cuts.findIndex((v) => sameCut(points, v));
      if (index < 0)
        throw Error(piece.displayName + ' · cut shape, area or perimeter changed on DXF readback.');
      cuts.splice(index, 1);
    }
  }
  if (cuts.length) throw Error('DXF contains extra cut outlines. Check holes and layers.');
  return count;
}
