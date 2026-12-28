import { findText, replaceText, type TextHit } from './find-text';
import * as Popover from '@radix-ui/react-popover';
import { useRef, useState, type ChangeEvent } from 'react';
import { NameWithSuffix } from 'components/managers/files/components/file-name';
import { Button, Input, PopoverContent, Text } from 'ui';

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
  reveal: (hit: TextHit) => void;
  commit: (items: BoardObject[]) => boolean;
  close: () => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const [query, search] = useState(''),
    [replacement, replace] = useState('');
  const [skipped, setSkipped] = useState(false);
  const needle = query.toLowerCase();
  const hits = findText(items, needle);
  function preview(text: string) {
    // Keep the first match visible even in a long, unbroken section name.
    const index = text.toLowerCase().indexOf(needle);
    if (index <= 16) return text;
    return '…' + Array.from(text.slice(0, index)).slice(-12).join('') + text.slice(index);
  }
  const editable = hits.some(({ item }) => !item.locked);
  function replaceAll() {
    setSkipped(false);
    commit(replaceText(items, hits, query, replacement, () => setSkipped(true)));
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
              setSkipped(false);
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
                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                  setSkipped(false);
                  replace(e.target.value);
                }}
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
        {skipped && (
          <Text component='p' variant='label' className='py-2' role='status'>
            Skipped links that would have an invalid address.
          </Text>
        )}
        {query && !hits.length && (
          <Text component='p' variant='label' className='py-2' role='status'>
            No results
          </Text>
        )}
        {hits.map((hit) => (
          <Button
            key={hit.item.id + ':' + (hit.cell?.join(',') ?? '')}
            title={hit.text}
            aria-label={hit.item.locked ? hit.text + ' · Locked' : hit.text}
            variant='surface'
            onClick={() => {
              reveal(hit);
              close();
            }}
            className='flex min-h-8 w-full items-center gap-2 px-2 py-1 text-left hover:bg-pageBg'
          >
            {hit.cell && (
              <span className='text-labelColor'>
                R{hit.cell[0] + 1}C{hit.cell[1] + 1}
              </span>
            )}
            <span className='min-w-0 flex-1'>
              <NameWithSuffix name={preview(hit.text).replace(/\s+/g, ' ')} />
            </span>
            {hit.item.locked && (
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
