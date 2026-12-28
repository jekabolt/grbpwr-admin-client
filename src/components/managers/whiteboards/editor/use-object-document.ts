import { fitText, isTextCard } from './text-fit';
import { useRef, useState, useEffect, useCallback, useLayoutEffect } from 'react';
import { notifyFailure } from 'components/shared/notify-failure';
import { useQueryClient } from '@tanstack/react-query';
import type { Whiteboard, WhiteboardDocument } from '../api/types';
import { whiteboardKeys } from '../api/useWhiteboards';
import { whiteboardService } from '../api/whiteboardService';
import { resolveConnections, type BoardObject } from '../model/objects';

export function useObjectDocument(board: WhiteboardDocument & { uuid: string }, writable: boolean) {
  const qc = useQueryClient();
  const current = useRef(board.objects ?? []);
  const revision = useRef(board.revision ?? 0);
  const past = useRef<BoardObject[][]>([]);
  const future = useRef<BoardObject[][]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [objects, preview] = useState(current.current);

  const confirmed = useRef(board.objects);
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
      confirmed.current = current.current;
      preview(current.current);
    }
  }, []);
  const pending = useRef(Promise.resolve());
  const generation = useRef(0);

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
    window.addEventListener('pagehide', flushText);
    return () => {
      window.removeEventListener('pagehide', flushText);
      flushText();
    };
  }, [flushText]);
  const persist = (objects: BoardObject[]) => {
    const batch = generation.current;
    pending.current = pending.current.then(async () => {
      if (batch !== generation.current) return;
      try {
        const { revision: saved, ...updated } = await whiteboardService.SaveWhiteboardDocument(
          board.uuid,
          objects,
          revision.current,
        );
        confirmed.current = objects;
        revision.current = saved;
        qc.setQueryData(whiteboardKeys.document(board.uuid), { objects, revision: saved });
        qc.setQueryData<Whiteboard>(
          whiteboardKeys.detail(board.uuid),
          (row) => row && { ...row, ...updated },
        );
        void qc.invalidateQueries({ queryKey: [...whiteboardKeys.all, 'list'] });
      } catch (error) {
        if (scheduled.current) clearTimeout(scheduled.current.timer);
        scheduled.current = null;
        generation.current++;
        past.current = [];
        future.current = [];
        setCanUndo(false);
        setCanRedo(false);
        lastGroup.current = undefined;
        current.current = confirmed.current;
        preview(confirmed.current);
        notifyFailure('WHITEBOARD', 'Changes could not be saved.', error);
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
    const objects = sameBox || unconnected ? next : resolveConnections(next);
    current.current = objects;
    preview(objects);
    if (typing)
      scheduled.current = {
        timer: window.setTimeout(flushText, 220),
        write: () => persist(objects),
      };
    else persist(objects);
    return true;
  }

  const lastGroup = useRef<symbol | undefined>(undefined);
  function commit(next: BoardObject[], group?: symbol, typing?: BoardObject) {
    const before = current.current;
    if (before === next) return true;
    if (!save(next, typing)) return false;
    if (!group || group !== lastGroup.current) past.current = [...past.current.slice(-99), before];
    lastGroup.current = group;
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
    const next = from.at(-1);
    if (next && save(next)) {
      from.pop();
      to.push(before);
      setCanUndo(past.current.length > 0);
      setCanRedo(future.current.length > 0);
    }
  }
  return { current, objects, preview, commit, flushText, undo, canUndo, canRedo };
}
