import { dist } from 'lib/grade-map/geom';
import { readLekaloShirtCatalog } from '../fixture';
import type { makeShirtGradedCutsDxf } from '../export-pattern';
import type { ShirtExportCheck } from '../export-readiness';
import { assertPatternOutline } from '../workspace-pieces';
import { matchRuleRing } from './rul';
import { inspectOutlines, type OutlineCheck } from './outline-report';

type File = NonNullable<ReturnType<typeof makeShirtGradedCutsDxf>>;
export type CutCheck = {
  file?: File;
  checks: ShirtExportCheck[];
  archive?: { blob: Blob; fileName: string };
  audit?: string[];
  ruleComparison?: import('./rule-comparison').AssignmentAudit & { details: string[] };
  outlines?: OutlineCheck[];
};

// Verify the bytes intended for download against the source vertices. The
// writer translates a piece as a whole; never re-fit individual sizes.
export async function checkGradedCuts(file?: File): Promise<CutCheck> {
  const checks: ShirtExportCheck[] = [];
  if (!file)
    return {
      checks: [
        {
          id: 'empty-grades',
          state: 'required',
          label: 'Add at least two sizes before exporting graded cuts.',
        },
      ],
    };
  const { segmentation, gradeArtwork } = await readLekaloShirtCatalog(
    await file.blob.arrayBuffer(),
    file.fileName,
  );
  const outlines: OutlineCheck[] = [];
  const unread = new Set(segmentation.pieces);
  const seen = new Set<string>();
  let total = 0;
  let maxMm = 0;
  for (const piece of file.pieces) {
    const { identity, displayName, sizes } = piece;
    const target = { kind: 'pattern' as const, pieceId: identity };
    const offset = file.offsets[identity];
    const missing = file.tokens.filter((token) => !sizes.some((s) => s.sizeToken === token));
    if (missing.length)
      checks.push({
        id: 'missing:' + identity,
        state: 'review',
        target,
        label: displayName + ' · No cut for ' + missing.join(', ') + '.',
      });
    let matched = 0;
    const absentSeam: string[] = [];
    const absentGrain: string[] = [];
    for (const size of sizes) {
      const token = size.sizeToken;
      const name = identity + '_' + token;
      const rows = segmentation.pieces.filter((r) => r.block === name);
      const row = rows[0];
      const cut = row?.cut?.pts;
      let report: OutlineCheck | undefined;
      const fail = (message: string) => {
        if (!report) {
          report = {
            piece: identity,
            name: displayName,
            size: token,
            cut: { project: size.cut },
            issues: [],
          };
          outlines.push(report);
        }
        if (!report.issues.length) report.issues.push(message);
        checks.push({
          id: 'grade:' + JSON.stringify([identity, token]),
          state: 'required',
          target,
          label: displayName + ' · ' + token + ' · ' + message,
        });
      };
      if (!offset || rows.length !== 1 || !cut || row.size !== token || !unread.delete(row)) {
        fail('Could not identify one matching size on re-import.');
        continue;
      }
      const key = JSON.stringify([row.identity, row.size]);
      if (seen.has(key)) {
        fail('Duplicate piece and size on re-import.');
        continue;
      }
      seen.add(key);
      report = inspectOutlines(
        identity,
        displayName,
        size,
        offset,
        cut,
        gradeArtwork.get(row.identity)?.get(row.size),
        file.construction ? 'marks' : 'cuts',
      );
      outlines.push(report);
      const expected = report.cut.project;
      try {
        assertPatternOutline(cut, cut);
      } catch {
        fail('Check for a crossed or collapsed cut.');
        continue;
      }
      if (expected.length !== cut.length) {
        fail('Cut vertices changed from ' + expected.length + ' to ' + cut.length + '.');
        continue;
      }
      const indices = matchRuleRing(expected, cut);
      if (!indices) {
        fail('Contour changed or correspondence is ambiguous.');
        continue;
      }
      let delta = 0;
      for (const [i, p] of expected.entries()) delta = Math.max(delta, dist(p, cut[indices[i]]));
      if (delta > 0.001) {
        fail('Cut moved by ' + delta.toFixed(3) + ' mm.');
        continue;
      }
      if (report.issues.length) {
        fail('Changed on re-import · ' + report.issues.join(', ') + '.');
        continue;
      }
      if (file.construction) {
        if (!size.seam) absentSeam.push(token);
        if (!size.grain) absentGrain.push(token);
      }
      maxMm = Math.max(maxMm, delta);
      matched++;
      total++;
    }
    const missingFeature = (name: string, absent: string[]) =>
      !absent.length
        ? ''
        : 'No ' +
          name +
          (absent.length === sizes.length ? ' in any size' : ' for ' + absent.join(', '));
    if (absentSeam.length || absentGrain.length)
      checks.push({
        id: 'incomplete:' + identity,
        state: 'review',
        target,
        label: [
          displayName,
          missingFeature('sewing line', absentSeam),
          missingFeature('grain', absentGrain),
        ]
          .filter(Boolean)
          .join(' · '),
      });
    if (matched)
      checks.push({
        id: 'cuts:' + identity,
        state: 'pass',
        label:
          displayName +
          ' · ' +
          matched +
          ' / ' +
          sizes.length +
          (file.construction ? ' cuts and marks verified.' : ' cuts verified.'),
      });
  }
  if (unread.size)
    checks.push({
      id: 'unmatched',
      state: 'required',
      label: unread.size + ' unexpected or ambiguous outlines on re-import.',
    });
  for (const [i, label] of file.warnings.entries()) {
    // The cuts-only review already explains these intentional omissions once.
    if (
      label.endsWith(': no grain line') ||
      label.endsWith(': no seam line — layer 14 omitted (the gate will block)')
    )
      continue;
    checks.push({ id: 'warning:' + i, state: 'review', label });
  }
  if (!total && !checks.some((c) => c.state === 'required'))
    checks.push({ id: 'empty', state: 'required', label: 'No cuts could be checked.' });
  if (checks.some((c) => c.state === 'required')) return { checks, outlines };
  checks.unshift({
    id: 'read-back',
    state: 'pass',
    label:
      total +
      ' cuts · ' +
      file.tokens.length +
      ' sizes · max vertex error ' +
      maxMm.toFixed(4) +
      ' mm',
  });
  return { file, checks, outlines };
}
