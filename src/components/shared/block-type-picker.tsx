import { useRef, useState, type ReactNode } from 'react';
import { Button, Close, ConfirmationModal, Input, PlusIcon, Text, useListboxNavigation } from 'ui';

export interface BlockPickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  description?: string;
}

interface Choices<T extends string> {
  groups: { label: string; types: T[] }[];
  options: { value: T; label: string; description: string }[];
  illustration?: (value: T) => ReactNode;
  onAdd: (value: T) => void;
}

/** One add-block flow for the storefront, timeline and campaign editors. */
export function BlockTypePicker<T extends string>({
  open,
  onOpenChange,
  title = 'add a block',
  description,
  options,
  groups,
  illustration,
  onAdd,
}: BlockPickerProps & Choices<T>) {
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const term = query.trim().toLowerCase();
  // Only offered blocks are searchable. Legacy campaigns also have retired types in their groups.
  const offered = new Map(
    options
      .filter(
        ({ label, description }) =>
          label.toLowerCase().includes(term) || description.toLowerCase().includes(term),
      )
      .map((option) => [option.value, option]),
  );
  const results = groups
    .map(({ label, types }) => ({
      label,
      cards: types.flatMap((type) => {
        const card = offered.get(type);
        return card ? [card] : [];
      }),
    }))
    .filter((group) => group.cards.length);
  const matches = results.flatMap((group) => group.cards);
  const navigation = useListboxNavigation(query, matches.length);
  const filter = (value: string) => {
    setQuery(value);
    navigation.search(value);
    if (navigation.viewportRef.current) navigation.viewportRef.current.scrollTop = 0;
  };
  return (
    <ConfirmationModal
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      width='lg'
      hideActions
      onConfirm={() => onOpenChange(false)}
      bodyRef={navigation.viewportRef}
      onOpenAutoFocus={(event) => {
        filter('');
        if (input.current && !window.matchMedia('(pointer: coarse)').matches) {
          event.preventDefault();
          input.current.focus();
        }
      }}
    >
      <div className='@container' onPointerMove={navigation.onPointerMove}>
        <div className='sticky top-0 z-10 bg-bgColor pb-2'>
          <div className='flex items-center gap-1'>
            <Input
              ref={input}
              value={query}
              role='combobox'
              aria-expanded='true'
              aria-autocomplete='list'
              {...navigation.inputProps}
              className='flex-1'
              onChange={(event) => filter(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault();
                  navigation.move(event.key);
                } else if (event.key === 'Enter') {
                  event.preventDefault();
                  const match = matches[navigation.active];
                  if (!event.repeat && match) onAdd(match.value);
                }
              }}
              inputMode='search'
              enterKeyHint='search'
              placeholder='search block types'
              aria-label='search block types'
            />
            {query && (
              <Close
                aria-label='clear search'
                onClick={() => {
                  filter('');
                  input.current?.focus({ preventScroll: true });
                }}
              />
            )}
          </div>
          <div role='status'>
            {term && (
              <Text variant='label' size='small' className='mt-1 block'>
                {matches.length
                  ? matches.length + (matches.length === 1 ? ' match' : ' matches')
                  : 'no matching block types'}
              </Text>
            )}
          </div>
        </div>
        <div
          className='space-y-2.5'
          {...navigation.listProps}
          role='listbox'
          aria-label='block types'
        >
          {results.map(({ label, cards }) => (
            <section role='group' key={label} aria-label={label} className='space-y-1'>
              <Text variant='uppercase' size='small' className='block'>
                {label}
              </Text>
              {/* Flex remeasures wrapped captions in WebKit even when resizing within one breakpoint. */}
              <div className='flex flex-wrap gap-2'>
                {cards.map((card) => (
                  <Button
                    key={card.value}
                    variant='surface'
                    role='option'
                    aria-selected={matches[navigation.active] === card}
                    {...navigation.optionProps(matches.indexOf(card))}
                    aria-label={'add ' + card.label + ' block'}
                    className='group flex min-w-0 basis-full @lg:basis-[calc((100%_-_2*var(--spacing))/2)] @3xl:basis-[calc((100%_-_4*var(--spacing))/3)] scroll-mt-20 items-start aria-selected:border-textColor aria-selected:bg-pageBg gap-2 border border-borderColor p-2.5 text-left transition-colors hover:bg-textColor hover:text-bgColor focus-visible:border-textColor'
                    onClick={() => onAdd(card.value)}
                  >
                    {illustration?.(card.value)}
                    <span className='flex min-w-0 flex-1 flex-col gap-1'>
                      <span className='flex items-center justify-between gap-2'>
                        <Text
                          component='span'
                          variant='uppercase'
                          className='group-hover:text-bgColor'
                        >
                          {card.label}
                        </Text>
                        <PlusIcon aria-hidden className='size-4 shrink-0' />
                      </span>
                      <Text
                        component='span'
                        variant='label'
                        size='small'
                        className='leading-tight group-hover:text-bgColor'
                      >
                        {card.description}
                      </Text>
                    </span>
                  </Button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </ConfirmationModal>
  );
}
