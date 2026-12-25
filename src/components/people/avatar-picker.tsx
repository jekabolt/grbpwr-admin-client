import { savedMonster } from 'components/people/monster-image';
import { dealMonsters, monster } from 'components/people/monsters';
import { PatternFace } from 'components/people/pattern-face';
import { refreshGaze } from 'components/people/pattern-gaze';
import useEmblaCarousel from 'embla-carousel-react';
import { WheelGesturesPlugin } from 'embla-carousel-wheel-gestures';
import { cn } from 'lib/utility';
import { memo, type Ref, useEffect, useRef, useState } from 'react';
import { Avatar, Button } from 'ui';

// Keep the first five fully visible choices in the same deal as the portrait.
const startIndex = 3;
const MonsterFace = memo(PatternFace);

// The first slot is the portrait. An undefined slot represents the user's
// own picture (or their default pattern when no picture has been uploaded).
export function useAvatarChoices(startWithCurrent: boolean) {
  const [choices, setChoices] = useState<(number | undefined)[]>(() => {
    const next: number[] = [];
    for (let i = 0; i < 5; i++) next.push(...dealMonsters(next));
    return startWithCurrent ? [undefined, ...next.slice(1)] : next;
  });

  function select(id?: number) {
    setChoices((current) => {
      if (current[0] === id) return current;
      const next = [...current];
      const index = next.indexOf(id);
      // A first upload needs a slot for the outgoing portrait.
      next[index < 0 ? next.length - 1 : index] = current[0];
      next[0] = id;
      return next;
    });
  }

  // Once a preview becomes the account picture, its old slot must no
  // longer point to the account picture as well.
  function accept(previous?: number) {
    const ids = choices.filter((id) => id !== undefined);
    const replacement =
      previous !== undefined && !ids.includes(previous) ? previous : dealMonsters(ids)[0];
    setChoices([undefined, ...choices.slice(1).map((id) => id ?? replacement)]);
  }

  return { selected: choices[0], cards: choices.slice(1), select, accept };
}

export function AvatarPicker({
  portrait,
  src,
  identity,
  cards,
  selected,
  bad,
  onSelect,
  onPick,
  onUpload,
  disabled,
  removeLabel,
  onRemove,
}: {
  portrait: Ref<HTMLDivElement>;
  src: string;
  identity: string;
  cards: (number | undefined)[];
  selected?: number;
  bad: boolean;
  onSelect: (id?: number) => void;
  onPick: (file?: File) => void;
  onUpload?: () => void;
  disabled?: boolean;
  removeLabel?: string;
  onRemove: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [viewport, carousel] = useEmblaCarousel(
    {
      loop: true,
      startIndex,
      skipSnaps: true,
      breakpoints: { '(prefers-reduced-motion: reduce)': { duration: 0 } },
    },
    [WheelGesturesPlugin()],
  );
  const [center, setCenter] = useState(startIndex);
  useEffect(() => {
    if (!carousel) return;
    const sync = () => setCenter(carousel.selectedScrollSnap());
    carousel.on('select', sync).on('scroll', refreshGaze);
    return () => {
      carousel.off('select', sync).off('scroll', refreshGaze);
    };
  }, [carousel]);

  const picture = (id: number | undefined, size: number) => {
    const current = id ?? savedMonster(src);
    return current === undefined ? (
      <Avatar name={identity} src={src} size={size} />
    ) : (
      <MonsterFace {...monster(current)} size={size} />
    );
  };
  return (
    <div role='group' aria-label='avatar' className='flex min-w-0 flex-col gap-3'>
      <div className='relative mx-auto size-32'>
        <div ref={portrait} className='flex size-full items-center justify-center'>
          {picture(selected, 128)}
        </div>
        <Button
          variant={null}
          aria-label='upload photo'
          className='group absolute inset-0 flex items-end justify-center'
          disabled={disabled}
          aria-invalid={bad || undefined}
          onClick={onUpload ?? (() => input.current?.click())}
        >
          <span
            className={cn(
              'bg-textColor px-2 py-1 text-bgColor motion-safe:transition-opacity',
              bad
                ? 'bg-error'
                : '[@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100',
            )}
          >
            upload photo
          </span>
        </Button>
        {src && selected === undefined && (
          <Button
            variant='underline'
            className='absolute bottom-0 left-full ml-1 min-h-11 px-2 text-labelColor underline-offset-3 hover:text-textColor'
            disabled={disabled}
            aria-label={removeLabel}
            onClick={onRemove}
          >
            remove
          </Button>
        )}
      </div>
      <div
        ref={viewport}
        role='group'
        aria-label='monsters'
        className='w-full overflow-hidden select-none [mask-image:linear-gradient(to_right,transparent,black_7%,black_93%,transparent)]'
        onKeyDown={(event) => {
          if (!carousel || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
          event.preventDefault();
          if (event.key === 'ArrowLeft') carousel.scrollPrev();
          else carousel.scrollNext();
          carousel.slideNodes()[carousel.selectedScrollSnap()].focus({ preventScroll: true });
        }}
      >
        <div className='flex touch-pan-y items-center'>
          {cards.map((id, i) => {
            const face = id === undefined ? undefined : monster(id);
            return (
              <Button
                key={i}
                disabled={disabled}
                variant={null}
                tabIndex={i === center ? 0 : -1}
                aria-label={
                  face
                    ? `monster ${face.piece.key}, ${face.mouth}`
                    : src
                      ? 'use photo'
                      : 'use default avatar'
                }
                onClick={() => onSelect(id)}
                className='flex h-20 min-w-0 shrink-0 basis-1/4 cursor-grab items-center justify-center px-1 focus-visible:bg-pageBg active:cursor-grabbing sm:basis-1/6 [&>*]:pointer-events-none [&>*]:max-w-full [&>*]:max-h-full motion-safe:[&>svg]:transition-transform hover:[&>svg]:scale-105'
              >
                {picture(id, 72)}
              </Button>
            );
          })}
        </div>
      </div>
      {!onUpload && (
        <input
          disabled={disabled}
          ref={input}
          hidden
          type='file'
          accept='image/png,image/jpeg'
          aria-label='photo'
          aria-invalid={bad || undefined}
          onChange={(e) => {
            onPick(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      )}
    </div>
  );
}
