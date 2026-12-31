import { closestOnPolyline, areaOf } from 'lib/pattern-import/write/geom';
import { drillMarkOf } from 'lib/pattern-import/gate/drill-mark';
import { PATIMPORT } from 'lib/pattern-import/types';
import { PURPOSE } from 'lib/pattern-import/fabrics/scope';
import type { ShirtFixture } from './fixture';
import type { ShirtDxfSource } from './export-project';
import type { ProductionOptions } from './production-check';
import { issueTitle, nextStep, type ProductionIssue } from './production-issue';
import type { Finding } from './studio-check';
import { captureSizeRange } from './grading/size-archive';
import { productionLayers } from './production-layers';
import { pairNotches } from './production-pair';
import { misplacedMarks, needsCut } from './native-marks';
import { assertPatternLayers, LayerError } from './outline-quality';

export type WorkItem = {
  id: string;
  size: string;
  source: string;
  title: string;
  detail: string;
  role:
    | 'stitch'
    | 'cut'
    | 'grain'
    | 'mark'
    | 'contour'
    | 'material'
    | 'internal'
    | 'size'
    | 'seam'
    | 'piece';
  paths?: ProductionIssue['paths'];
  mark?: string;
  index?: number;
  seam?: string;
  release?: ProductionIssue;
  review?: boolean;
};

export function surveyPiece(fixture: ShirtFixture, id: string, draft: boolean, fabric: string) {
  const out: Omit<WorkItem, 'id' | 'source' | 'size'>[] = [];
  const piece = fixture.tableProjection.pieces.find((p) => p.pieceId === id);
  if (!piece)
    return [{ role: 'size' as const, title: 'Missing piece', detail: 'Check the size mapping.' }];
  try {
    const layers = productionLayers(fixture, piece);
    const { cut, seam, pendingCut, features } = layers;
    if (pendingCut) out.push({ role: 'cut', title: 'Missing cut', detail: needsCut });
    else if (!seam)
      out.push({
        role: 'stitch',
        title: 'One outline',
        detail: 'Decide whether the existing outline is the cut or the stitch line.',
      });
    if (!features?.grain)
      out.push({
        role: 'grain',
        title: 'No grainline',
        detail: 'Set the cutting direction on this piece.',
      });
    const slot = fixture.patternSlots?.get(id) ?? PURPOSE.main;
    if (draft && slot !== fabric)
      out.push({
        role: 'material',
        title: 'Different fabric',
        detail:
          slot.replace('TECH_CARD_BOM_PURPOSE_', '').toLowerCase() +
          ' · keep separate fabrics in the ZIP or check the material.',
      });
    const marks = misplacedMarks({
      cut,
      seam,
      pendingCut,
      notches: features?.notches ?? [],
    });
    for (const mark of marks) {
      out.push({
        role: 'mark',
        title: 'Notch ' + (mark.index + 1) + ' · ' + mark.d.toFixed(2) + ' mm off cut',
        detail: mark.why,
        mark: mark.key,
        index: mark.index,
        paths: [[mark.n.at], [mark.n.at, mark.q]],
      });
    }
    // Authored notches do not belong in the imported-mark decision list.
    // Use their effective anchor, including the generated allowance.
    if (!pendingCut) {
      const anchors = pairNotches(layers);
      for (const [index, n] of anchors.entries()) {
        if ((!n.off && !n.collision) || marks.some((m) => m.index === index)) continue;
        const nearest = closestOnPolyline(n.at, cut, true);
        const title =
          'Notch ' +
          (index + 1) +
          (n.off ? ' · ' + nearest.d.toFixed(2) + ' mm off cut' : ' · overlap');
        out.push({
          role: 'mark',
          title,
          detail: 'Check the notch on the finished cut. Review the mark in the pattern.',
          index,
          paths: n.off ? [[n.at], [n.at, nearest.q]] : [[n.at]],
          review: true,
        });
      }
    }
    // Warn about closed internal shapes even when an earlier error prevents
    // writing the DXF. Only the writer can certify the final layer-8 entities.
    for (const [index, line] of (features?.internal ?? []).entries()) {
      const p = line.pts;
      if (
        p.length < 3 ||
        (!line.closed && Math.hypot(p[0].x - p.at(-1)!.x, p[0].y - p.at(-1)!.y) > 0.5) ||
        drillMarkOf(line)
      )
        continue;
      const area = areaOf(p);
      if (area < PATIMPORT.nestedPieceMinMm2 || area > 0.45 * areaOf(cut)) continue;
      out.push({
        role: 'internal',
        index,
        title: 'Check inner outline',
        detail: (area / 100).toFixed(1) + ' cm² · check whether this belongs to a separate piece.',
        paths: [[...p, p[0]]],
        review: true,
      });
    }
    assertPatternLayers(cut, seam);
  } catch (e) {
    const paths = e instanceof LayerError ? e.paths : undefined;
    const at = paths?.find((p) => p.length === 1)?.[0];
    const message = e instanceof Error ? e.message : String(e);
    const gap =
      at && e instanceof LayerError && message.startsWith('Stitch line')
        ? closestOnPolyline(at, productionLayers(fixture, piece).cut, true).d
        : undefined;
    out.push({
      role: 'contour',
      title:
        gap !== undefined ? 'Stitch outside cut · ' + gap.toFixed(3) + ' mm here' : 'Check outline',
      detail: message,
      paths,
    });
  }
  return out;
}

