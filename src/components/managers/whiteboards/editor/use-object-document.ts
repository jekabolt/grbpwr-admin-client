import { useRef, useState } from 'react';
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
  const pending = useRef(Promise.resolve());
  const generation = useRef(0);

  const save = (next: BoardObject[]) => {
    if (!writable) return false;
    const objects = resolveConnections(next);
    current.current = objects;
    preview(objects);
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
    return true;
  };

  const lastGroup = useRef<symbol | undefined>(undefined);
  function commit(next: BoardObject[], group?: symbol) {
    const before = current.current;
    if (before === next) return true;
    if (!save(next)) return false;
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
  return { current, objects, preview, commit, undo, canUndo, canRedo };
}
