import type { ShirtFixture } from '../fixture';
import { chestPomId } from '../chest-adjustment';
import { evaluateShirtPom, shirtChestPom, type ShirtPom } from '../points-of-measure';
import type { WorkspacePatternGeometry } from '../workspace-pieces';
import { fittingIssue } from './comparison';

type Cut = { fixture: ShirtFixture; geometry: WorkspacePatternGeometry };

// The two columns have one native size. Use each complete assembly directly,
// including its seam bindings. No new size, cut, or target is saved here.
export function chestFit(
  owner: ShirtFixture,
  workspace: WorkspacePatternGeometry,
  size: string,
  current: Cut,
  draft: Cut,
  poms: readonly ShirtPom[],
  preferred?: string,
) {
  const sizes = [current, draft].map(({ fixture, geometry }) => {
    const issue = fittingIssue(owner, workspace, size, fixture, geometry);
    if (issue) throw Error(issue);
    return { size, fixture };
  });
  const others = poms.filter((p) => p.id !== chestPomId);
  const half = shirtChestPom(current.fixture, others);
  if (!half) throw Error('The half chest measurement is unavailable.');
  const measured = sizes.map(({ fixture }) => evaluateShirtPom(fixture, half, size));
  const common = measured[0]?.segments.filter((a) =>
    measured[1]?.segments.some((b) => a.pieceId === b.pieceId),
  );
  const piece = common?.find((s) => s.pieceId === preferred)?.pieceId ?? common?.[0]?.pieceId;
  if (!piece || !measured.every((v) => v && Number.isFinite(v.mm)))
    throw Error('Check the chest line on both patterns.');
  const saved = poms.find((p) => p.id === chestPomId);
  // A full-circumference row in the spec is not the half-width being edited.
  const measurement = saved && !saved.fullRound ? { ...half, code: saved.code } : half;
  return { sizes, focus: { piece, pom: chestPomId }, poms: [measurement, ...others] };
}
