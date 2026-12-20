import { monster, dealMonsters } from 'components/people/monsters';
import { PatternFace } from 'components/people/pattern-face';
import { cn } from 'lib/utility';
import { useState } from 'react';
import { Button, Text } from 'ui';

export function MonsterPicker({
  selected,
  pending,
  saved,
  onSelect,
  onSave,
}: {
  selected?: number;
  pending: boolean;
  saved: boolean;
  onSelect: (id?: number) => void;
  onSave: () => void;
}) {
  const [history, setHistory] = useState(() => [dealMonsters()]);
  const [index, setIndex] = useState(0);
  const shuffle = () => {
    const next = [...history, dealMonsters(history.flat())].slice(-12);
    setHistory(next);
    setIndex(next.length - 1);
  };
  return (
    <div className='flex min-w-0 flex-col gap-2'>
      <div className='flex items-center justify-between'>
        <Text component='span'>choose a monster</Text>
        <div className='flex items-center tabular-nums'>
          <Button
            className='size-8 max-md:size-11'
            aria-label='previous monsters'
            disabled={!index}
            onClick={() => setIndex(index - 1)}
          >
            ←
          </Button>
          <span className='text-labelColor' aria-live='polite'>
            {index + 1} / {history.length}
          </span>
          <Button
            className='size-8 max-md:size-11'
            aria-label='next monsters'
            disabled={index === history.length - 1}
            onClick={() => setIndex(index + 1)}
          >
            →
          </Button>
        </div>
      </div>
      <div className='grid grid-cols-4 gap-2 md:grid-cols-8' role='group' aria-label='monsters'>
        {history[index].map((id) => {
          const face = monster(id);
          const active = selected === id;
          return (
            <Button
              type='button'
              key={id}
              aria-label={`monster ${face.piece.key}, ${face.mouth}`}
              aria-pressed={active}
              disabled={pending}
              onClick={() => onSelect(active ? undefined : id)}
              className={cn(
                'relative aspect-square cursor-pointer bg-pageBg p-1 [&>svg]:size-full motion-safe:[&>svg]:transition-transform hover:[&>svg]:scale-105',
                active && 'ring-1 ring-inset ring-textColor',
              )}
            >
              <PatternFace {...face} size={72} />
              {active && (
                <span
                  aria-hidden
                  className='absolute top-0 right-0 size-4 bg-textColor text-bgColor text-micro leading-4'
                >
                  ✓
                </span>
              )}
            </Button>
          );
        })}
      </div>
      <div className='grid grid-cols-2 gap-2'>
        <Button variant='secondary' className='h-11 md:h-9' disabled={pending} onClick={shuffle}>
          shuffle
        </Button>
        <Button
          variant='main'
          done={saved}
          className={cn(
            'h-11 md:h-9',
            saved && 'disabled:!text-textColor disabled:!border-textColor',
          )}
          disabled={selected === undefined || pending}
          onClick={onSave}
        >
          {pending ? 'saving…' : 'save avatar'}
        </Button>
      </div>
    </div>
  );
}
