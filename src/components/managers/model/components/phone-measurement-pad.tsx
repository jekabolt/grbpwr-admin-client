import { cn } from 'lib/utility';
import { type SyntheticEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NumberKeypad } from 'components/shared/number-keypad';
import { Button, ChevronDownIcon, EmptyCell, Text } from 'ui';
import type { MeasurementUnit } from './units';

export type PhonePadGroupV1 = { title: string; label: string; error: boolean };
export type PhonePadCardV1 = {
  name: string;
  label: string;
  group: string;
  value: string;
  error: boolean;
};
export type PhonePadActiveV1 = {
  name: string;
  text: string;
  /** The value is as it was when the field was entered: the first digit replaces it. */
  fresh: boolean;
  range: string;
  approx: boolean;
  error: boolean;
};

// A press anywhere on the pad keeps focus on the typed field: pointerdown for Chrome, mousedown for
// a WebKit tap whose compatibility mouse events still come.
const keepFieldFocused = (event: SyntheticEvent) => event.preventDefault();

function centre(box: HTMLElement | null, item: Element | null | undefined, smooth: boolean) {
  if (!box || !(item instanceof HTMLElement)) return;
  const left = item.offsetLeft - (box.clientWidth - item.offsetWidth) / 2;
  // A far jump lands at once: gliding past thirty cards only keeps the user waiting.
  const near = Math.abs(left - box.scrollLeft) < 2 * box.clientWidth;
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  box.scrollTo({ left, behavior: smooth && near && !calm ? 'smooth' : 'auto' });
}

/**
 * Phone entry of measurements (approved mockup): groups, a strip with a card per measurement and
 * the digit pad, under the mannequin. The card in the middle shows the real field, which keeps
 * focus off screen (sheet-model-form.css), so typing on a hardware keyboard works as well.
 */
