import { useDictionary } from 'lib/providers/dictionary-provider';
import { ChangeEvent, KeyboardEvent, useEffect, useRef, useState } from 'react';
import { Button, Chip, ChipRow, Close, Input, Text } from 'ui';
import { HeroSectionModal } from './hero-section-modal';

interface TagPickerProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  placeholder?: string;
}

/**
 * Reusable product-tag picker. A trigger shows the current tag and opens a modal
 * with a search box, the full list of the dictionary's `productTags` as clickable
 * chips, and a "use custom tag" action for a value that isn't in the list (a drop
 * may reference a tag before products carry it). Controlled (value + onChange) so
 * it works both as an RHF-bound field and inside the link builder's local state.
 */
export function TagPicker({
  value,
  onChange,
  label = 'tag',
  placeholder = 'select a tag',
}: TagPickerProps) {
  const { dictionary } = useDictionary();
  const productTags = dictionary?.productTags || [];
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => searchRef.current?.focus(), 50);
    return () => clearTimeout(t);
  }, [open]);

  const q = query.trim().toLowerCase();
  const filtered = productTags.filter((t) => t.toLowerCase().includes(q));
  const isExisting = productTags.some((t) => t.toLowerCase() === q);

  const pick = (tag: string) => {
    onChange(tag);
    setOpen(false);
    setQuery('');
  };

  return (
    <div className='space-y-1'>
      {label && (
        <Text component='label' size='small' variant='label'>
          {label}
        </Text>
      )}

      <div className='flex items-center gap-2'>
        <Button
          variant='surface'
          onClick={() => setOpen(true)}
          className='flex flex-1 items-center justify-between border border-borderColor px-2 py-1.5 text-left cursor-pointer'
        >
          <Text size='small' variant={value ? 'default' : 'label'} className='truncate'>
            {value || placeholder}
          </Text>
          <span className='text-labelColor'>▾</span>
        </Button>
        {value && <Close onClick={() => onChange('')} aria-label='clear tag' />}
      </div>

      <HeroSectionModal
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) setQuery('');
        }}
        title='select tag'
      >
        <div className='space-y-4'>
          <Input
            ref={searchRef}
            value={query}
            inputMode='search'
            placeholder='search tags, or type a new one'
            aria-label='search tags'
            onChange={(e: ChangeEvent<HTMLInputElement>) => setQuery(e.target.value)}
            onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
              if (e.key === 'Enter' && query.trim()) {
                e.preventDefault();
                pick(query.trim());
              }
            }}
          />

          {q && !isExisting && (
            <Button
              variant='secondary'
              size='sm'
              onClick={() => pick(query.trim())}
              className='w-full text-left [overflow-wrap:anywhere]'
            >
              <Text size='small'>use “{query.trim()}” as a custom tag</Text>
            </Button>
          )}

          {filtered.length === 0 && !q ? (
            <Text variant='label' size='small'>
              no product tags in the dictionary yet — type one above.
            </Text>
          ) : filtered.length === 0 ? (
            <Text variant='label' size='small'>
              no tags match “{query.trim()}”.
            </Text>
          ) : (
            <ChipRow>
              {filtered.map((t) => (
                <Chip
                  key={t}
                  selected={value === t}
                  pressed={value === t}
                  onClick={() => pick(t)}
                  className='min-h-8 max-w-full whitespace-normal [overflow-wrap:anywhere] [@media(pointer:coarse)]:min-h-11'
                >
                  {t}
                </Chip>
              ))}
            </ChipRow>
          )}
        </div>
      </HeroSectionModal>
    </div>
  );
}
