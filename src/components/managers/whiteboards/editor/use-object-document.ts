import { pinDraft } from '../api/media-cleanup';
import { applyChanges, changes, type Changes } from '../model/changes';
import { fitText, isTextCard } from './text-fit';
import { useRef, useState, useEffect, useCallback, useLayoutEffect } from 'react';
import { wsSession } from 'lib/workspace/storage';
import { notifyFailure } from 'components/shared/notify-failure';
import { useQueryClient } from '@tanstack/react-query';
import type { Whiteboard, WhiteboardDocument } from '../api/types';
import { whiteboardKeys } from '../api/useWhiteboards';
import { WhiteboardConflict, whiteboardService } from '../api/whiteboardService';
import { resolveConnections, type BoardObject } from '../model/objects';

// A failed local write may still fit in this tab's separate session store. Never
// promote the draft to the latest shared revision just because the page reloaded.
type Draft = WhiteboardDocument & { copyTitle?: string; closing?: boolean };
// Internal navigation unmounts the editor without beforeunload. When both
// stores reject a write, retain the newest snapshot for this tab's lifetime.
const volatileDrafts = new Map<string, Draft>();
function warnOnUnload(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = true;
}

function readDraft(key: string, board: WhiteboardDocument): Draft | null {
  const latest = volatileDrafts.get(key);
  if (latest) return latest;
  try {
    const draft = JSON.parse(wsSession.getItem(key) ?? 'null');
    if (!Array.isArray(draft?.objects) || !Number.isInteger(draft.revision)) return null;
    // The transaction may have committed between pagehide and actual unload.
    if (
      draft.closing &&
      board.revision >= draft.revision &&
      JSON.stringify(board.objects) === JSON.stringify(draft.objects)
    ) {
      wsSession.removeItem(key);
      pinDraft(key);
      return null;
    }
    return draft;
  } catch {
    return null;
  }
}
function storeDraft(key: string, draft: Draft | null) {
  try {
    if (draft) wsSession.setItem(key, JSON.stringify(draft));
    else wsSession.removeItem(key);
    pinDraft(key, draft?.objects);
  } catch {
    if (draft) {
      volatileDrafts.set(key, draft);
      window.addEventListener('beforeunload', warnOnUnload);
      return false;
    }
  }
  volatileDrafts.delete(key);
  if (!volatileDrafts.size) window.removeEventListener('beforeunload', warnOnUnload);
  return true;
}

