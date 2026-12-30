import { writeDxfRulArchive } from 'lib/pattern-export/rul';
import { parseRul, zipRulPair } from 'lib/pattern-import/adapters/rul';
import {
  compareRuleTables,
  auditAssignments,
  pointSummary,
  type RuleDifference,
} from './rule-comparison';
import type { RuleCatalog } from './rule-catalog';
import { readShirtPatternSource } from '../pattern-source';
import type { CutCheck } from './cut-check';
import type { GradeSheet } from './document';
import { inspectOutlines, type OutlineCheck, OutlineMismatch } from './outline-report';

type AuditSource = { rules?: File; library?: RuleCatalog; sheets: ReadonlyMap<string, GradeSheet> };

export async function checkRulePackage(
  proof: CutCheck,
  base: string,
  source?: AuditSource,
): Promise<CutCheck> {
  const { file, checks } = proof;
  if (!file) return proof;
  if (!file.construction) throw new Error('Review the graded pattern with its marks first.');
  const cutStations = new Map<string, Map<string, { x: number; y: number }[]>>();
  for (const [id, sheet] of source?.sheets ?? []) {
    const offset = file.offsets[id];
    if (
      !offset ||
      !sheet.rows.some((row) => row.allowance?.master === 'sewing' && row.allowance.registration)
    )
      continue;
    const series = new Map<string, { x: number; y: number }[]>();
    for (const size of file.tokens) {
      const points = sheet.anchors.flatMap((anchor) => {
        const link = anchor.links.find((l) => l.size === size);
        if (
          !link?.ruleId ||
          link.ruleId !== anchor.links.find((l) => l.size === base)?.ruleId ||
          !(link.source === 'exact' || (link.source === 'derived' && link.exception))
        )
          return [];
        return [{ x: link.at.x + offset.dx, y: link.at.y + offset.dy }];
      });
      if (points.length === sheet.anchors.length) series.set(size, points);
    }
    if (series.size === file.tokens.length) cutStations.set(id, series);
  }
  const result = writeDxfRulArchive(await file.blob.arrayBuffer(), {
    stem: 'lekalo-graded-pattern',
    retainSewingVertices: true,
    cutStations,
    sizes: file.tokens,
    base,
  });
  const pair = zipRulPair(await result.blob.arrayBuffer());
  if (!pair) throw new Error('The saved DXF and RUL files could not be opened.');
  const parsed = parseRul(pair.rul.bytes, pair.rul.name);
  const units = parsed.mmPerUnit === 1 ? 'mm' : 'in';
  const audit = ['Reopened ' + parsed.name + ' · ' + units + ' · ' + parsed.sizes.join(' → ')];
  const changes: RuleDifference[] = [];
  if (source?.rules) {
    try {
      const old = parseRul(await source.rules.arrayBuffer(), source.rules.name);
      changes.push(...compareRuleTables(old, parsed, true));
      audit.push(
        'Source ' +
          old.name +
          ' · ' +
          (old.mmPerUnit === 1 ? 'mm' : 'in') +
          ' · ' +
          old.rules.size +
          ' rules · base ' +
          old.sample,
      );
      const missing = old.sizes.filter((s) => !parsed.sizes.includes(s));
      if (missing.length) audit.push('Source sizes no longer present · ' + missing.join(', '));
      if (old.breaks.length)
        audit.push(
          'Source break sizes · ' +
            old.breaks.map((i) => old.sizes[i]).join(', ') +
            ' · review the regenerated steps.',
        );
    } catch {
      audit.push('Original table, units and break sizes not verified.');
    }
  } else audit.push('No original RUL supplied for comparison.');
  const reopened = await readShirtPatternSource(
    {
      file: new File([pair.dxf.bytes], pair.dxf.name),
      rul: new File([pair.rul.bytes], pair.rul.name),
    },
    base,
  );
  const sheets = reopened.fixture.importedGrading;
  if (
    !sheets?.size ||
    result.pieces !== file.pieces.length ||
    reopened.fixture.pieces.length !== file.pieces.length
  )
    throw new Error('Check the piece list and point rules after re-import.');
  const expected = new Set(file.pieces.map((piece) => piece.identity));
  const outlines: OutlineCheck[] = [];
  let count = 0;
  for (const piece of reopened.fixture.pieces) {
    const sheet = sheets.get(piece.pieceId);
    if (
      !expected.delete(piece.pieceId) ||
      !sheet ||
      !sheet.anchors.length ||
      sheet.base !== base ||
      sheet.sizes.length !== file.tokens.length ||
      file.tokens.some((s, i) => s !== sheet.sizes[i]) ||
      sheet.anchors.some(
        (a) =>
          a.links.length !== file.tokens.length ||
          a.links.some((l) => l.source !== 'exact' || !l.ruleId),
      )
    )
      throw new Error(
        piece.pieceId + ' · Incomplete rule correspondence after re-import. Use the graded DXF.',
      );
    const written = file.pieces.find((p) => p.identity === piece.pieceId)!;
    const offset = file.offsets[piece.pieceId];
    if (!offset) throw new Error('Check the exported position of ' + piece.pieceId + '.');
    const artwork = reopened.fixture.gradeArtwork?.get(piece.pieceId);
    for (const size of written.sizes) {
      outlines.push(
        inspectOutlines(
          piece.pieceId,
          written.displayName,
          size,
          offset,
          reopened.fixture.gradeContours.get(piece.pieceId)?.get(size.sizeToken),
          artwork?.get(size.sizeToken),
          'rules',
        ),
      );
    }
    count += sheet.anchors.length;
    const old = source?.sheets.get(piece.pieceId);
    audit.push(
      piece.pieceId +
        ' · ' +
        written.sizes.length +
        ' cuts and marks checked · ' +
        (old ? old.anchors.length + ' → ' : '') +
        sheet.anchors.length +
        ' editable points.',
    );
    if (old) {
      const exceptions = old.anchors.flatMap((a) =>
        a.links.filter((l) => l.exception).map((l) => a.id + '/' + l.size),
      );
      if (exceptions.length) audit.push('Local values baked in · ' + exceptions.join(', '));
      if (old.locked.length) audit.push('Locks only in project · ' + old.locked.join(', '));
      if (old.breaksBefore?.length)
        audit.push('Step breaks only in project · ' + old.breaksBefore.join(', '));
    }
  }
  const auditResult = auditAssignments(
    source?.sheets ?? new Map(),
    sheets,
    file.offsets,
    base,
    source?.library,
  );
  changes.push(...auditResult.changes);

  const failed = outlines.filter((o) => o.issues.length);
  if (failed.length) {
    const first = failed[0];
    throw new OutlineMismatch(
      first.piece +
        ' / ' +
        first.size +
        ' · Changed in the RUL pair · ' +
        first.issues.join(', ') +
        '. Use With Marks.',
      outlines,
    );
  }
  const summary =
    'Base ' +
    result.base +
    ' · ' +
    result.rules +
    ' rules · ' +
    count +
    ' editable points · max ' +
    result.maxErrMm.toFixed(4) +
    ' mm';
  return {
    ...proof,
    outlines,
    audit: [...audit, ...auditResult.points.map(pointSummary)],
    ruleComparison: { ...auditResult, changes, details: audit },
    archive: { blob: result.blob, fileName: result.fileName },
    checks: [
      ...checks,
      { id: 'rule-proof', state: 'pass', label: summary },
      ...(auditResult.uncertain
        ? [
            {
              id: 'rule-points',
              state: 'review' as const,
              label:
                auditResult.uncertain +
                ' project points need review. Check rule assignments before sending.',
            },
          ]
        : []),
      {
        id: 'rule-history',
        state: 'review',
        label:
          'New rule IDs are based on the current shapes. Local edits become values. Keep the project for links, exceptions and artwork.',
      },
      ...(result.nudges || result.insertions
        ? [
            {
              id: 'rule-shifts',
              state: 'review' as const,
              label:
                result.nudges +
                ' points adjusted · ' +
                result.insertions +
                ' inserted to match sizes.',
            },
          ]
        : []),
    ],
  };
}