export function PhoneMeasurementPad({
  groups,
  cards,
  active,
  unit,
  onType,
  onPick,
  onClose,
}: {
  groups: readonly PhonePadGroupV1[];
  cards: readonly PhonePadCardV1[];
  active: PhonePadActiveV1;
  unit: MeasurementUnit;
  onType: (key: string) => void;
  onPick: (name: string) => void;
  onClose: () => void;
}) {
  const tabs = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const swiping = useRef(false);
  const placed = useRef(false);
  const index = cards.findIndex((card) => card.name === active.name);
  const activeGroup = cards[index]?.group ?? '';
  const [shownGroup, setShownGroup] = useState(activeGroup);
  const last = index === cards.length - 1;
  const step = unit === 'in' ? '0.1' : '1';

  const showActive = (smooth: boolean) => {
    swiping.current = false;
    setShownGroup(activeGroup);
    centre(strip.current, strip.current?.children[index], smooth);
  };
  const showActiveRef = useRef(showActive);
  showActiveRef.current = showActive;

  useLayoutEffect(() => {
    showActiveRef.current(placed.current);
    placed.current = true;
  }, [active.name]);

  const shownTab = groups.findIndex((group) => group.title === shownGroup);
  useLayoutEffect(() => {
    centre(tabs.current, tabs.current?.children[shownTab], true);
  }, [shownTab]);

  useEffect(() => {
    const box = strip.current;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => showActiveRef.current(false));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  // A swipe by hand moves the group mark along with the cards; the typed field stays.
  const onSwipe = () => {
    const box = strip.current;
    if (!box || !swiping.current) return;
    const middle = box.scrollLeft + box.clientWidth / 2;
    const items = Array.from(box.children) as HTMLElement[];
    const under = items.findIndex((item) => item.offsetLeft + item.offsetWidth > middle);
    const at =
      box.scrollLeft < 4
        ? 0
        : under < 0 || box.scrollLeft + box.clientWidth > box.scrollWidth - 4
          ? items.length - 1
          : under;
    setShownGroup(cards[at]?.group ?? '');
  };
  const startSwipe = () => {
    swiping.current = true;
  };

  const press = (key: string) => {
    if (key === 'next') {
      if (last) onClose();
      else onPick(cards[index + 1]!.name);
    } else if (key === '‹') {
      if (index > 0) onPick(cards[index - 1]!.name);
    } else {
      onType(key);
      if (swiping.current) showActive(true);
    }
  };

  return (
    <div
      data-mq-phone-dock=''
      data-testid='model-measurement-phone-dock'
      className='fixed z-[calc(var(--z-nav)+2)] flex flex-col border-t border-textColor bg-bgColor'
      onPointerDown={keepFieldFocused}
      onMouseDown={keepFieldFocused}
    >
      <div className='flex h-11 shrink-0'>
        <div
          ref={tabs}
          data-mq-pad-tabs=''
          className='relative flex min-w-0 flex-1 overflow-x-auto px-1'
        >
          {groups.map((group) => (
            <Button
              key={group.title}
              type='button'
              variant='surface'
              aria-current={group.title === shownGroup || undefined}
              className={cn(
                'flex shrink-0 items-center px-2.5 lowercase',
                group.error
                  ? 'text-error'
                  : group.title === shownGroup
                    ? 'text-textColor'
                    : 'text-labelColor',
              )}
              onClick={() => {
                const first = cards.find((card) => card.group === group.title);
                if (first?.name === active.name) showActive(true);
                else if (first) onPick(first.name);
              }}
            >
              <span
                className={cn(
                  'border-b-2 border-transparent py-1',
                  group.title === shownGroup && 'border-highlightColor',
                )}
              >
                {group.label}
              </span>
            </Button>
          ))}
        </div>
        <Button
          type='button'
          variant='surface'
          aria-label='hide keypad'
          className='flex w-12 shrink-0 items-center justify-center border-l border-hairline'
          onClick={onClose}
        >
          <ChevronDownIcon />
        </Button>
      </div>
      <div
        ref={strip}
        data-mq-pad-strip=''
        className='relative flex shrink-0 gap-1.5 overflow-x-auto px-2 pb-2'
        onTouchStart={startSwipe}
        onWheel={startSwipe}
        onScroll={onSwipe}
      >
        {cards.map((card) => {
          const on = card.name === active.name;
          return (
            <Button
              key={card.name}
              type='button'
              variant='surface'
              data-mq-pad-card={card.name}
              aria-label={card.label}
              aria-pressed={on}
              className={cn(
                'flex shrink-0 flex-col justify-between border p-2 text-left',
                on
                  ? 'w-max whitespace-nowrap border-highlightColor bg-bgColor'
                  : 'w-min border-transparent bg-pageBg',
                on && active.error && 'border-error',
              )}
              onClick={() => (on ? showActive(true) : onPick(card.name))}
            >
              <span className='block'>
                <Text component='span' className='block text-textColor'>
                  {card.label}
                </Text>
                {on ? (
                  <Text
                    component='span'
                    variant={active.error ? 'errorLabel' : 'label'}
                    className='block whitespace-nowrap tabular-nums'
                  >
                    {active.error ? '! ' : ''}
                    {active.range}
                    {active.approx ? (
                      <>
                        {active.range ? ' · ' : ''}
                        <span data-testid='measurement-approx'>approx.</span>
                      </>
                    ) : null}
                  </Text>
                ) : null}
              </span>
              {on ? (
                <span
                  className={cn(
                    'flex items-center justify-end gap-1.5 text-statBig leading-none tabular-nums',
                    active.error && 'text-error',
                  )}
                >
                  <span
                    className={cn('py-1', active.fresh && active.text && 'bg-highlightColor/15')}
                  >
                    {active.text}
                  </span>
                  {active.fresh && active.text ? null : (
                    <i data-mq-pad-caret='' className='h-6 w-px bg-textColor' />
                  )}
                  <Text component='span' variant='label'>
                    {unit}
                  </Text>
                </span>
              ) : (
                <span
                  className={cn(
                    'text-lg leading-none tabular-nums',
                    card.error ? 'text-error' : card.value ? 'text-textColor' : 'text-labelColor',
                  )}
                >
                  {card.value || <EmptyCell />}
                </span>
              )}
            </Button>
          );
        })}
      </div>
      <div data-mq-pad-keys='' className='shrink-0 px-2 text-lg'>
        <NumberKeypad
          keys={[
            { key: '7' },
            { key: '8' },
            { key: '9' },
            { key: '⌫', name: 'erase', tone: 'side' },
            { key: '4' },
            { key: '5' },
            { key: '6' },
            { key: `+${step}`, tone: 'side' },
            { key: '1' },
            { key: '2' },
            { key: '3' },
            { key: `−${step}`, tone: 'side' },
            { key: '‹', name: 'previous field', tone: 'side', off: index <= 0 },
            { key: '0', wide: unit === 'mm' },
            ...(unit === 'in' ? [{ key: '.' }] : []),
            {
              key: 'next',
              label: last ? 'done' : 'next',
              name: last ? 'done' : 'next field',
              tone: 'next' as const,
            },
          ]}
          onPress={press}
        />
      </div>
    </div>
  );
}
