import { useDraggable } from '@dnd-kit/core';
import type { TaskInboxItem } from 'api/proto-http/admin';
import { agoWord } from 'components/home/model';
import { personTag, usePeopleDirectory } from 'components/people/directory';
import { cn } from 'lib/utility';
import { useContext, useEffect, useRef, useState } from 'react';
import { Button, Chip, ClockIcon, Close, EmptyCell, Glyph, Media, Pill, Text } from 'ui';
import { Task, TaskPriority, TaskRelation, TaskStatus } from '../api/types';
import { useInboxByTask } from '../inbox/inbox-data';
import { dueRelative, PRIORITY_LABEL, STATUS_LABEL, STATUSES } from '../utils/meta';
import { openBlockers } from '../utils/relations';
import { AvatarStack } from './avatar-stack';
import { BoardTasksContext, ParentLine, SubtaskCounter, SubtaskList } from './subtask-nest';
import { watchExtraTouches } from './task-sensors';
import { OptionRow, PickerSheet } from './task-form-shell';

/**
 * (v4 notes, kept for PriorityTag — the card itself is v5, see TaskCardBody.)
 * tskCard v4 — the title leads. The first attached media (resolved by the list read)
 * becomes one compact square beside it; a card with no media keeps the text column full width.
 *
 * Priority stops being a bespoke hue map: urgent fills ink (Chip), high is an ink
 * outline, everything lower is a quiet grey Pill — weight carries urgency, no health
 * colours borrowed. Assignees are an overlapping `AvatarStack`; labels are read-only Pills on
 * desktop and yield to operational metadata on a phone.
 */

// tskPriority — urgent is the one red, filled tag (owner 16.12, mockup «strip»: priority must
// read on the board at a glance); high is an ink outline, lower ranks a quiet grey Pill.
export function PriorityTag({ priority }: { priority: TaskPriority }) {
  if (priority === 'TASK_PRIORITY_UNKNOWN') return null;
  const label = PRIORITY_LABEL[priority];
  if (priority === 'TASK_PRIORITY_URGENT')
    return (
      <Chip selected tone='error'>
        {label}
      </Chip>
    );
  if (priority === 'TASK_PRIORITY_HIGH') return <Pill tone='ink'>{label}</Pill>;
  return <Pill tone='mut'>{label}</Pill>;
}

// Цвет левой полоски карточки. `!` — чтобы перебить общий цвет рамки и её hover.
const PRIORITY_EDGE: Record<TaskPriority, string | false> = {
  TASK_PRIORITY_UNKNOWN: false,
  TASK_PRIORITY_LOW: '!border-l-borderColor',
  TASK_PRIORITY_MEDIUM: '!border-l-labelColor',
  TASK_PRIORITY_HIGH: '!border-l-textColor',
  TASK_PRIORITY_URGENT: '!border-l-error',
};

const SLOW_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const SLOW_STATUSES: TaskStatus[] = [
  'TASK_STATUS_TODO',
  'TASK_STATUS_IN_PROGRESS',
  'TASK_STATUS_REVIEW',
];

function slowDaysInColumn(task: Task): number | null {
  if (!SLOW_STATUSES.includes(task.status)) return null;
  const statusSince = Date.parse(task.statusSince);
  if (!Number.isFinite(statusSince)) return null;
  const days = Math.floor((Date.now() - statusSince) / DAY_MS);
  return days >= SLOW_DAYS ? days : null;
}

/**
 * СТАТУС С КАРТОЧКИ — путь переезда без драга. На телефоне слово открывает нижнюю шторку с
 * крупными строками; на чтении остаётся обычным pill. Обёртка глушит события, иначе нажатие
 * поднимало бы карточку или открывало задачу. События Radix-портала тоже всплывают через неё.
 */
