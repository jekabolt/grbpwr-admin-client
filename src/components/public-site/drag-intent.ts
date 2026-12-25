type Sample = { clientX: number; clientY: number };
type Intent = 'pending' | 'scroll' | 'drag';

// Objects move in both axes. On horizontal controls and empty canvas
// space, lock the first clear direction so a scroll can't turn into a drag.
export function dragIntent(
  { pointerType, clientX, clientY }: Sample & { pointerType: string },
  direct = false,
) {
  let intent: Intent = pointerType === 'touch' ? 'pending' : 'drag';
  function resolve(event: Sample): Intent {
    if (intent !== 'pending') return intent;
    const dx = Math.abs(event.clientX - clientX);
    const dy = Math.abs(event.clientY - clientY);
    if (direct && Math.hypot(dx, dy) >= 4) return (intent = 'drag');
    if (Math.max(dx, dy) >= 8) intent = dx > dy * 1.15 ? 'drag' : 'scroll';
    return intent;
  }
  resolve.direct = direct;
  return resolve;
}
export type DragIntent = ReturnType<typeof dragIntent>;
