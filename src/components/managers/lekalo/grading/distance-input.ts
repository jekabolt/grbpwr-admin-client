import { useRef, type MouseEvent, type PointerEvent } from 'react';

// Only swap the field for a keypad after the original tap finishes.
// Swapping at pointerdown can send the opening tap into the first key.
export function useDistanceTap() {
  const target = useRef<HTMLInputElement | null>(null);
  return (open: () => void) => ({
    inputMode: 'none' as const,
    onPointerDown(e: PointerEvent<HTMLInputElement>) {
      target.current = e.pointerType === 'mouse' ? null : e.currentTarget;
    },
    onPointerCancel() {
      target.current = null;
    },
    onClick(e: MouseEvent<HTMLInputElement>) {
      if (target.current !== e.currentTarget) return;
      target.current = null;
      e.preventDefault();
      open();
    },
  });
}