export function useObjectDocument(board: WhiteboardDocument & { uuid: string }, writable: boolean) {
  const qc = useQueryClient();
  const draftKey = 'whiteboard-draft:' + board.uuid;
  const [restored] = useState(() => (writable ? readDraft(draftKey, board) : null));
  const current = useRef(restored?.objects ?? board.objects);
  const revision = useRef(restored?.revision ?? board.revision);
  const [unsaved, setUnsaved] = useState(!!restored);
  const failed = useRef(!!restored);
  const [conflict, setConflict] = useState(!!restored && restored.revision !== board.revision);
  const copyTitle = useRef(restored?.copyTitle);
  const [memoryOnly, setMemoryOnly] = useState(() => !!restored && volatileDrafts.has(draftKey));
  function backup() {
    setMemoryOnly(
      !storeDraft(draftKey, {
        objects: current.current,
        revision: revision.current,
        copyTitle: copyTitle.current,
      }),
    );
  }
  function renameCopy(name: string) {
    copyTitle.current = name;
    backup();
  }
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);
  const past = useRef<Changes[]>([]);
  const future = useRef<Changes[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [objects, preview] = useState(current.current);

  // Older documents used a single 48px row even for multi-line cards.
  // Repair their layout in memory. Opening a board must never write it.
  useLayoutEffect(() => {
    let changed = false;
    const items = current.current.map((item) => {
      if (!isTextCard(item) || !item.text) return item;
      const fitted = fitText(item);
      if (fitted.height <= item.height) return item;
      changed = true;
      return fitted;
    });
    if (changed) {
      current.current = resolveConnections(items);
      preview(current.current);
    }
  }, []);
  const persisted = useRef<BoardObject[] | undefined>(restored ? undefined : board.objects);
  const pending = useRef(Promise.resolve());
  const queued = useRef<BoardObject[] | null>(null);
  const closing = useRef(false);

  // A typing burst changes the live view immediately. Only its last snapshot
  // needs serializing, even when the user leaves the board before the pause.
  const scheduled = useRef<{ timer: number; write: () => void } | null>(null);
  const flushText = useCallback(() => {
    const job = scheduled.current;
    if (!job) return;
    clearTimeout(job.timer);
    scheduled.current = null;
    job.write();
  }, []);
  useEffect(() => {
    // Closing a tab may interrupt an async transaction even after a flush.
    // Preserve the last queued document synchronously only at that boundary.
    const checkpoint = () => {
      flushText();
      if (failed.current) {
        // The rejected revision stays the draft base. A conflicting async
        // write may never settle if Safari closes the page during typing.
        storeDraft(draftKey, {
          objects: current.current,
          revision: revision.current,
          copyTitle: copyTitle.current,
        });
      } else if (queued.current) {
        closing.current = true;
        storeDraft(draftKey, {
          objects: queued.current,
          revision: revision.current,
          closing: true,
        });
      }
    };
    const visibility = () => {
      if (document.visibilityState === 'hidden') checkpoint();
    };
    window.addEventListener('pagehide', checkpoint);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.removeEventListener('pagehide', checkpoint);
      document.removeEventListener('visibilitychange', visibility);
      flushText();
    };
  }, [flushText, draftKey]);
  const persist = (objects: BoardObject[]) => {
    queued.current = objects;
    pending.current = pending.current.then(async () => {
      try {
        const { revision: saved, ...updated } = await whiteboardService.SaveWhiteboardDocument(
          board.uuid,
          objects,
          revision.current,
          persisted.current,
        );
        persisted.current = objects;
        if (queued.current === objects) queued.current = null;
        if ((closing.current || failed.current) && !queued.current) {
          closing.current = false;
          storeDraft(draftKey, null);
          failed.current = false;
          setUnsaved(false);
          setMemoryOnly(false);
        }
        revision.current = saved;
        qc.setQueryData(whiteboardKeys.document(board.uuid), { objects, revision: saved });
        qc.setQueryData<Whiteboard>(
          whiteboardKeys.detail(board.uuid),
          (row) => row && { ...row, ...updated },
        );
        void qc.invalidateQueries({ queryKey: [...whiteboardKeys.all, 'list'] });
      } catch (error) {
        // Keep both the live editor and its undo stack. A newer edit may have
        // arrived while the rejected snapshot was waiting in the write queue.
        setConflict(error instanceof WhiteboardConflict);
        backup();
        if (!failed.current) notifyFailure('WHITEBOARD', 'Changes could not be saved.', error);
        failed.current = true;
        setUnsaved(true);
      }
    });
  };
  function save(next: BoardObject[], typing?: BoardObject) {
    if (!writable) return false;
    if (scheduled.current) clearTimeout(scheduled.current.timer);
    scheduled.current = null;
    // Text inside a fixed box cannot move an endpoint. A growing text layer
    // only matters when it actually owns an anchor.
    const before = typing && current.current.find((o) => o.id === typing.id);
    const sameBox =
      before && typing && before.width === typing.width && before.height === typing.height;
    const unconnected =
      typing?.kind === 'text' &&
      !next.some((o) => o.startAnchor?.id === typing.id || o.endAnchor?.id === typing.id);
    const objects = sameBox || unconnected ? next : resolveConnections(next, current.current);
    current.current = objects;
    preview(objects);
    if (typing)
      scheduled.current = {
        timer: window.setTimeout(flushText, 220),
        write: () =>
          persist(
            typing.kind === 'text' && !typing.text
              ? resolveConnections(objects.filter((o) => o.id !== typing.id))
              : objects,
          ),
      };
    else persist(objects);
    return true;
  }

  const lastGroup = useRef<{ key: symbol; base: BoardObject[] } | undefined>(undefined);
  function commit(next: BoardObject[], group?: symbol, typing?: BoardObject) {
    const before = current.current;
    if (before === next) return true;
    if (!save(next, typing)) return false;
    const sameGroup = group && lastGroup.current?.key === group;
    const base = sameGroup ? lastGroup.current!.base : before;
    if (sameGroup) past.current.pop();
    past.current.push(changes(current.current, base));
    if (past.current.length > 100) past.current.shift();
    lastGroup.current = group ? { key: group, base } : undefined;
    future.current = [];
    setCanUndo(true);
    setCanRedo(false);
    return true;
  }
  function undo(redo: boolean) {
    lastGroup.current = undefined;
    const from = redo ? future.current : past.current;
    const to = redo ? past.current : future.current;
    const before = current.current;
    const patch = from.at(-1);
    const next = patch && applyChanges(before, patch);
    if (next && save(next)) {
      from.pop();
      to.push(changes(current.current, before));
      setCanUndo(past.current.length > 0);
      setCanRedo(future.current.length > 0);
    }
  }
  function retry() {
    if (!writable) return;
    if (scheduled.current) flushText();
    else persist(current.current);
  }
  async function saveCopy() {
    if (!writable) return;
    flushText();
    await pending.current;
    if (!failed.current) return;
    const original = qc.getQueryData<Whiteboard>(whiteboardKeys.detail(board.uuid));
    try {
      const copy = await whiteboardService.AddWhiteboard(
        { title: copyTitle.current || (original?.title || 'untitled') + ' (copy)' },
        current.current,
      );
      storeDraft(draftKey, null);
      failed.current = false;
      setUnsaved(false);
      void qc.invalidateQueries({ queryKey: whiteboardKeys.all });
      return copy.uuid;
    } catch (error) {
      notifyFailure('WHITEBOARD', 'Could not save a copy.', error);
    }
  }
  return {
    current,
    objects,
    preview,
    commit,
    flushText,
    undo,
    canUndo,
    canRedo,
    unsaved,
    memoryOnly,
    conflict,
    copyTitle: copyTitle.current,
    renameCopy,
    retry,
    saveCopy,
  };
}