function StatusPicker({
  task,
  onMove,
}: {
  task: Task;
  onMove?: (task: Task, status: TaskStatus) => void;
}) {
  const [open, setOpen] = useState(false);
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  if (!onMove) {
    return (
      <span className='shrink-0 sm:hidden'>
        <Pill tone='ink'>{STATUS_LABEL[task.status]}</Pill>
      </span>
    );
  }

  return (
    <div className='shrink-0 sm:hidden' onPointerDown={stop} onKeyDown={stop} onClick={stop}>
      <PickerSheet
        phone
        open={open}
        onOpenChange={setOpen}
        title='status'
        trigger={
          <Button
            type='button'
            variant='default'
            aria-label={`status: ${STATUS_LABEL[task.status]}`}
            className='ui-menu-row flex min-h-11 min-w-11 items-center justify-end'
          >
            <Pill tone='ink'>{STATUS_LABEL[task.status]}</Pill>
          </Button>
        }
      >
        {STATUSES.map((status) => (
          <OptionRow
            key={status}
            selected={task.status === status}
            onClick={() => {
              onMove(task, status);
              setOpen(false);
            }}
          >
            {STATUS_LABEL[status]}
          </OptionRow>
        ))}
      </PickerSheet>
    </div>
  );
}

// Blocked card (owner 18.12, mockup «blocked card» C): the lock leads the title and the first open
// blocker is named on the card, so it reads without a hover and on a phone.
function BlockerLine({ blockers }: { blockers: TaskRelation[] }) {
  const board = useContext(BoardTasksContext);
  const first = blockers[0];
  const ticker = board?.get(first.taskId)?.ticker;
  return (
    <Text
      size='micro'
      variant='label'
      component='span'
      title={blockers.map((b) => b.title || 'untitled').join(', ')}
      className='flex min-w-0 items-baseline gap-1.5 border-t border-hairline pt-2'
    >
      {ticker && (
        <span className='shrink-0 uppercase tabular-nums tracking-label text-textColor'>
          {ticker}
        </span>
      )}
      <span className='min-w-0 truncate'>{first.title || 'untitled'}</span>
      {blockers.length > 1 && (
        <span className='shrink-0 tabular-nums text-textColor'>+{blockers.length - 1}</span>
      )}
    </Text>
  );
}

// Alerts on the card (owner's pick 18.12, mockup «alerts c»): the newest unread inbox line about
// the task, in blue under the title; opening the task reads it.
function InboxNote({ item }: { item: TaskInboxItem }) {
  const { who } = usePeopleDirectory();
  const actor = personTag(who(item.actor));
  const ago = agoWord(item.createdAt, new Date());
  const text =
    item.kind === 'TASK_INBOX_KIND_COMMENT'
      ? `${actor} commented · ${ago}`
      : item.kind === 'TASK_INBOX_KIND_ASSIGNED'
        ? 'assigned you'
        : item.kind === 'TASK_INBOX_KIND_MENTION'
          ? 'mentioned you'
          : 'blocker closed';
  return (
    <Text size='micro' component='span' className='-mt-1 truncate text-warning'>
      {text}
    </Text>
  );
}

