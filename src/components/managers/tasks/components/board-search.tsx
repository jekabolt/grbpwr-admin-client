import { useRef, useState, type ReactNode } from 'react';
import { Button, Close, Input, Text, useListboxNavigation } from 'ui';
import { cn } from 'lib/utility';
import type { TaskBoardEntry } from '../api/types';
import { normalizeQuery } from '../utils/search';

// Eight rows already fill the short tablet rail. Smaller teams keep the original picker.
export const BOARD_SEARCH_MIN = 8;

export function BoardSearch({
  boards,
  activeId,
  boardCount,
  onPick,
  children,
}: {
  boards: TaskBoardEntry[];
  activeId?: number;
  boardCount: (id: number) => number | undefined;
  onPick: (id: number) => void;
  /** Phone shows its reorderable list until a filter is entered. */
  children?: ReactNode;
}) {
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const term = normalizeQuery(query).toLowerCase();
  const browse = !!children && !term;
  const matches = browse
    ? []
    : boards.filter(
        (board) =>
          normalizeQuery(board.name).toLowerCase().includes(term) ||
          (board.ticker || '').toLowerCase().includes(term),
      );
  // Enter should pick an exact board code even if an earlier title contains it.
  const exact = term ? matches.findIndex((board) => board.ticker?.toLowerCase() === term) : -1;
  if (exact > 0) matches.unshift(matches.splice(exact, 1)[0]);
  const navigation = useListboxNavigation(term, matches.length);
  const change = (value: string) => {
    setQuery(value);
    navigation.search(value);
  };
  if (boards.length < BOARD_SEARCH_MIN) return children;
  return (
    <div onPointerMove={navigation.onPointerMove}>
      <div className='sticky top-0 z-[1] flex items-center gap-1 bg-bgColor pb-1'>
        <Input
          ref={input}
          name='task-board-search'
          inputMode='search'
          aria-label='search boards'
          role={browse ? 'searchbox' : 'combobox'}
          aria-expanded={browse ? undefined : true}
          placeholder='board name or code'
          value={query}
          {...(!browse && navigation.inputProps)}
          onChange={(event) => change(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || browse) return;
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              navigation.move(event.key);
            } else if (event.key === 'Enter') {
              event.preventDefault();
              const match = matches[navigation.active];
              if (match) onPick(match.id);
            }
          }}
          className='flex-1 max-sm:text-reading'
        />
        {query && (
          <Close
            aria-label='clear board search'
            onClick={() => {
              change('');
              input.current?.focus({ preventScroll: true });
            }}
          />
        )}
      </div>
      {browse ? (
        children
      ) : (
        <div {...navigation.listProps} role='listbox' aria-label='boards'>
          {!matches.length && (
            <Text variant='label' className='py-2' component='span'>
              no matching boards
            </Text>
          )}
          {matches.map((board, index) => (
            <Button
              key={board.id}
              type='button'
              role='option'
              aria-selected={board.id === activeId}
              {...navigation.optionProps(index)}
              className={cn(
                'ui-hit ui-menu-row flex min-h-8 w-full scroll-mt-14 items-center gap-2 px-2 py-1 text-left',
                index === navigation.active && 'bg-pageBg',
                board.id === activeId && 'bg-textColor !text-bgColor',
              )}
              onClick={() => onPick(board.id)}
            >
              <span className='min-w-0 flex-1 normal-case [overflow-wrap:anywhere]'>
                {board.name}
              </span>
              <span className='shrink-0 text-micro'>{board.ticker}</span>
              <span className='shrink-0 text-micro tabular-nums'>{boardCount(board.id)}</span>
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
