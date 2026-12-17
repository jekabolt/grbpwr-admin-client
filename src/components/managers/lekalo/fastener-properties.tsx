import { useState } from 'react';
import { Button, Input, Select, Text } from 'ui';
import { shirtFastenerSchema, type ShirtFastener } from './fasteners';

export function ShirtFastenerProperties({
  entries,
  selectedId,
  disabled,
  isFastened,
  onSelect,
  onToggle,
  onEdit,
  onSave,
  onRemove,
}: {
  entries: readonly ShirtFastener[];
  selectedId?: string;
  disabled: boolean;
  isFastened: (id: string) => boolean;
  onSelect: (id: string) => void;
  onEdit: (entry: ShirtFastener) => void;
  onToggle: (id: string) => void;
  onSave: (entry: ShirtFastener) => void;
  onRemove: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const selected = entries.find(({ id }) => id === selectedId);
  return (
    <section className='space-y-2 border-t border-hairline pt-2' aria-label='Fasteners'>
      <Button
        type='button'
        size='xs'
        variant='underline'
        aria-expanded={expanded || Boolean(selected)}
        onClick={() => {
          if (selected) onSelect('');
          setExpanded(!expanded && !selected);
        }}
      >
        Fasteners ({entries.length})
      </Button>
      {(expanded || selected) && (
        <>
          <Select
            name='fastener-selection'
            aria-label='Select fastener'
            placeholder='Select fastener'
            value={selected?.id}
            onValueChange={onSelect}
            items={entries.map(({ id, name }, index) => ({
              value: id,
              label: index + 1 + ' · ' + name,
            }))}
          />
          {selected ? (
            <FastenerFields
              key={JSON.stringify(selected)}
              entry={selected}
              disabled={disabled}
              closed={isFastened(selected.id)}
              onToggle={() => onToggle(selected.id)}
              onEdit={() => onEdit(selected)}
              onSave={onSave}
              onRemove={() => onRemove(selected.id)}
            />
          ) : (
            <Text component='p' size='micro'>
              Pick a button or buttonhole on the pattern.
            </Text>
          )}
        </>
      )}
    </section>
  );
}

function FastenerFields({
  entry,
  disabled,
  closed,
  onToggle,
  onEdit,
  onSave,
  onRemove,
}: {
  entry: ShirtFastener;
  disabled: boolean;
  closed: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onSave: (entry: ShirtFastener) => void;
  onRemove: () => void;
}) {
  const [error, setError] = useState('');
  function action(commit: () => void) {
    try {
      commit();
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }
  return (
    <form
      className='grid gap-2 border border-hairline p-2'
      aria-label='Fastener properties'
      onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        action(() => {
          const result = shirtFastenerSchema.safeParse({
            ...entry,
            name: fields.get('name'),
            diameterMm: Number(fields.get('diameter')),
            holeAngle: Number(fields.get('angle')),
          });
          if (!result.success)
            throw new Error('Enter a name, a 3–60 mm diameter and an angle from −360° to 360°.');
          onSave(result.data);
        });
      }}
    >
      <label className='grid gap-1 text-micro'>
        Name
        <Input name='name' defaultValue={entry.name} required maxLength={80} disabled={disabled} />
      </label>
      <div className='grid grid-cols-2 gap-2'>
        <label className='grid gap-1 text-micro'>
          Diameter (mm)
          <Input
            name='diameter'
            type='number'
            min={3}
            max={60}
            step='any'
            defaultValue={entry.diameterMm}
            required
            disabled={disabled}
          />
        </label>
        <label className='grid gap-1 text-micro'>
          Hole angle (°)
          <Input
            name='angle'
            type='number'
            min={-360}
            max={360}
            step='any'
            defaultValue={entry.holeAngle}
            required
            disabled={disabled}
          />
        </label>
      </div>
      <div className='flex flex-wrap gap-2'>
        <Button type='button' size='xs' variant='underline' disabled={disabled} onClick={onEdit}>
          Button details
        </Button>
        <Button type='submit' size='xs' variant='secondary' disabled={disabled}>
          Apply
        </Button>
        <Button
          type='button'
          size='xs'
          variant='underline'
          disabled={disabled}
          onClick={() => action(onToggle)}
        >
          {closed ? 'Unfasten' : 'Fasten'}
        </Button>
        <Button
          type='button'
          size='xs'
          variant='underline'
          disabled={disabled}
          onClick={() => action(onRemove)}
        >
          Remove pair
        </Button>
      </div>
      {error && (
        <Text component='p' role='alert' variant='errorLabel'>
          {error}
        </Text>
      )}
    </form>
  );
}
