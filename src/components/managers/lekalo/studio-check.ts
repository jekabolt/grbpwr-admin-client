import { dist, pathOf, signedArea } from 'lib/grade-map/geom';
import { writeDxfDetailed } from 'lib/pattern-import/write';
import { drawingFromDxf } from './vendor/lib/pattern-export/drawing';
import { shirtPatternWriteJob } from './export-pattern';
import type { ShirtDxfSource } from './export-project';
import type { ShirtFixture, ShirtPoint as Point } from './fixture';
import { shownPrecisionCut } from './precision-pattern-preview';
import { checkShirtSize } from './size-range';
import { shirtSeamCheckGeometry, shirtConstructionFeatures, shirtStitchingContour } from './sewing';
import { assertPatternOutline } from './workspace-pieces';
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
  seam?: string;
  peer?: string;
};
const issue = (e: unknown) => (e instanceof Error ? e.message : String(e));
export function inspectPattern(
  plan: ContourPlan,
  skipped: ReadonlySet<string>,
  tolerance: Tolerance,
) {
  const f = plan.candidate;
  const out: Finding[] = [];
  const first = f.pieces[0]!.pieceId;
  for (const p of f.pieces) {
    const id = p.pieceId;
    try {
      const cut = shownPrecisionCut(f, p),
        sew = shirtStitchingContour(f, id);
      assertPatternOutline(cut, cut);
      if (sew) assertPatternOutline(sew, sew);
      const profile = f.allowanceProfiles?.get(id);
      const feature = shirtConstructionFeatures(f, id);
      if (!sew || f.unverifiedStitchContours.has(id)) {
        out.push({
          id,
          title: 'Stitch line',
          level: 'check',
          why: !sew
            ? 'Cut only · sewing and allowances unverified'
            : 'Verify the stitching line before cutting.',
        });
      }
      if (profile) {
        const { ring } = material(f, id);
        const fold = feature?.fold ?? undefined;
        const allowance = projectAllowance(ring, profile, fold);
        assertPatternOutline(allowance.cut, allowance.cut);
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
      out.push({ id, level: 'blocked', title: 'Outline', why: issue(e) });
    }
  }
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
      out.push({
        id,
        peer,
        seam: s.id,
        title: s.name,
        paths,
        level: excluded || c.lengthIssue || c.notchIssue ? 'check' : 'ok',
        why: excluded
          ? 'Excluded from seam checks'
          : c.notchIssue ??
            (c.lengthDeltaMm == null
              ? 'Stitch lengths unavailable'
              : 'Off plan ' + signed(c.lengthDeltaMm) + ' · ' + c.notchCount + ' notch pairs'),
      });
    }
  } catch (e) {
    out.push({ id: first, title: 'Seams', level: 'blocked', why: issue(e) });
  }
  const weight = { blocked: 0, check: 1, ok: 2 };
  return out.sort((a, b) => weight[a.level] - weight[b.level]);
}
function dimensions(points: readonly Point[]) {
  const pts = [...points];
  if (pts.length > 1 && dist(pts[0]!, pts.at(-1)!) < 0.001) pts.pop();
  return { area: Math.abs(signedArea(pts)), length: pathOf(pts, true)?.total ?? 0 };
}
export function checkDxf(f: ShirtFixture, source: ShirtDxfSource) {
  const job = shirtPatternWriteJob(f, source);
  const { dxfText } = writeDxfDetailed(job);
  const model = drawingFromDxf(new TextEncoder().encode(dxfText).buffer, source.fileName, 'mm');
  const cuts = model.strokes
    .filter((s) => s.closed && s.kind === 'cut')
    .map((s) => dimensions(s.pts.map(([x, y]) => ({ x, y }))));
  for (const piece of job.pieces) {
    const { area, length } = dimensions(piece.sizes[0]!.cut);
    const index = cuts.findIndex(
      (v) =>
        Math.abs(v.area - area) < Math.max(0.5, length * 0.02) && Math.abs(v.length - length) < 0.1,
    );
    if (index < 0)
      throw Error(piece.displayName + ' · cut area or perimeter changed on DXF readback.');
    cuts.splice(index, 1);
  }
  if (cuts.length) throw Error('DXF contains extra cut outlines. Check holes and layers.');
  return job.pieces.length;
}
