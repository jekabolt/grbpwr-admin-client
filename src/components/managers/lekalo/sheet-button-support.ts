import { Box3 } from 'three';
import {
  createSurfaceButton,
  releaseSurfaceButton,
  surfaceButtonOval,
} from 'components/managers/lekalo/vendor/components/shared/measurement-surface-cloth-button-v1';
import type { ShirtFastener } from './fasteners';

type Head = Pick<ShirtFastener, 'id' | 'finish' | 'diameterMm'>;

// Use exactly the cap and top thread the fitting draws. The cloth gap
// of a folded return is accounted for separately, not part of this size.
// Dimensions are shared only within this build, not across user edits.
export function closedHeadSizes(buttons: readonly Head[], closed: ReadonlySet<string>) {
  const measured = new Map<string, number>();
  return buttons.flatMap(({ id, finish, diameterMm }) => {
    if (
      !closed.has(id) ||
      !finish ||
      surfaceButtonOval(finish.button) ||
      !Number.isFinite(diameterMm) ||
      diameterMm <= 0
    )
      return [];
    const radiusM = diameterMm / 2000,
      style = finish.button;
    const key = JSON.stringify([radiusM, style, finish.sewing]);
    let heightM = measured.get(key);
    if (heightM === undefined) {
      // No coat texture, display stand-off, or reverse hardware. Those
      // belong to the finish, the support or the other face of the cut.
      const group = createSurfaceButton({
        positionM: [0, 0, 0],
        normal: [0, 1, 0],
        radiusM,
        style,
        look: { sewing: finish.sewing },
      });
      if (!group) return [];
      try {
        heightM = new Box3().setFromObject(group, true).max.y - group.position.y;
      } finally {
        releaseSurfaceButton(group);
      }
      if (!Number.isFinite(heightM) || heightM <= 0) return [];
      measured.set(key, heightM);
    }
    return [{ id, radiusM, heightM }];
  });
}
