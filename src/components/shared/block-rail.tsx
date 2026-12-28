import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { restrictToVerticalAxis } from '@dnd-kit/modifiers';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { cn } from 'lib/utility';
import { useEffect, useState, type MutableRefObject, type ReactNode } from 'react';
import { Button, AddDoor, Close, Text } from 'ui';
import { SortableEntity } from './sortable-entity';

export interface BlockRailProps {
  readOnly?: boolean;
  entityRefs: MutableRefObject<Record<string, HTMLDivElement | null>>;
  arrayHelpers: { move: (from: number, to: number) => void };
  deletedIndicesRef: MutableRefObject<Set<string>>;
  onDeletedIndicesChange?: () => void;
  onSelectBlock: (uid: string) => void;
  selectedUid: string | null;
  onAddClick: () => void;
}

interface BlockSummary {
  uid: string;
  label: string;
  summary?: string;
  thumb?: string;
  audience?: string;
  incomplete: boolean;
}

/** All three editors retain deleted rows until save. The form, preview and
 * sortable list must agree on the same uid even after a reorder. */
export function BlockRail({
  rows,
  readOnly = false,
  entityRefs,
  arrayHelpers,
  deletedIndicesRef,
  onDeletedIndicesChange,
  onSelectBlock,
  selectedUid,
  onAddClick,
  empty,
}: BlockRailProps & {
  rows: BlockSummary[];
  empty?: ReactNode;
}) {
  const [removed, setRemoved] = useState(() => new Set(deletedIndicesRef.current));
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const ids = rows.map((row) => row.uid);
  useEffect(() => {
    // A saved or reset form can replace all the blocks while the list stays mounted.
    if (removed.size) {
      const live = new Set(rows.map((r) => r.uid));
      const remaining = new Set([...removed].filter((id) => live.has(id)));
      if (remaining.size !== removed.size) {
        setRemoved(remaining);
        return;
      }
    }
    const previous = deletedIndicesRef.current;
    if (previous.size === removed.size && [...removed].every((id) => previous.has(id))) return;
    deletedIndicesRef.current = new Set(removed);
    onDeletedIndicesChange?.();
  }, [rows, removed, deletedIndicesRef, onDeletedIndicesChange]);
  function changeRemoved(uid: string, deleted: boolean) {
    setRemoved((prev) => {
      const next = new Set(prev);
      if (deleted) next.add(uid);
      else next.delete(uid);
      return next;
    });
  }
  function move({ active, over }: DragEndEvent) {
    if (readOnly || !over || active.id === over.id) return;
    const from = ids.indexOf(String(active.id)),
      to = ids.indexOf(String(over.id));
    if (from >= 0 && to >= 0) arrayHelpers.move(from, to);
  }
  return (
    <div className='flex min-w-0 flex-col gap-2'>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={[restrictToVerticalAxis]}
        onDragEnd={move}
      >
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          {rows.map(({ uid, label, summary, thumb, audience, incomplete }, index) => {
            const deleted = removed.has(uid);
            return (
              <SortableEntity key={uid} uid={uid} disabled={deleted || readOnly}>
                {({ setNodeRef, style, dragHandleProps }) => (
                  <div
                    ref={(el) => {
                      setNodeRef(el);
                      entityRefs.current[uid] = el;
                    }}
                    style={style}
                    className={cn(
                      'ui-command-strip flex min-w-0 scroll-mt-4 items-center gap-1 border border-borderColor bg-bgColor p-1',
                      deleted ? 'border-dashed' : selectedUid === uid && 'border-textColor',
                    )}
                  >
                    {deleted ? (
                      <>
                        <Text
                          variant='inactive'
                          size='small'
                          className='min-w-0 flex-1 truncate px-1'
                        >
                          #{index + 1} {label} deleted
                        </Text>
                        <Button
                          variant='underline'
                          size='xs'
                          className='shrink-0'
                          disabled={readOnly}
                          onClick={() => changeRemoved(uid, false)}
                        >
                          restore
                        </Button>
                      </>
                    ) : (
                      <>
                        {!readOnly && (
                          <Button
                            variant='surface'
                            aria-label='drag to reorder block'
                            {...dragHandleProps}
                            className='flex size-8 shrink-0 cursor-grab touch-none items-center justify-center text-labelColor hover:text-textColor active:cursor-grabbing'
                          >
                            ⠿
                          </Button>
                        )}
                        <Button
                          variant='surface'
                          disabled={readOnly}
                          aria-pressed={selectedUid === uid}
                          onClick={() => onSelectBlock(uid)}
                          className='flex min-h-8 min-w-0 flex-1 items-center gap-2 text-left'
                        >
                          {thumb && (
                            <img
                              src={thumb}
                              alt=''
                              className='size-8 shrink-0 border border-borderColor object-cover'
                            />
                          )}
                          <span className='flex min-w-0 flex-1 flex-col'>
                            <span className='flex items-center gap-1'>
                              <Text
                                component='span'
                                variant='inactive'
                                size='small'
                                className='shrink-0'
                              >
                                #{index + 1}
                              </Text>
                              <Text
                                component='span'
                                variant='uppercase'
                                size='small'
                                className='truncate'
                              >
                                {label}
                              </Text>
                              {incomplete && (
                                <span
                                  className='shrink-0 bg-error px-1 text-small text-bgColor'
                                  title='incomplete'
                                  aria-label='incomplete'
                                >
                                  !
                                </span>
                              )}
                            </span>
                            {summary && (
                              <Text
                                component='span'
                                variant='label'
                                size='small'
                                className='truncate'
                              >
                                {summary}
                              </Text>
                            )}
                            {audience && (
                              <Text
                                component='span'
                                variant='uppercase'
                                size='small'
                                className='truncate text-labelColor'
                              >
                                {audience}
                              </Text>
                            )}
                          </span>
                        </Button>
                        {!readOnly && (
                          <Close
                            aria-label='delete block'
                            onClick={() => changeRemoved(uid, true)}
                          />
                        )}
                      </>
                    )}
                  </div>
                )}
              </SortableEntity>
            );
          })}
        </SortableContext>
      </DndContext>
      {!ids.some((id) => !removed.has(id)) &&
        (readOnly ? (
          <Text size='small' variant='label'>
            no blocks
          </Text>
        ) : (
          empty ?? (
            <Text variant='label' size='small' className='px-1 py-2'>
              no blocks yet — add your first one below
            </Text>
          )
        ))}
      {!readOnly && (
        <AddDoor className='min-h-14 py-4' onClick={onAddClick}>
          block
        </AddDoor>
      )}
    </div>
  );
}
