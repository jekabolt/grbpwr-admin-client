import { useRef, useState } from 'react';
import { notifyFailure } from 'components/shared/notify-failure';
import type { Whiteboard } from '../api/types';
import { useSettle } from '../api/useWhiteboards';
import { whiteboardService } from '../api/whiteboardService';
import { resolveConnections, type BoardObject } from '../model/objects';

export function useObjectDocument(board: Whiteboard, writable: boolean) {
  const settle = useSettle();
  const current = useRef(board.objects ?? []);
  const revision = useRef(board.revision ?? 0);
  const past = useRef<BoardObject[][]>([]);
  const future = useRef<BoardObject[][]>([]);
  const [objects, preview] = useState(current.current);

  const save = (next: BoardObject[]) => {
    if (!writable) return false;
    try {
      next = resolveConnections(next);
      const row = whiteboardService.SaveWhiteboardDocument(board.uuid, next, revision.current);
      revision.current++;
      current.current = next;
      preview(next);
      void settle(row);
      return true;
    } catch (error) {
      preview(current.current);
      notifyFailure('WHITEBOARD', 'Changes could not be saved.', error);
      return false;
    }
  };

  const lastGroup = useRef<symbol | undefined>(undefined);
  function commit(next: BoardObject[], group?: symbol) {
    const before = current.current;
    if (before === next) return true;
    if (!save(next)) return false;
    if (!group || group !== lastGroup.current) past.current = [...past.current.slice(-99), before];
    lastGroup.current = group;
    future.current = [];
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
    }
  }
  return { current, objects, preview, commit, undo };
}
