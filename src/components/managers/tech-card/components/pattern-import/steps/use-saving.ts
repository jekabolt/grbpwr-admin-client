// b9 / owner, 7 Dec 2026 (Leah): a save button answers the click at once. The worker lays an edit
// after its run (seconds with the autopilot on), and until then the screen did not change — the
// operator clicked again, and the second click was dropped silently. `start()` on the click shows
// «Saving…» and disables the button; when the session has run (busy came and went) or the edits
// changed (a new edits list: an edit added or replaced), the state says whether the edit landed.
import { useCallback, useEffect, useRef, useState } from 'react';

export type SaveState = 'saving' | 'saved' | 'not-saved' | null;

export function useSaving(busy: boolean, edits: unknown) {
  const [state, setState] = useState<SaveState>(null);
  const at = useRef<{ edits: unknown; sawBusy: boolean } | null>(null);
  useEffect(() => {
    const s = at.current;
    if (state !== 'saving' || !s) return;
    if (busy) {
      s.sawBusy = true;
      return;
    }
    if (edits !== s.edits) setState('saved');
    else if (s.sawBusy) setState('not-saved');
  }, [state, busy, edits]);
  const clear = useCallback(() => setState(null), []);
  return {
    state,
    saving: state === 'saving',
    start: () => {
      at.current = { edits, sawBusy: busy };
      setState('saving');
    },
    clear,
  };
}

export const SAVE_WORDS: Record<Exclude<SaveState, null | 'saving'>, string> = {
  saved: 'Saved ✓ — the outline is rebuilt with it.',
  'not-saved': 'Not saved: the outline checks did not take it. Mend it another way.',
};
