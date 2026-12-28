import { useDictionary } from 'lib/providers/dictionary-provider';
import { useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { Button, Chip, ChipRow, Input, Text } from 'ui';
import type { ProductFormData } from '../utility/schema';

export function Tags({
  isAddingProduct,
  isEditMode,
  editMode,
}: {
  isAddingProduct: boolean;
  isEditMode: boolean;
  editMode: boolean;
}) {
  const {
    control,
    formState: { errors },
  } = useFormContext<ProductFormData>();
  const tags = useWatch({ control, name: 'tags' });
  const selected = [...new Set((tags ?? []).map((t) => t.tag).filter(Boolean))];

  return (
    <div className='grid min-w-0 grid-cols-1 gap-2'>
      {editMode && (isAddingProduct || isEditMode) ? (
        <TagEditor
          key={isAddingProduct ? 'add' : 'edit'}
          adding={isAddingProduct}
          selected={selected}
        />
      ) : (
        <>
          <Text variant='uppercase'>list of tags</Text>
          <ChipRow>
            {selected.map((tag) => (
              <Chip
                key={tag}
                className='max-w-full whitespace-normal normal-case [overflow-wrap:anywhere]'
              >
                {tag}
              </Chip>
            ))}
          </ChipRow>
        </>
      )}
      {errors.tags && <Text variant='error'>{errors.tags.message}</Text>}
    </div>
  );
}

function TagEditor({ adding, selected }: { adding: boolean; selected: string[] }) {
  const { setValue } = useFormContext<ProductFormData>();
  const { dictionary } = useDictionary();
  const [draft, setDraft] = useState('');
  const [showInput, setShowInput] = useState(!adding);
  // Preserve the order of toggled options. Only the form decides which tags are active.
  const [options, setOptions] = useState<string[]>([]);
  const displayed = [...new Set([...options, ...selected])];
  const suggestions = [
    ...new Set(
      (dictionary?.tags ?? [])
        .filter((t) => !t.archived)
        .map((t) => (t.name || t.code || '').trim())
        .filter((name) => name && !displayed.includes(name)),
    ),
  ];
  const save = (values: string[]) =>
    setValue(
      'tags',
      values.map((tag) => ({ tag })),
      { shouldDirty: true, shouldValidate: true },
    );
  const add = () => {
    const name = draft.trim();
    if (!name || displayed.includes(name)) return;
    save([...selected, name]);
    setDraft('');
  };

  return (
    <>
      {showInput ? (
        <div className='flex min-w-0 items-stretch gap-1'>
          <Input
            name='product.tags'
            aria-label='new tag'
            value={draft}
            placeholder='new tag'
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
              e.preventDefault();
              add();
            }}
          />
          <Button
            type='button'
            size='sm'
            variant='main'
            className='h-auto shrink-0'
            disabled={!draft.trim() || displayed.includes(draft.trim())}
            onClick={add}
          >
            add
          </Button>
        </div>
      ) : (
        <Button type='button' size='sm' onClick={() => setShowInput(true)}>
          add new tag
        </Button>
      )}
      {displayed.length > 0 && (
        <ChipRow>
          {displayed.map((tag) => {
            const active = selected.includes(tag);
            const without = () => selected.filter((value) => value !== tag);
            return (
              <Chip
                key={tag}
                selected={active}
                pressed={active}
                className='items-stretch normal-case'
                onClick={() => {
                  setOptions(displayed);
                  save(
                    active ? without() : displayed.filter((t) => t === tag || selected.includes(t)),
                  );
                }}
                onRemove={() => {
                  setOptions(options.filter((t) => t !== tag));
                  if (active) save(without());
                }}
              >
                {tag}
              </Chip>
            );
          })}
        </ChipRow>
      )}
      {suggestions.length > 0 && (
        <div className='grid min-w-0 grid-cols-1 gap-1'>
          <Text variant='inactive' size='small'>
            dictionary tags
          </Text>
          <ChipRow>
            {suggestions.map((name) => (
              <Chip
                key={name}
                dashed
                className='max-w-full whitespace-normal normal-case [overflow-wrap:anywhere]'
                onClick={() => save([...selected, name])}
              >
                + {name}
              </Chip>
            ))}
          </ChipRow>
        </div>
      )}
    </>
  );
}
