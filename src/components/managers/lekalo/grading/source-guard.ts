import { contourPending, writeLinkedRecords } from '../linked-storage';
import { wsLocal } from 'lib/workspace/storage';
import { captureSources, type RangeMember } from './range-storage';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type Value = string | null;
const names: Record<string, string> = {
  'shirt-workspace-pieces': 'Pattern or grading',
  'shirt-pattern-marks': 'Internal markings',
  'shirt-pieces': 'Piece outlines',
  'shirt-darts': 'Darts',
  'shirt-placement': 'Piece placement',
  'shirt-seams': 'Seams',
  'shirt-poms': 'Measurements',
  'shirt-fasteners': 'Fasteners',
  'shirt-size-range': 'Size range',
};
function conflict(key = '') {
  const subject = names[key.split(':')[1]] ?? 'Pattern';
  return Error(subject + ' changed in another tab. Reopen the project to continue.');
}

// Capture the drawing with the editor, before the user starts a preview. History
// must use this same version, including absent entries and original JSON bytes.
export function captureGradeSource(
  owner: RangeMember,
  placement: string,
  store: Store = wsLocal,
  loaded: readonly (readonly [string, Value])[] = [],
) {
  const { sources, check, resumeContour } = captureSources(owner, [], store, conflict);
  sources.set(placement, store.getItem(placement));
  for (const [key, value] of loaded) {
    if (!sources.has(key)) throw Error('Review the selected pattern before grading.');
    sources.set(key, value);
  }
  const plan = (entries: readonly (readonly [string, unknown])[]) => {
    check();
    const seen = new Set<string>();
    const rows = entries
      .map(([key, data]) => {
        if (!sources.has(key) || seen.has(key) || data === undefined)
          throw Error('Review the selected pattern before grading.');
        seen.add(key);
        return { key, before: sources.get(key)!, after: JSON.stringify(data) };
      })
      .filter(({ before, after }) => before !== after);
    let applied = false;
    return (forward: boolean) => {
      if (forward === applied) throw conflict();
      check();
      const changes = forward
        ? rows
        : rows.map(({ key, before, after }) => ({ key, before: after, after: before }));
      const pending = contourPending(owner.identity);
      try {
        writeLinkedRecords(owner.identity, store, changes, (raw) => {
          for (const row of changes) sources.set(row.key, row.after);
          sources.set(pending, raw);
          check();
        });
        applied = forward;
      } catch (reason) {
        for (const row of changes) sources.set(row.key, row.before);
        throw reason;
      } finally {
        sources.set(pending, null);
      }
    };
  };
  // Only the open desk can attest to the exact draft it just checked. Once
  // Apply returns the desk clears that draft, so history must require absence.
  function withContourDraft(raw: Value | undefined, commit: () => void) {
    const key = 'lekalo:contour-draft:1:' + owner.identity + ':' + owner.size;
    if (raw != null) {
      if (sources.get(key) !== null || store.getItem(key) !== raw) throw conflict(key);
      sources.set(key, raw);
    }
    try {
      check();
      commit();
    } finally {
      if (raw != null) sources.set(key, null);
    }
  }
  return Object.assign(plan, { check: () => check(), withContourDraft, resumeContour });
}
