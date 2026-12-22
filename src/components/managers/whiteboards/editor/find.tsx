import { useState, type ChangeEvent } from 'react';
import { Button, Input } from 'ui';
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
  const [query, search] = useState(''),
    [replacement, replace] = useState('');
  const hits = query ? items.filter((o) => o.text.toLowerCase().includes(query.toLowerCase())) : [];
  function replaceAll() {
    const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    commit(
      items.map((o) => {
        if (o.locked) return o;
        const text = o.text.replace(pattern, () => replacement);
        return text === o.text ? o : { ...o, text, marks: adjustMarks(o.text, text, o.marks) };
      }),
    );
  }
  return (
    <div
      role='dialog'
      aria-label='Find on board'
      className='absolute right-3 top-18 w-64 border border-borderColor bg-bgColor p-2'
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') close();
      }}
    >
      <Input
        autoFocus
        name='find-text'
        aria-label='Find text'
        placeholder='Find text'
        value={query}
        onChange={(e: ChangeEvent<HTMLInputElement>) => search(e.target.value)}
      />
      {writable && (
        <div className='mt-1 flex'>
          <Input
            name='replace-text'
            aria-label='Replace with'
            placeholder='Replace with'
            value={replacement}
            onChange={(e: ChangeEvent<HTMLInputElement>) => replace(e.target.value)}
          />
          <Button variant='simpleReverse' disabled={!hits.length} onClick={replaceAll}>
            Replace all
          </Button>
        </div>
      )}
      <div className='grid max-h-48 overflow-auto'>
        {hits.map((o) => (
          <Button variant='simpleReverse' key={o.id} onClick={() => reveal(o)}>
            {o.text}
          </Button>
        ))}
      </div>
    </div>
  );
}
