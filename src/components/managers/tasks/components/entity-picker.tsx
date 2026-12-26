import * as Popover from '@radix-ui/react-popover';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { cn } from 'lib/utility';
import { Button, Close, Input, Media, Text } from 'ui';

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

  const { data: loaded = [], isFetching } = useQuery({
    queryKey: ['tasks', 'picker', config.kind, 'load', config.mode === 'server' ? dq : ''],
    enabled: open,
    staleTime: 30_000,
    retry: false,
    queryFn: () => config.load(config.mode === 'server' ? dq : ''),
  });

  const results =
    config.mode === 'client' && dq
      ? loaded.filter((o) => {
          const hay = `${o.label} ${o.sublabel ?? ''}`.toLowerCase();
          return hay.includes(dq.toLowerCase());
        })
      : loaded;

  function choose(o: EntityOption) {
    setPicked(o);
    onChange(o.value);
    setOpen(false);
    setQuery('');
  }

  function clear() {
    setPicked(null);
    onChange(config.empty);
  }

  return (
    <div className='flex flex-col gap-1.5' ref={rootRef}>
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
          <Close size='sm' aria-label='clear link' onClick={clear} />
        </div>
      )}

      <Popover.Root open={open} onOpenChange={setOpen} modal={false}>
        <Popover.Anchor asChild>
          <div>
            <Input
              name={`${config.kind}-search`}
              aria-label={config.searchPlaceholder}
              value={query}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                setQuery(e.target.value);
                setOpen(true);
              }}
              onFocus={() => setOpen(true)}
              placeholder={selected ? 'change…' : config.searchPlaceholder}
              className='min-h-11 sm:[@media(pointer:fine)]:min-h-0'
            />
          </div>
        </Popover.Anchor>
        <Popover.Portal>
          <Popover.Content
            align='start'
            sideOffset={4}
            onOpenAutoFocus={(e) => e.preventDefault()}
            onInteractOutside={(e) => {
              // Keep results open while interacting with our own input/rows.
              if (rootRef.current?.contains(e.target as Node)) e.preventDefault();
            }}
            className='z-[var(--z-popover)] max-h-60 w-[var(--radix-popover-trigger-width)] overflow-auto border border-textColor bg-bgColor shadow-[var(--shadow-popover)]'
          >
            {isFetching && results.length === 0 ? (
              <Text size='micro' variant='label' className='block p-2'>
                searching…
              </Text>
            ) : results.length === 0 ? (
              <Text size='micro' variant='label' className='block p-2'>
                {config.emptyResult}
              </Text>
            ) : (
              results.map((o) => (
                <Button
                  key={String(o.value)}
                  type='button'
                  variant='default'
                  onClick={() => choose(o)}
                  className={cn(
                    'flex min-h-11 w-full items-center gap-2 border-b border-borderColor p-1.5 text-left last:border-b-0 hover:bg-pageBg sm:[@media(pointer:fine)]:min-h-0',
                    o.value === value && 'bg-pageBg',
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
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}
