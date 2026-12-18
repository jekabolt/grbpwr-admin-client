import * as Popover from '@radix-ui/react-popover';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ConfirmationModal, PopoverContent, Text } from 'ui';
import type { Task } from '../api/types';
import { PHONE_QUERY, useMediaQuery } from '../hooks/useMediaQuery';
import { keyIsTaken, setFocusedTask } from './focused-task';
import { KeyCap, QuickList } from './quick-list';
import type { QuickKind } from './task-quick';

const CARD = '[data-task-card]';
const KIND: Record<string, QuickKind> = { a: 'assign', p: 'priority', s: 'status' };

const SHEET: { group: string; rows: [string[], string][] }[] = [
  {
    group: 'board',
    rows: [
      [['c'], 'new task'],
      [['/'], 'search'],
      [['j', 'k'], 'next · previous'],
      [['↵'], 'open'],
      [['esc'], 'clear focus'],
    ],
  },
  {
    group: 'focused card',
    rows: [
      [['a'], 'assign'],
      [['p'], 'priority'],
      [['s'], 'status'],
    ],
  },
  {
    group: 'anywhere',
    rows: [
      [['⌘', 'k'], 'commands'],
      [['?'], 'keys'],
    ],
  },
];

/**
 * The key by its place on the keyboard, not its letter: on the Russian layout j/k type «о/л»,
 * and the board keys must still work. Non-letter keys (↵, esc) keep `key`.
 */
function keyOf(e: KeyboardEvent): string {
  if (e.code === 'Slash') return e.shiftKey ? '?' : '/';
  const letter = /^Key([A-Z])$/.exec(e.code);
  if (letter) return letter[1].toLowerCase();
  return e.key.length === 1 ? e.key.toLowerCase() : e.key;
}

function cards(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(CARD));
}

function cardEl(id: number): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-task-card="${id}"]`);
}

/**
 * Linear-style keys on the board (desktop only): c new, / search, j/k between cards (real DOM
 * focus, so the card's own focus ring shows), ↵ opens, a/p/s pick on the focused card, ? lists the
 * keys. Silent while typing, in the editor or under any dialog or popover.
 */
export function BoardKeys({
  tasks,
  canWrite,
  onNew,
}: {
  tasks: Task[];
  canWrite: boolean;
  onNew: () => void;
}) {
  const phone = useMediaQuery(PHONE_QUERY);
  const byId = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  const byIdRef = useRef(byId);
  byIdRef.current = byId;
  const [picker, setPicker] = useState<{ id: number; kind: QuickKind } | null>(null);
  const [sheet, setSheet] = useState(false);

  // The focused card, for ⌘K: whatever card holds DOM focus, by key, click or tab.
  useEffect(() => {
    const on = (e: FocusEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.<HTMLElement>(CARD);
      if (el) setFocusedTask(byIdRef.current.get(Number(el.dataset.taskCard)) ?? null);
      else if (
        !(e.target as HTMLElement | null)?.closest?.(
          '[role="dialog"], [data-radix-popper-content-wrapper]',
        )
      )
        setFocusedTask(null);
    };
    document.addEventListener('focusin', on);
    return () => {
      document.removeEventListener('focusin', on);
      setFocusedTask(null);
    };
  }, []);

  useEffect(() => {
    if (phone) return;
    const on = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (keyIsTaken(e)) return;
      const active = (document.activeElement as HTMLElement | null)?.closest?.<HTMLElement>(CARD);
      const key = keyOf(e);

      if (key === 'j' || key === 'k') {
        const list = cards();
        if (!list.length) return;
        const at = active ? list.indexOf(active) : -1;
        const next =
          at < 0 ? 0 : Math.max(0, Math.min(list.length - 1, at + (key === 'j' ? 1 : -1)));
        e.preventDefault();
        list[next].focus({ preventScroll: true });
        list[next].scrollIntoView({ block: 'nearest', inline: 'nearest' });
      } else if (key === 'Enter' && active) {
        e.preventDefault();
        active.click();
      } else if (key === 'Escape' && active) {
        active.blur();
        setFocusedTask(null);
      } else if (KIND[key] && active && canWrite) {
        e.preventDefault();
        setPicker({ id: Number(active.dataset.taskCard), kind: KIND[key] });
      } else if (key === 'c' && canWrite && !e.shiftKey) {
        e.preventDefault();
        onNew();
      } else if (key === '/') {
        const field = document.getElementById('task-search');
        if (!field) return;
        e.preventDefault();
        field.focus();
      } else if (key === '?') {
        e.preventDefault();
        setSheet(true);
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [phone, canWrite, onNew]);

  const task = picker ? byId.get(picker.id) : undefined;
  const anchor = useMemo(() => ({ current: picker ? cardEl(picker.id) : null }), [picker]);
  const closePicker = () => {
    const id = picker?.id;
    setPicker(null);
    // Back on the card it came from, so j/k carry on from there.
    if (id != null) requestAnimationFrame(() => cardEl(id)?.focus({ preventScroll: true }));
  };

  if (phone) return null;
  return (
    <>
      {picker && task && anchor.current && (
        <Popover.Root open onOpenChange={(o) => !o && closePicker()}>
          <Popover.Anchor virtualRef={anchor as React.RefObject<HTMLElement>} />
          <PopoverContent className='w-60'>
            <QuickList task={task} kind={picker.kind} onDone={closePicker} />
          </PopoverContent>
        </Popover.Root>
      )}
      <ConfirmationModal
        open={sheet}
        onOpenChange={setSheet}
        onConfirm={() => {}}
        hideActions
        width='sm'
        title='keys'
      >
        <div className='flex flex-col'>
          {SHEET.map((g) => (
            <section key={g.group} aria-label={g.group}>
              <Text
                size='nano'
                variant='uppercase'
                tracking='label'
                component='p'
                className='pb-1 pt-3 text-labelColor first:pt-0'
              >
                {g.group}
              </Text>
              {g.rows.map(([keys, label]) => (
                <div
                  key={label}
                  className='flex items-center justify-between border-b border-hairline py-1.5 last:border-b-0'
                >
                  <Text component='span'>{label}</Text>
                  <span className='flex gap-1'>
                    {keys.map((k) => (
                      <KeyCap key={k}>{k}</KeyCap>
                    ))}
                  </span>
                </div>
              ))}
            </section>
          ))}
        </div>
      </ConfirmationModal>
    </>
  );
}
