import { useState, type ChangeEvent } from 'react';
import { Button, Input } from 'ui';
import { shapes, type Shape } from '../model/objects';
import type { Tool } from './use-camera';

const tools: [string, Tool][] = [
  ['Sticky', 'sticky'],
  ['Text', 'text'],
  ['Section', 'section'],
  ['Table', 'table'],
  ['Code block', 'code'],
  ['Marker', 'marker'],
  ['Highlighter', 'highlighter'],
  ['Washi tape', 'tape'],
  ['Eraser', 'eraser'],
  ['Straight line', 'line'],
  ['Elbow connector', 'elbow'],
  ['Stamp', 'stamp'],
  ['Comment', 'comment'],
  ['Mind map', 'mindmap'],
  ['Timer', 'timer'],
];
export function BoardActions({
  choose,
  recent,
  close,
}: {
  choose: (tool: Tool, shape: Shape | undefined, create: boolean, name: string) => void;
  recent: string[];
  close: () => void;
}) {
  const [query, search] = useState('');
  const [index, highlight] = useState(0);
  const create = /^create new /i.test(query);
  const term = query
    .trim()
    .toLowerCase()
    .replace(/^create new /, '')
    .replace(/sticky note/, 'sticky');
  const choices = [
    ...tools.map(([name, tool]) => ({ name, tool, shape: undefined as Shape | undefined })),
    ...shapes.map((shape) => ({ name: shape, tool: 'shape' as Tool, shape })),
  ]
    .filter((c) => c.name.toLowerCase().includes(term))
    .sort((a, b) => {
      if (term) return 0;
      const rank = (name: string) => (recent.includes(name) ? recent.indexOf(name) : recent.length);
      return rank(a.name) - rank(b.name);
    });
  function pick(c: (typeof choices)[number]) {
    choose(c.tool, c.shape, create, c.name);
    close();
  }
  return (
    <div
      role='dialog'
      aria-label='Quick actions'
      className='absolute left-1/2 top-10 z-10 w-64 -translate-x-1/2 border border-borderColor bg-bgColor p-2'
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') close();
      }}
    >
      <Input
        name='quick-action'
        aria-label='Find action'
        autoFocus
        value={query}
        onChange={(e: ChangeEvent<HTMLInputElement>) => {
          search(e.target.value);
          highlight(0);
        }}
        onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
          if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && choices.length) {
            e.preventDefault();
            highlight(
              (i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length,
            );
            return;
          }
          if (e.key === 'Enter' && choices[index]) {
            e.preventDefault();
            pick(choices[index]);
          }
        }}
      />
      <div className='grid max-h-56 overflow-auto'>
        {choices.map((c, i) => (
          <Button
            variant={i === index ? 'simple' : 'simpleReverse'}
            key={c.name}
            onClick={() => pick(c)}
          >
            {c.name}
          </Button>
        ))}
      </div>
    </div>
  );
}
