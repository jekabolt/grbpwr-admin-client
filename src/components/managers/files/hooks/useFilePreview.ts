import { useState } from 'react';

/** A failed preview must never hide the file action. A renewed URL gets
 * a fresh image attempt. Changing signatures on a broken object must
 * not trigger a new list fetch every time the old request fails. */
export function useFilePreview(url?: string | null, refresh?: (url: string) => void) {
  const [failed, setFailed] = useState<string>();
  const src = url && url !== failed ? url : undefined;
  return {
    src,
    onLoad() {
      if (failed) setFailed(undefined);
    },
    onError() {
      if (!src) return;
      setFailed(src);
      if (failed?.split('?')[0] !== src.split('?')[0]) refresh?.(src);
    },
  };
}
