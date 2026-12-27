import * as Popover from '@radix-ui/react-popover';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { cn } from 'lib/utility';
import {
  Button,
  Close,
  Input,
  Loader,
  Media,
  PopoverContent,
  Text,
  useListboxNavigation,
} from 'ui';

// One resolved, pickable entity row.
export interface EntityOption {
  value: number | string;
  label: string;
  sublabel?: string;
  thumbnail?: string;
}

// Per-entity behaviour. `server` entities filter on the backend (search(q) hits
// the RPC); `client` entities load a page once and filter in memory.
export interface EntityConfig {
  kind: string;
  empty: number | string; // 0 or ''
  searchPlaceholder: string;
  emptyResult: string;
  mode: 'server' | 'client';
  load: (q: string) => Promise<EntityOption[]>;
  resolve: (value: number | string) => Promise<EntityOption | null>;
}

function useDebounced<T>(value: T, ms = 250): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

function isEmpty(value: number | string, empty: number | string) {
  return value === empty || value === 0 || value === '';
}

// Searchable, portalled entity typeahead. tskLinks v2 drives it type-first: the
// link editor picks the config, this searches within it. The results panel is a
// Radix Popover (modal=false) so it escapes the create/edit modal's overflow.
// Interact-outside is guarded so typing in the input doesn't dismiss the results.
export function EntityPicker({
  value,
  onChange,
  config,
}: {
  value: number | string;
  onChange: (value: number | string) => void;
  config: EntityConfig;
}) {
  const has = !isEmpty(value, config.empty);
  const [picked, setPicked] = useState<EntityOption | null>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const dq = useDebounced(query.trim());

  const { data: resolved } = useQuery({
    queryKey: ['tasks', 'picker', config.kind, 'resolve', value],
    enabled: has && !(picked && picked.value === value),
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: () => config.resolve(value),
  });
  const selected: EntityOption | null = has
    ? picked && picked.value === value
      ? picked
      : resolved ?? null
    : null;

  const {
    data: loaded = [],
    isFetching,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['tasks', 'picker', config.kind, 'load', config.mode === 'server' ? dq : ''],
    enabled: open,
    staleTime: 30_000,
    retry: false,
    queryFn: () => config.load(config.mode === 'server' ? dq : ''),
  });

  const waiting = config.mode === 'server' && query.trim() !== dq;
  const results = waiting
    ? []
    : config.mode === 'client' && query.trim()
      ? loaded.filter((o) => {
          const hay = `${o.label} ${o.sublabel ?? ''}`.toLowerCase();
          return hay.includes(query.trim().toLowerCase());
        })
      : loaded;

  const navigation = useListboxNavigation(query, open ? results.length : 0);

  function changeOpen(next: boolean) {
    setOpen(next);
    if (!next) navigation.setActive(-1);
  }

  function choose(o: EntityOption) {
    setPicked(o);
    onChange(o.value);
    changeOpen(false);
    setQuery('');
  }

  function clear() {
    setPicked(null);
    onChange(config.empty);
  }

  return (
    <div
      className='flex min-w-0 flex-col gap-1.5'
      ref={rootRef}
      onPointerMove={navigation.onPointerMove}
    >
      {selected && (
        <div className='flex items-center gap-2 border border-borderColor p-1.5'>
          {selected.thumbnail && (
            <div className='h-8 w-8 shrink-0 border border-borderColor'>
              <Media src={selected.thumbnail} alt='' aspectRatio='auto' />
            </div>
          )}
          <div className='min-w-0 flex-1'>
            <Text size='micro' className='truncate'>
              {selected.label}
            </Text>
            {selected.sublabel && (
              <Text size='micro' variant='label' className='truncate'>
                {selected.sublabel}
              </Text>
            )}
          </div>
          <Close aria-label='clear link' onClick={clear} />
        </div>
      )}

      <Popover.Root open={open} onOpenChange={changeOpen} modal={false}>
        <Popover.Anchor asChild>
          <div>
            <Input
              name={`${config.kind}-search`}
              aria-label={config.searchPlaceholder}
              value={query}
              role='combobox'
              inputMode='search'
              aria-autocomplete='list'
              aria-expanded={open}
              {...(open && navigation.inputProps)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  setOpen(true);
                  navigation.move(e.key);
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!open) setOpen(true);
                  else if (results[navigation.active]) choose(results[navigation.active]);
                } else if (e.key === 'Escape' && open) {
                  e.preventDefault();
                  e.stopPropagation();
                  changeOpen(false);
                }
              }}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                setQuery(e.target.value);
                navigation.search(e.target.value);
                setOpen(true);
              }}
              onFocus={() => setOpen(true)}
              placeholder={selected ? 'change…' : config.searchPlaceholder}
              onClick={() => setOpen(true)}
            />
          </div>
        </Popover.Anchor>
        <PopoverContent
          noTail
          aria-label={config.searchPlaceholder}
          align='start'
          sideOffset={4}
          onOpenAutoFocus={(e) => e.preventDefault()}
          onInteractOutside={(e) => {
            // Keep results open while interacting with our own input/rows.
            if (rootRef.current?.contains(e.target as Node)) e.preventDefault();
          }}
          className='w-[var(--radix-popover-trigger-width)] max-w-[calc(100vw-1rem)]'
          onCloseAutoFocus={(e) => e.preventDefault()}
        >
          <div
            {...navigation.listProps}
            role='listbox'
            aria-label={config.searchPlaceholder}
            aria-busy={waiting || isFetching}
          >
            {waiting || (isFetching && results.length === 0) ? (
              <Loader />
            ) : isError ? null : results.length === 0 ? (
              <Text size='micro' variant='label' className='block p-2' role='status'>
                {config.emptyResult}
              </Text>
            ) : (
              results.map((o, index) => (
                <Button
                  key={String(o.value)}
                  variant='surface'
                  {...navigation.optionProps(index)}
                  role='option'
                  tabIndex={-1}
                  aria-selected={o.value === value}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(o)}
                  className={cn(
                    'flex min-h-8 w-full items-center gap-2 border-b border-borderColor p-1.5 text-left last:border-b-0 hover:bg-pageBg',
                    (o.value === value || navigation.active === index) && 'bg-pageBg',
                  )}
                >
                  {o.thumbnail && (
                    <div className='h-8 w-8 shrink-0 border border-borderColor'>
                      <Media src={o.thumbnail} alt='' aspectRatio='auto' />
                    </div>
                  )}
                  <div className='min-w-0'>
                    <Text size='micro' className='truncate'>
                      {o.label}
                    </Text>
                    {o.sublabel && (
                      <Text size='micro' variant='label' className='truncate'>
                        {o.sublabel}
                      </Text>
                    )}
                  </div>
                </Button>
              ))
            )}
          </div>
          {isError && !waiting && !isFetching && (
            <div role='alert' className='flex flex-wrap items-center justify-between gap-1'>
              <Text size='micro'>Could not load results</Text>
              <Button variant='secondary' size='sm' onClick={() => void refetch()}>
                Retry
              </Button>
            </div>
          )}
        </PopoverContent>
      </Popover.Root>
    </div>
  );
}
