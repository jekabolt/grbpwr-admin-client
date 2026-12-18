import type { GateCheckId, GateReport, ImportSession } from '../types';

const localOnly = new Set<GateCheckId>([
  'G15-derived',
  'G16-glyphs',
  'G18-grain-source',
  'G19-chrome',
]);
const required: GateCheckId[] = [
  'G1-roundtrip',
  'G2-square',
  'G13-manifest',
  'G25-sizes-kept',
  'G27-simple-cut',
];

/** Local download only. Never change the report or authorize card application. */
export function draftDownloadAllowed(reports: readonly (GateReport | undefined)[]): boolean {
  let residual = false;
  for (const report of reports) {
    if (!report || !required.every((id) => report.checks.some((c) => c.id === id && c.ok)))
      return false;
    const failed = report.checks.filter((c) => !c.ok && c.severity === 'block');
    if (report.passed !== (failed.length === 0)) return false;
    for (const c of failed) {
      if (c.id === 'G29-piece-list' && c.blocks.length === 1 && c.blocks[0] === '*') {
        residual = true;
        continue;
      }
      if (
        c.id === 'G22-identity' &&
        c.blocks.length &&
        !c.blocks.includes('*') &&
        report.checks.some(
          (r) => r.id === 'G8-monotone' && !r.ok && r.blocks.some((b) => c.blocks.includes(b)),
        )
      ) {
        residual = true;
        continue;
      }
      if (!localOnly.has(c.id) || !c.blocks.length || c.blocks.includes('*')) return false;
      residual = true;
    }
  }
  return residual;
}

export function canDownloadUnresolvedDraft({ draft, gate }: Pick<ImportSession, 'draft' | 'gate'>) {
  if (
    !draft ||
    !draft.downloads?.length ||
    draft.scopes.length !== draft.downloads.length ||
    Object.keys(gate).length !== draft.scopes.length ||
    new Set(draft.scopes.map((s) => s.target.scopeKey)).size !== draft.scopes.length
  )
    return false;
  return (
    draft.scopes.every(
      (s, i) =>
        s.manifest.automaticDraft &&
        s.manifest.blocks.length &&
        s.dxfText &&
        s.dxfText === draft.downloads[i].dxfText &&
        s.filename === draft.downloads[i].filename,
    ) && draftDownloadAllowed(draft.scopes.map((s) => gate[s.target.scopeKey]))
  );
}
