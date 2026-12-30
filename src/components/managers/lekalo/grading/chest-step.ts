import type { ShirtFixture } from '../fixture';
import type { WorkspacePatternGeometry } from '../workspace-pieces';
import { readShirtChest } from '../chest-adjustment';
import {
  projectShirtSizeChest,
  type readShirtSizeState,
  type ShirtSizeRangeEdits,
} from '../size-range';
import { blockedChestShare, chestProtection, chestShares, verifyChestWidths } from './chest-review';
import { gradeSheetFor, type GradeSheet } from './document';
import { gradeTargets } from './rules';
import { gradeRun } from './height-grid';

export type ChestStepInputs = {
  documents: ReadonlyMap<string, ReturnType<typeof readShirtSizeState>>;
  workspace: WorkspacePatternGeometry;
  visible?: readonly string[] | null;
};
type Forecast = { fixture?: ShirtFixture; reason?: string };
type Run = { sizes: readonly string[]; base: string };

// Follow actual adjacent pattern increments away from the sample. Each affected
// panel must admit the same sequence, including the original height and gaps.
export function stepPath(run: Run, start: string, sheets: GradeSheet[]) {
  const expected = gradeTargets({ ...run, locked: [] }, start, 'outward');
  const route = sheets.map((sheet) => {
    const { fixed, keys } = gradeRun(sheet, start);
    if (sheet.base !== run.base || !keys.includes(start) || !keys.includes(run.base))
      return { fixed, targets: [] };
    return { fixed, targets: gradeTargets(sheet, start, 'outward') };
  });
  return expected.slice(1).map((size, i) => ({
    size,
    blocked: route.some(
      ({ fixed, targets }) => fixed !== route[0].fixed || targets[i + 1] !== size,
    ),
  }));
}
const half = (f: ShirtFixture) => {
  const { front, back } = readShirtChest(f);
  return front + back;
};
export function forecastChestSteps(
  run: { base: ShirtFixture; sizes: readonly string[]; views: ReadonlyMap<string, ShirtFixture> },
  inputs: ChestStepInputs,
  saved: ShirtSizeRangeEdits,
  preview: ShirtFixture,
  share: number,
) {
  const result = new Map<string, Forecast>();
  const start = preview.projection.sizeToken;
  const base = run.base.projection.sizeToken;
  const source = run.views.get(start);
  const { workspace, documents } = inputs;
  try {
    if (!source || start === base || source.projection.sizeToken !== start)
      throw Error('Check starting size');
    let original = half(source);
    let proposed = half(preview);
    const delta = proposed - original;
    const before = readShirtChest(source);
    verifyChestWidths(before, readShirtChest(preview), delta, share);
    const { widths } = chestShares(delta, share);
    const ids = before.frames.map((p) => p.pieceId);
    const sheets = ids
      .filter((_, i) => Math.abs(widths[i]) > 1e-7)
      .map((id) => gradeSheetFor(run.base, workspace, id));
    const steps = stepPath({ sizes: run.sizes, base }, start, sheets);
    if (!steps.length) result.set(start, { reason: 'Last size in this direction' });
    let stopped = '';
    for (const { size, blocked } of steps) {
      if (stopped) {
        result.set(size, { reason: 'Stopped at ' + stopped });
        continue;
      }
      try {
        if (blocked) throw Error('Step break or different size mapping');
        if (saved[size]?.independent) throw Error('Separate cut');
        const doc = documents.get(size);
        if (
          !doc ||
          doc.fixture !== run.views.get(size) ||
          doc.fixture.projection.sizeToken !== size
        )
          throw Error('Check pattern');
        const current = readShirtChest(doc.fixture);
        if (current.frames.some((p, i) => p.pieceId !== ids[i])) throw Error('Different panels');
        const nextBase = current.front + current.back;
        const nextTarget = proposed + (nextBase - original);
        const change = nextTarget - nextBase;
        const panels = ids.map((pieceId) => ({
          pieceId,
          protection:
            chestProtection(workspace, size, pieceId) ??
            chestProtection(doc.geometry, size, pieceId) ??
            (sheets.some((s) => s.pieceId === pieceId && (s.constant || s.locked.includes(size)))
              ? 'Protected'
              : undefined),
        }));
        const conflict = blockedChestShare(panels, change, share);
        if (conflict)
          throw Error(
            conflict.blocked
              .map(({ pieceId }) => run.base.pieceDisplayNames.get(pieceId) ?? pieceId)
              .join(', ') +
              ' · ' +
              conflict.blocked[0].protection +
              ' · ' +
              conflict.residual.toFixed(2) +
              ' mm unallocated',
          );
        const { fixture } = projectShirtSizeChest(doc, change, share);
        proposed = half(fixture);
        if (!Number.isFinite(proposed) || Math.abs(proposed - nextTarget) > 0.05)
          throw Error('Check measured step');
        result.set(size, { fixture });
        original = nextBase;
      } catch (error) {
        result.set(size, { reason: error instanceof Error ? error.message : 'Check step' });
        stopped = size;
      }
    }
  } catch (error) {
    result.set(start, { reason: error instanceof Error ? error.message : 'Check size range' });
  }
  return result;
}