// Presentational card body — reused by the sortable card and the drag overlay.
// tskCard v5 «picture» (owner pick 19.10): photo, title, one row — priority mark + due on the
// left, people (and the phone's status pill) on the right. Checklist, files and labels live
// on the task page only.
export function TaskCardBody({
  task,
  dragging,
  onMove,
  compact = false,
  framed = true,
  nest,
  slim,
  inbox,
}: {
  task: Task;
  dragging?: boolean;
  /** Board card: the newest unread inbox line about this task (blue dot + one line). */
  inbox?: TaskInboxItem;
  /** Set = the phone status pill can move the card. */
  onMove?: (task: Task, status: TaskStatus) => void;
  /** Horizontal card used by compact task lists; its optional cover is exactly 44px. */
  compact?: boolean;
  /** The parent owns the outline when the body is composed inside another clickable card. */
  framed?: boolean;
  /** Board card only: «in <parent>» on a lone subtask, the counter and open list on a parent. */
  nest?: { open: boolean; onToggle: () => void; onOpen: (task: Task) => void };
  /**
   * Task page card (owner pick 18.12, mockup DuLMLd8ECn8eY5Shq1Dj3Z «cards»): the same frame and
   * strip, lighter inside — title with × in its corner, ticker, overdue only, people, status word.
   */
  slim?: { onRemove?: () => void; removeLabel?: string; struck?: boolean };
}) {
  const t = task.task;
  // Решённая карточка не краснеет: done и архив показывают срок нейтральной датой.
  const due = dueRelative(t.dueDate, task.status === 'TASK_STATUS_DONE' || !!task.archivedAt);
  const cover = task.media[0];
  // No media: the first library picture the list resolved (`Task.coverUrl`).
  const coverUrl = cover?.thumbnail || cover?.fullSize || task.coverUrl;
  const isArchived = !!task.archivedAt;
  const slowDays = slowDaysInColumn(task);
  // Заархивированный блокер считается ОТКРЫТЫМ, пока не done (довод — в `utils/relations.ts`).
  // Тихая карточка в колонке done (владелец 18.12, макет CwfwsBQ98E5B7c8xRUh31T «done» A): серое
  // название, тикер и люди; без полоски, приоритета, срока, замка. Не зачёркивается — зачёркнуто
  // только сделанное среди несделанного (строки nest, закрытый блокер, поиск).
  const quiet = !!nest && task.status === 'TASK_STATUS_DONE';
  const blockers = quiet ? [] : openBlockers(task.relations);

  const frame = cn(
    'relative flex bg-bgColor transition-[border-color,transform] duration-150',
    compact ? 'min-h-16 flex-row' : 'flex-col',
    framed && 'border',
    framed &&
      (dragging
        ? 'border-textColor'
        : 'border-borderColor hover:-translate-y-0.5 hover:border-textColor motion-reduce:hover:translate-y-0'),
    // Полоска приоритета: левый край рамки толще и окрашен; без приоритета — обычная рамка.
    framed && !quiet && t.priority !== 'TASK_PRIORITY_UNKNOWN' && 'border-l-4',
    framed && !quiet && PRIORITY_EDGE[t.priority],
    isArchived && 'opacity-60',
  );

  if (slim) {
    const settled = task.status === 'TASK_STATUS_DONE';
    return (
      <div className={cn(frame, 'group h-full')}>
        <div className='flex flex-1 flex-col justify-between gap-2 p-2.5'>
          <div className='flex items-start gap-2'>
            <Text
              className={cn(
                'min-w-0 flex-1 [overflow-wrap:anywhere] font-bold leading-snug',
                settled && 'text-labelColor',
                slim.struck && 'line-through',
              )}
            >
              {blockers.length > 0 && !settled && (
                <Glyph
                  name='lock'
                  aria-label='blocked'
                  className='mr-1 inline size-3.5 align-text-bottom'
                />
              )}
              {t.title || 'untitled'}
            </Text>
            {slim.onRemove && (
              <Close
                aria-label={slim.removeLabel}
                onPointerDown={(e: React.PointerEvent) => e.stopPropagation()}
                onKeyDown={(e: React.KeyboardEvent) => e.stopPropagation()}
                onClick={(e: React.MouseEvent) => {
                  e.stopPropagation();
                  slim.onRemove?.();
                }}
                className='-mt-2.5 -mr-2.5 [@media(pointer:coarse)]:h-[var(--menu-row,2.75rem)] [@media(pointer:coarse)]:py-1 text-labelColor hover:text-textColor focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:hover)]:opacity-0'
              />
            )}
          </div>
          <div className='flex items-center justify-between gap-2'>
            <span className='flex min-w-0 items-center gap-1.5'>
              {task.ticker && (
                <Text
                  size='micro'
                  variant='label'
                  component='span'
                  className='shrink-0 uppercase tabular-nums tracking-label'
                >
                  {task.ticker}
                </Text>
              )}
              {due.state === 'overdue' && (
                <Text
                  size='micro'
                  component='span'
                  title={due.date}
                  className='shrink-0 font-bold uppercase tracking-label text-error'
                >
                  {due.label}
                </Text>
              )}
            </span>
            <span className='flex min-w-0 items-center gap-2'>
              <AvatarStack names={t.assignees} withTags className='max-w-26' />
              <Text
                size='micro'
                variant='label'
                component='span'
                className='uppercase tracking-label'
              >
                {STATUS_LABEL[task.status]}
              </Text>
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={frame}>
      {coverUrl && (
        <div
          className={cn(
            compact
              ? 'm-2.5 mr-0 size-11 shrink-0 self-center overflow-hidden border border-borderColor'
              : 'border-b border-borderColor',
            quiet && 'opacity-50',
          )}
        >
          <Media
            src={coverUrl}
            alt=''
            pixelPreview={cover?.pixelPreview}
            blurhash={cover?.blurhash}
            aspectRatio={compact ? 'auto' : '4/3'}
            fit='cover'
          />
        </div>
      )}

      <div className={cn('flex flex-col gap-2 p-2.5', compact && 'min-w-0 flex-1 justify-center')}>
        {nest && task.parentTaskId > 0 && <ParentLine parentId={task.parentTaskId} />}
        <Text
          className={cn(
            'leading-snug [overflow-wrap:anywhere]',
            quiet ? 'text-labelColor' : 'font-bold',
            compact ? 'truncate' : 'line-clamp-2',
          )}
        >
          {blockers.length > 0 && (
            <Glyph
              name='lock'
              aria-label='blocked'
              className='mr-1 inline size-3.5 align-text-bottom'
            />
          )}
          {t.title}
        </Text>
        {inbox && <InboxNote item={inbox} />}

        <div
          className={cn(
            'flex items-center justify-between gap-2',
            compact ? 'min-h-0' : 'min-h-8 sm:min-h-0',
          )}
        >
          <span className='flex min-w-0 flex-wrap items-center gap-1.5'>
            {task.ticker && (
              <Text
                size='micro'
                variant='label'
                component='span'
                className='shrink-0 uppercase tabular-nums tracking-label'
              >
                {task.ticker}
              </Text>
            )}
            {!quiet && <PriorityTag priority={t.priority} />}
            {!quiet && due.state !== 'none' && (
              <Text
                size='micro'
                component='span'
                title={due.date}
                className={cn(
                  'shrink-0 uppercase tracking-label',
                  (due.state === 'overdue' || due.state === 'today') && 'font-bold',
                  due.state === 'overdue'
                    ? 'text-error'
                    : due.state === 'today' || due.state === 'soon'
                      ? 'text-textColor'
                      : 'text-labelColor',
                )}
              >
                {due.label}
              </Text>
            )}
            {slowDays !== null && (
              <Text
                size='micro'
                variant='label'
                component='span'
                aria-label={`in column ${slowDays} days`}
                title={`${slowDays} days in this column`}
                className='flex shrink-0 items-center gap-1 tabular-nums'
              >
                <ClockIcon aria-hidden='true' className='size-3' />
                {slowDays}d
              </Text>
            )}
            {isArchived && <Pill tone='ink'>archived</Pill>}
          </span>
          <span className='flex min-w-0 items-center gap-2'>
            <AvatarStack names={t.assignees} withTags className='max-w-26' />
            <StatusPicker task={task} onMove={onMove} />
          </span>
        </div>
        {nest && task.subtaskTotal > 0 && (
          <SubtaskCounter task={task} open={nest.open} onToggle={nest.onToggle} />
        )}
        {blockers.length > 0 && <BlockerLine blockers={blockers} />}
      </div>
      {nest?.open && task.subtaskTotal > 0 && <SubtaskList task={task} onOpen={nest.onOpen} />}
      {inbox && (
        <span aria-label='unread' className='absolute right-1.5 top-1.5 size-1.5 bg-warning' />
      )}
    </div>
  );
}

// Match the board's sm:flex layout at the start of each gesture, including after a resize.
function hasMultipleColumns() {
  return window.matchMedia('(min-width: 40rem)').matches;
}

export function DraggableTask({
  task,
  onOpen,
  onMove,
  disabled,
  held,
}: {
  task: Task;
  onOpen: (task: Task) => void;
  onMove: (task: Task, status: TaskStatus) => void;
  disabled?: boolean;
  /** Lifted off the board: `hold` keeps its room for the first measure, `gone` gives it up. */
  held?: 'hold' | 'gone';
}) {
  const [nestOpen, setNestOpen] = useState(false);
  const [swipeX, setSwipeX] = useState(0);
  const [trackingSwipe, setTrackingSwipe] = useState(false);
  const swipe = useRef<{
    stopWatching: () => void;
    pointerId: number;
    x: number;
    y: number;
    latestX: number;
    axis: 'pending' | 'x' | 'y';
  } | null>(null);
  useEffect(() => () => swipe.current?.stopWatching(), []);
  const suppressClickUntil = useRef(0);
  const { setNodeRef, attributes, listeners } = useDraggable({ id: task.id, disabled });
  const inbox = useInboxByTask().get(task.id);

  const adjacentStatus = (direction: -1 | 1) => {
    const index = STATUSES.indexOf(task.status);
    return STATUSES[Math.max(0, Math.min(STATUSES.length - 1, index + direction))];
  };
  const direction: -1 | 1 = swipeX < 0 ? -1 : 1;
  const swipeTarget = adjacentStatus(direction);
  const swipeArmed = Math.abs(swipeX) >= 72 && swipeTarget !== task.status;

  const finishSwipe = (cancelled = false) => {
    const gesture = swipe.current;
    if (!gesture) return;
    const target = adjacentStatus(gesture.latestX < 0 ? -1 : 1);
    gesture.stopWatching();
    if (!cancelled && !disabled && gesture.axis === 'x' && Math.abs(gesture.latestX) >= 72) {
      onMove(task, target);
    }
    swipe.current = null;
    setTrackingSwipe(false);
    setSwipeX(0);
  };

  return (
    <div
      ref={setNodeRef}
      data-task-card={held ? undefined : task.id}
      {...attributes}
      {...listeners}
      onTouchStart={(event) => {
        if (hasMultipleColumns()) listeners?.onTouchStart?.(event);
      }}
      onClick={(event) => {
        if (Date.now() < suppressClickUntil.current) {
          suppressClickUntil.current = 0;
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        onOpen(task);
      }}
      aria-label={`Open task: ${task.task.title}`}
      className={cn(
        // Keyboard focus (j/k, tab) in the brand blue — owner pick «b», mockup YWbkzzsx61TfiLdMWbp7TC.
        // `outline-solid`, not `outline`: tailwind-merge folds `outline` into the colour class and drops it,
        // and `outline-none` leaves the style at none — the ring never drew.
        'select-none outline-none',
        disabled ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing',
        held && 'invisible',
        held === 'gone' && '-mb-1.5 h-0 shrink-0 overflow-hidden',
      )}
    >
      <div className='relative overflow-hidden'>
        {!disabled && swipeX !== 0 && (
          <div
            aria-hidden
            className={cn(
              'absolute inset-0 flex items-center px-4',
              direction === 1 ? 'justify-start' : 'justify-end',
              swipeArmed ? 'bg-textColor text-bgColor' : 'bg-pageBg text-labelColor',
            )}
          >
            <Text
              size='micro'
              variant='uppercase'
              tracking='label'
              component='span'
              className='!text-inherit'
            >
              {swipeTarget === task.status ? (
                <EmptyCell />
              ) : (
                `${direction === 1 ? '→' : '←'} ${STATUS_LABEL[swipeTarget]}`
              )}
            </Text>
          </div>
        )}
        <div
          className={cn(
            'relative select-none max-sm:touch-pan-y sm:[-webkit-touch-callout:none]',
            !trackingSwipe &&
              'transition-transform duration-150 ease-out motion-reduce:transition-none',
          )}
          style={{ transform: `translateX(${swipeX}px)` }}
          onPointerDown={(event) => {
            if (
              disabled ||
              !event.isPrimary ||
              event.pointerType !== 'touch' ||
              hasMultipleColumns()
            )
              return;
            swipe.current = {
              stopWatching: watchExtraTouches(() => finishSwipe(true)),
              pointerId: event.pointerId,
              x: event.clientX,
              y: event.clientY,
              latestX: 0,
              axis: 'pending',
            };
          }}
          onPointerMove={(event) => {
            const gesture = swipe.current;
            if (!gesture || gesture.pointerId !== event.pointerId) return;
            const dx = event.clientX - gesture.x;
            const dy = event.clientY - gesture.y;
            gesture.latestX = dx;
            if (gesture.axis === 'pending') {
              if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
              if (Math.abs(dy) >= Math.abs(dx)) {
                gesture.axis = 'y';
                return;
              }
              if (Math.abs(dx) < Math.abs(dy) * 1.2) return;
              gesture.axis = 'x';
              suppressClickUntil.current = Date.now() + 500;
              setTrackingSwipe(true);
              event.currentTarget.setPointerCapture?.(event.pointerId);
            }
            if (gesture.axis !== 'x') return;
            event.preventDefault();
            setSwipeX(Math.max(-120, Math.min(120, dx)));
          }}
          onPointerUp={(event) => {
            if (swipe.current?.pointerId === event.pointerId) finishSwipe();
          }}
          onPointerCancel={(event) => {
            if (swipe.current?.pointerId === event.pointerId) finishSwipe(true);
          }}
        >
          <TaskCardBody
            task={task}
            onMove={disabled ? undefined : onMove}
            nest={{ open: nestOpen, onToggle: () => setNestOpen((v) => !v), onOpen }}
            inbox={inbox}
          />
        </div>
      </div>
    </div>
  );
}
