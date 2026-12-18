import { PersonAvatar } from 'components/people/person';
import { cn } from 'lib/utility';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Glyph, Input, Text } from 'ui';
import type { Task } from '../api/types';
import { QUICK_LABEL, QuickKind, useTaskQuick } from './task-quick';

/** A key cap: «a», «⌘ k». */
export function KeyCap({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        'inline-flex min-w-4 items-center justify-center border border-borderColor bg-bgColor px-1 font-sans text-nano uppercase leading-4 text-labelColor',
        className,
      )}
    >
      {children}
    </kbd>
  );
}

/**
 * One field + rows: assign, priority, status, board for one task. ↑↓ move, ↵ picks, a digit picks
 * straight away, esc closes. People toggle (several) and are written once, on close.
 */
export function QuickList({
  task,
  kind,
  onDone,
}: {
  task: Task;
  kind: QuickKind;
  onDone: () => void;
}) {
  const quick = useTaskQuick(task);
  const [query, setQuery] = useState('');
  const seen = useRef(task.task.assignees);
  const [people, setPeople] = useState<string[]>(task.task.assignees);
  const peopleRef = useRef(people);
  peopleRef.current = people;
  const all = quick.options(kind);
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? all.filter((o) => o.label.toLowerCase().includes(q)) : all;
  }, [all, query]);
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      all.findIndex((o) => o.on),
    ),
  );
  const list = useRef<HTMLDivElement>(null);

  // People are written when the list goes away, however it goes (esc, a click outside, ↵).
  useEffect(
    () => () => {
      if (kind === 'assign') void quick.setAssignees(peopleRef.current, seen.current);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  useEffect(() => {
    list.current
      ?.querySelector<HTMLElement>(`[data-row="${index}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  const choose = (key: string | undefined) => {
    if (key === undefined) return;
    if (kind === 'assign') {
      setPeople((p) => (p.includes(key) ? p.filter((h) => h !== key) : [...p, key]));
      return;
    }
    void quick.pick(kind, key);
    onDone();
  };

  return (
    <div className='flex min-h-0 flex-col'>
      <Input
        name={`quick-${kind}`}
        type='text'
        value={query}
        autoFocus
        autoComplete='off'
        placeholder={QUICK_LABEL[kind]}
        aria-label={QUICK_LABEL[kind]}
        className='min-h-8 border-0 border-b border-borderColor'
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
          setQuery(e.target.value);
          setIndex(0);
        }}
        onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setIndex((x) => Math.min(rows.length - 1, x + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setIndex((x) => Math.max(0, x - 1));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            if (kind === 'assign' && !rows[index]) onDone();
            else choose(rows[index]?.key);
          } else if (!query && /^[0-9]$/.test(e.key)) {
            const hit = all.find((o) => o.digit === e.key);
            if (hit) {
              e.preventDefault();
              choose(hit.key);
            }
          }
        }}
      />
      <div ref={list} role='listbox' className='max-h-72 min-h-0 overflow-y-auto'>
        {rows.length === 0 ? (
          <Text size='micro' variant='label' component='p' className='px-2.5 py-3'>
            nothing
          </Text>
        ) : (
          rows.map((o, i) => {
            const on = kind === 'assign' ? people.includes(o.key) : o.on;
            return (
              <Button
                key={o.key}
                type='button'
                role='option'
                aria-selected={i === index}
                data-row={i}
                onMouseMove={() => setIndex(i)}
                onClick={() => choose(o.key)}
                className={cn(
                  'flex min-h-8 w-full items-center gap-2 border-l-2 px-2.5 text-left',
                  i === index ? 'border-l-textColor bg-pageBg' : 'border-l-transparent bg-bgColor',
                )}
              >
                <span className='flex size-3 shrink-0 items-center'>
                  {on && <Glyph name='check' className='size-3' />}
                </span>
                {kind === 'assign' && <PersonAvatar handle={o.key} size={18} />}
                <Text component='span' className='min-w-0 flex-1 truncate'>
                  {o.label}
                </Text>
                {o.digit && <KeyCap className='max-sm:hidden'>{o.digit}</KeyCap>}
              </Button>
            );
          })
        )}
      </div>
    </div>
  );
}
