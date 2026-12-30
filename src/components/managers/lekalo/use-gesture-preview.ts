import { useCallback, useLayoutEffect, useRef, useState } from 'react';

// Only the last pointer sample needs painting. The commit comes from
// pointerup itself, so a quick release never misses the final position.
export function useGesturePreview<T>() {
  const [preview, set] = useState<T>();
  const frame = useRef<number | undefined>(undefined);
  const pending = useRef<T | undefined>(undefined);
  const drop = useCallback(() => {
    if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    frame.current = undefined;
    pending.current = undefined;
  }, []);
  const update = useCallback(
    (point?: T) => {
      if (!point) {
        drop();
        set(undefined);
        return;
      }
      pending.current = point;
      if (frame.current === undefined)
        frame.current = requestAnimationFrame(() => {
          frame.current = undefined;
          set(pending.current);
        });
    },
    [drop],
  );
  useLayoutEffect(() => drop, [drop]);
  return [preview, update] as const;
}