export function productionSurvey(
  fixture: ShirtFixture,
  source: ShirtDxfSource,
  options: ProductionOptions,
  peers: ReadonlyMap<string, ShirtFixture>,
  checks: Finding[],
  issue?: ProductionIssue,
) {
  const active = fixture.projection.sizeToken;
  const drawings = new Map([[active, fixture], ...peers]);
  const rows: WorkItem[] = [];
  const file = (id: string) => {
    const sheet = /^sheet(\d+)_/.exec(id);
    return (
      (sheet && source.originals?.[Number(sheet[1])]?.file.name) ||
      (source.draft ? 'Pattern' : source.fileName)
    );
  };
  const expected = new Set([...fixture.sourceSizeTokens, ...fixture.sizeOptions, active]);
  for (const size of expected) {
    const drawing = drawings.get(size);
    const ids = new Set(drawing?.pieces.map((p) => p.pieceId));
    for (const [id, contours] of fixture.gradeContours) {
      if (fixture.ungradedIdentities.has(id) && size !== active) continue;
      if (!ids.has(id) && contours.has(size))
        rows.push({
          id,
          size,
          source: file(id),
          role: 'size',
          title: 'Missing piece',
          detail: 'The source contains this size. Check its mapping.',
        });
    }
    if (!drawing) {
      if (!rows.some((r) => r.size === size))
        rows.push({
          id: '',
          size,
          source: source.fileName,
          role: 'size',
          title: 'Size unavailable',
          detail: 'Check size coverage on the source sheets.',
        });
      continue;
    }
    for (const id of ids) {
      if (size !== active && fixture.ungradedIdentities.has(id)) continue;
      for (const row of surveyPiece(drawing, id, !!source.draft, options.scope.fabricPurpose)) {
        rows.push({ ...row, id, size, source: file(id) });
      }
    }
  }
  // Preserve the writer's actual blocker and Grading witness. Never substitute
  // a similarly named piece or a mark at the same index on a different size.
  if (issue) {
    const size = issue.size ?? active,
      id = issue.pieceId ?? '';
    const roles: Partial<Record<ProductionIssue['code'], WorkItem['role']>> = {
      stitch: 'stitch',
      cut: 'cut',
      grain: 'grain',
      outline: 'contour',
      notch: 'mark',
      fabric: 'material',
      'G20-nested-piece': 'internal',
    };
    const role = roles[issue.code];
    const same = rows.find(
      (r) =>
        r.id === id &&
        r.size === size &&
        r.role === role &&
        (role !== 'mark' || r.index === issue.index),
    );
    if (same) {
      same.release = issue;
      same.review = false;
      // Surface the current export blocker before unrelated local checks.
      rows.splice(rows.indexOf(same), 1);
      rows.unshift(same);
    } else
      rows.unshift({
        id,
        size,
        source: file(id),
        role: issue.gradePairs ? 'size' : role ?? 'piece',
        title: issue.gradePairs ? 'Compare graded outlines' : issueTitle(issue),
        detail: nextStep(issue) ?? issue.detail,
        release: issue,
        paths: issue.paths ?? (issue.at ? [[issue.at]] : undefined),
      });
  }
  for (const c of checks) {
    if (c.level === 'ok' && !c.noTarget) continue;
    const category: Record<string, string> = {
      'Stitch line': 'stitch',
      'Imported notch': 'mark',
      'Cut edge': 'cut',
      Outline: 'contour',
    };
    if (rows.some((r) => r.id === c.id && r.size === active && r.role === category[c.title]))
      continue;
    rows.push({
      id: c.id,
      size: active,
      source: file(c.id),
      role: c.seam ? 'seam' : 'piece',
      title: c.title,
      detail: c.why,
      paths: c.paths,
      seam: c.seam,
      review: c.level !== 'blocked',
    });
  }
  return { rows, drawings, sizes: [...expected] };
}

export async function inspectRange(
  f: ShirtFixture,
  source: ShirtDxfSource,
  options: ProductionOptions,
  signal: AbortSignal,
) {
  const snapshot = await captureSizeRange(f, source, undefined, { signal });
  signal.throwIfAborted();
  const peers =
    snapshot?.productionPeers?.(options.geometry) ??
    snapshot?.peers ??
    new Map<string, ShirtFixture>();
  snapshot?.assertCurrent();
  return { peers, assertCurrent: snapshot?.assertCurrent };
}
