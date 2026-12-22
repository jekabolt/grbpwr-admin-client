type Sample = { clientX: number; clientY: number };
type Intent = 'pending' | 'scroll' | 'drag';

// Leave vertical scrolling and pinch zoom to the browser. Lock only after
// a clear sideways start, then allow free movement in both axes.
export function dragIntent({ pointerType, clientX, clientY }: Sample & { pointerType: string }) {
  let intent: Intent = pointerType === 'touch' ? 'pending' : 'drag';
  return (event: Sample): Intent => {
    if (intent !== 'pending') return intent;
    const dx = Math.abs(event.clientX - clientX);
    const dy = Math.abs(event.clientY - clientY);
    if (Math.max(dx, dy) >= 10) intent = dx > dy * 1.3 ? 'drag' : 'scroll';
    return intent;
  };
}
export type DragIntent = ReturnType<typeof dragIntent>;
