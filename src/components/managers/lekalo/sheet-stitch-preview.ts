import type { ShirtFixture, ShirtSeam } from './fixture';
import { shirtStitches } from './simulation';
import { foldedStitchEdges } from './sheet-fold-plies';
export { checkFoldedEdges } from './sheet-fold-plies';

// One row can contain several independent paths. Use exactly the runs
// passed to fitting, retaining the editable id and a single guide index
// sequence. Skipped seams still show their original editable paths.
export function tableStitches(fixture: ShirtFixture, fit: Pick<ShirtFixture, 'seams'>) {
  const groups = new Map<string, ShirtSeam[]>();
  // Keep the editable path first so its guide indices stay stable.
  for (const [id, { parent, extra }] of foldedStitchEdges(fit)) groups.set(id, [parent, extra]);
  for (const seam of fit.seams) {
    if (seam.notchPlan) groups.set(seam.id, [seam]);
    const source = seam.intervalOf ?? seam.joinedPlyOf;
    if (!source) continue;
    const paths = groups.get(source) ?? [];
    paths.push(seam);
    groups.set(source, paths);
  }
  if (!groups.size) return shirtStitches(fixture);
  const expanded = fixture.seams.flatMap((seam) => groups.get(seam.id) ?? [seam]);
  const sourceIds = new Map(
    [...groups].flatMap(([id, passes]) => passes.map((pass) => [pass.id, id] as const)),
  );
  const counts = new Map<string, number>();
  return shirtStitches({ ...fixture, seams: expanded }).map((pair) => {
    const seamId = sourceIds.get(pair.seamId);
    if (!seamId) return pair;
    const sourcePairIndex = counts.get(seamId) ?? 0;
    counts.set(seamId, sourcePairIndex + 1);
    return { ...pair, seamId, sourcePairIndex };
  });
}
