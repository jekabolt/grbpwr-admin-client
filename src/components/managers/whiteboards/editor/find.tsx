import { fitText } from './text-fit';
import * as Popover from '@radix-ui/react-popover';
import { useRef, useState, type ChangeEvent } from 'react';
import { NameWithSuffix } from 'components/managers/files/components/file-name';
import { Button, Input, PopoverContent, Text } from 'ui';
import { adjustMarks } from '../model/text';
import type { BoardObject } from '../model/objects';

export function BoardFind({
  items,
  writable,
  reveal,
  commit,
  close,
}: {
  items: BoardObject[];
  writable: boolean;
  reveal: (item: BoardObject) => void;
  commit: (items: BoardObject[]) => boolean;
  close: () => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const [query, search] = useState(''),
    [replacement, replace] = useState('');
  const needle = query.toLowerCase();
  const hits = needle ? items.filter((o) => o.text.toLowerCase().includes(needle)) : [];
  function preview(text: string) {
    // Keep the first match visible even in a long, unbroken section name.
    const index = text.toLowerCase().indexOf(needle);
    if (index <= 16) return text;
    return '…' + Array.from(text.slice(0, index)).slice(-12).join('') + text.slice(index);
  }
  const editable = hits.some((o) => !o.locked);
  function replaceAll() {
    const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    commit(
      items.map((o) => {
        if (o.locked) return o;
        const text = o.text.replace(pattern, () => replacement);
        return text === o.text
          ? o
          : fitText({ ...o, text, marks: adjustMarks(o.text, text, o.marks) });
      }),
    );
  }
  return (
    <Popover.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Popover.Anchor aria-hidden className='pointer-events-none absolute right-2 top-16' />
      <PopoverContent
        title='Find on board'
        aria-label='Find on board'
        noTail
        sideOffset={8}
        align='end'
        className='w-80 max-w-[calc(100vw-1rem)]'
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          field.current?.focus();
        }}
      >
        <div className='[@media(min-height:20rem)]:sticky top-0 grid gap-1 border-b border-borderColor bg-bgColor pb-1'>
          <Input
            ref={field}
            name='find-text'
            inputMode='search'
            aria-label='Find text'
            placeholder='Find text'
            value={query}
            onChange={(e: ChangeEvent<HTMLInputElement>) => {
              search(e.target.value);
              e.currentTarget.closest('[data-popover-scroll]')?.scrollTo({ top: 0 });
            }}
          />
          {writable && (
            <div className='flex gap-1'>
              <Input
                name='replace-text'
                aria-label='Replace with'
                placeholder='Replace with'
                value={replacement}
                onChange={(e: ChangeEvent<HTMLInputElement>) => replace(e.target.value)}
              />
              <Button
                variant='secondary'
                size='sm'
                className='shrink-0'
                disabled={!editable}
                onClick={replaceAll}
              >
                Replace all
              </Button>
            </div>
          )}
        </div>
        {query && !hits.length && (
          <Text component='p' variant='label' className='py-2' role='status'>
            No results
          </Text>
        )}
        {hits.map((o) => (
          <Button
            key={o.id}
            title={o.text}
            aria-label={o.locked ? o.text + ' · Locked' : o.text}
            variant='surface'
            onClick={() => {
              reveal(o);
              close();
            }}
            className='flex min-h-8 w-full items-center gap-2 px-2 py-1 text-left hover:bg-pageBg'
          >
            <span className='min-w-0 flex-1'>
              <NameWithSuffix name={preview(o.text).replace(/\s+/g, ' ')} />
            </span>
            {o.locked && (
              <Text component='span' variant='label' size='micro'>
                Locked
              </Text>
            )}
          </Button>
        ))}
      </PopoverContent>
    </Popover.Root>
  );
}
