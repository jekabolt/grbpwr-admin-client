import { dist, lerp, project, pathOf, signedArea } from 'lib/grade-map/geom';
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
  return out;
}

// Imported legacy defects remain visible to the cutter. Only new invalid
// geometry on affected pieces prevents a draft or a grade from being saved.
export function checkChangedPieces(
  before: ShirtFixture,
  after: ShirtFixture,
  ids: ReadonlySet<string>,
) {
  const found = inspectPieces(after, ids).filter(
    (v) => v.level === 'blocked' || (v.level === 'check' && v.title === 'Fold back allowance'),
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
  plan: ContourPlan,
  skipped: ReadonlySet<string>,
  tolerance: Tolerance,
) {
  const f = plan.candidate;
  const out = inspectPieces(f);
  const first = f.pieces[0]!.pieceId;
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
        title: s.name,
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
function dimensions(points: readonly Point[]) {
  const pts = [...points];
  if (pts.length > 1 && dist(pts[0]!, pts.at(-1)!) < 0.001) pts.pop();
  return { pts, area: Math.abs(signedArea(pts)), length: pathOf(pts, true)?.total ?? 0 };
}

// Equal perimeter and area alone cannot detect a mirrored asymmetric piece.
// Compare in the written sheet frame. A DXF reader may reverse winding,
// start at a different vertex or densify a straight section.
export function sameCut(a: Point[], b: Point[]) {
  const x = dimensions(a),
    y = dimensions(b);
  if (
    !x.length ||
    !y.length ||
    Math.abs(x.area - y.area) >= Math.max(0.5, x.length * 0.02) ||
    Math.abs(x.length - y.length) >= 0.1
  )
    return false;
  const near = (p: Point, q: Point) => dist(p, q) <= 0.025;
  if (x.pts.length === y.pts.length) {
    const j = y.pts.findIndex((v) => near(v, x.pts[0]!));
    if (
      j >= 0 &&
      [1, -1].some((step) =>
        x.pts.every((p, i) => near(p, y.pts[(j + step * i + y.pts.length) % y.pts.length]!)),
      )
    )
      return true;
  }
  function follows(source: Point[], dest: Point[]) {
    const path = pathOf(dest, true);
    return (
      !!path &&
      source.every(
        (v, i) =>
          project(path, v).d <= 0.025 &&
          project(path, lerp(v, source[(i + 1) % source.length]!, 0.5)).d <= 0.025,
      )
    );
  }
  return follows(x.pts, y.pts) && follows(y.pts, x.pts);
}
export function checkDxf(f: ShirtFixture, source: ShirtDxfSource) {
  const job = shirtPatternWriteJob(f, source);
  const { dxfText, plan } = writeDxfDetailed(job);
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
