import { dist } from 'lib/grade-map/geom';
import { AUTHORED_NOTCH_STROKES } from 'lib/pattern-import/manifest/authored-notches';
import type { AuthoredNotchStroke } from 'lib/pattern-import/types';
import type { ShirtPoint } from '../fixture';

export type NotchMark = {
  at: ShirtPoint;
  seg: readonly ShirtPoint[];
  authoredGroup?: Partial<AuthoredNotchStroke>;
};

// Use the very same reference for transferring a mark and reading its position.
// The tip of a V is inside the piece. Only the two feet belong to the cut.
export function completeNotchGroup<T extends NotchMark>(marks: readonly T[], first: number) {
  const { groupId, shape } = marks[first].authoredGroup ?? {};
  if (!groupId || !shape) return;
  const members = marks.filter((m) => m.authoredGroup?.groupId === groupId);
  if (members.length !== AUTHORED_NOTCH_STROKES[shape]) return;
  const at = { x: 0, y: 0 };
  for (const [i, m] of members.entries()) {
    if (
      marks[first + i] !== m ||
      m.authoredGroup?.shape !== shape ||
      m.authoredGroup.index !== i ||
      m.seg.length !== 2 ||
      dist(m.at, m.seg[0]) > 0.001 ||
      dist(m.seg[0], m.seg[1]) < 1e-6
    )
      return;
    for (let j = 0; j < i; j++) {
      if (
        dist(m.seg[0], members[j].seg[0]) < 1e-6 ||
        dist(m.seg[1], members[j].seg[1]) < 1e-6 !== (shape === 'v')
      )
        return;
    }
    at.x += m.seg[0].x / members.length;
    at.y += m.seg[0].y / members.length;
  }
  return { at, members, shape, groupId };
}
