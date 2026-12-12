import { useState } from 'react';

type Revision = Readonly<{ undo: () => void; redo: () => void }>;

export function useShirtDesignHistory() {
  const [history, setHistory] = useState<{
    past: readonly Revision[];
    future: readonly Revision[];
  }>({
    past: [],
    future: [],
  });

  function record(undo: () => void, redo: () => void) {
    setHistory(({ past }) => ({ past: [...past.slice(-99), { undo, redo }], future: [] }));
  }

  function step(direction: -1 | 1) {
    const { past, future } = history;
    const revision = direction < 0 ? past.at(-1) : future.at(-1);
    if (!revision) return;
    if (direction < 0) {
      revision.undo();
      setHistory({ past: past.slice(0, -1), future: [...future, revision] });
    } else {
      revision.redo();
      setHistory({ past: [...past, revision], future: future.slice(0, -1) });
    }
  }

  return {
    record,
    step,
    clear: () => setHistory({ past: [], future: [] }),
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
  };
}
