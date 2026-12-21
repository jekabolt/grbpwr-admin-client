import { monster, dealMonsters } from 'components/people/monsters';
import { PatternFace } from 'components/people/pattern-face';
import { usePictureDoor } from 'components/managers/library/picker/picture-door';
import { cn } from 'lib/utility';
import { useState } from 'react';
import { Button, PLACEHOLDER_SURFACE, placeholderClass } from 'ui';

export function MonsterPicker({
  active,
  bad,
  onPick,
  onBad,
  selected,
  pending,
  saved,
  onSelect,
  onSave,
}: {
  active: boolean;
  bad: boolean;
  onPick: (base64: string, preview: string) => void;
  onBad: () => void;
  selected?: number;
  pending: boolean;
  saved: boolean;
  onSelect: (id?: number) => void;
  onSave: () => void;
}) {
  const door = usePictureDoor({
    label: 'avatar',
    enabled: active && !pending,
    onPicked: (read) => onPick(read.base64, read.preview),
    onBad,
  });
  const tile = cn(
    placeholderClass({ dashed: true, tone: bad ? 'error' : 'default' }),
    'relative !flex aspect-square w-full min-w-0 cursor-pointer bg-bgColor transition-colors hover:border-textColor hover:text-textColor focus-within:border-textColor',
  );
  const upload = (
    <span className={cn(placeholderClass({ part: 'plate' }), 'whitespace-nowrap leading-4')}>
      + photo
    </span>
  );
  const [cards, setCards] = useState(() => dealMonsters());
  const shuffle = () => setCards(dealMonsters(cards));
  return (
    <div className='flex min-w-0 flex-col gap-2 pt-2'>
      <div className='grid grid-cols-4 gap-2 md:grid-cols-8' role='group' aria-label='monsters'>
        {door.library ? (
          <Button
            type='button'
            className={tile}
            style={PLACEHOLDER_SURFACE}
            aria-label='upload photo'
            aria-busy={door.busy || undefined}
            title='upload photo'
            aria-invalid={bad || undefined}
            disabled={pending || door.busy}
            onClick={door.open}
          >
            {upload}
          </Button>
        ) : (
          <label className={tile} style={PLACEHOLDER_SURFACE} title='upload photo'>
            {upload}
            <input
              type='file'
              accept='image/png,image/jpeg'
              aria-label='upload photo'
              disabled={pending || door.busy}
              aria-invalid={bad || undefined}
              className='pointer-events-none absolute size-px opacity-0'
              onChange={(e) => {
                door.pickFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
        )}
        {cards.map((id) => {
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
                'relative aspect-square w-full min-w-0 cursor-pointer bg-pageBg [&>svg]:absolute [&>svg]:inset-0 [&>svg]:size-full [&>svg]:p-1 motion-safe:[&>svg]:transition-transform hover:[&>svg]:scale-105',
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
      {door.window}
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
