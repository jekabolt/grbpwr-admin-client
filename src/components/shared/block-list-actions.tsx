import { ArrowRightIcon, Button, Close } from 'ui';

/** Nested field arrays remove immediately. Reserve space for each action so
 * tapping either edge of a reorder button can never remove its item. */
export function BlockListActions({
  index,
  count,
  move,
  remove,
  item = 'block',
}: {
  index: number;
  count: number;
  move: (from: number, to: number) => void;
  remove: (index: number) => void;
  item?: string;
}) {
  return (
    <span
      role='group'
      aria-label={item + ' ' + (index + 1)}
      className='ui-command-strip flex shrink-0 items-center gap-1 @max-3xs:grid @max-3xs:w-full @max-3xs:grid-cols-3 @max-3xs:[&>button]:w-full'
    >
      {([-1, 1] as const).map((step) => {
        const target = index + step;
        return (
          <Button
            key={step}
            size='xs'
            variant='simpleReverse'
            disabled={target < 0 || target >= count}
            className='flex size-8 items-center justify-center p-0 disabled:text-borderColor'
            aria-label={'move ' + item + (step < 0 ? ' up' : ' down')}
            onClick={() => move(index, target)}
          >
            <ArrowRightIcon
              aria-hidden
              className={step < 0 ? 'size-4 -rotate-90' : 'size-4 rotate-90'}
            />
          </Button>
        );
      })}
      <Close
        aria-label={item === 'block' ? 'delete block' : 'remove ' + item}
        onClick={() => remove(index)}
      />
    </span>
  );
}
