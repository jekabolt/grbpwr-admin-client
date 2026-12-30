import { v4 as uuidv4 } from 'uuid';
import { useId, useState, type ChangeEvent } from 'react';
import { GenericPopover, Button, CheckboxCommon, Input, Select, Text } from 'ui';
import { z } from 'zod';
import { catalogFabricSchema } from './catalog-picker';

const pieceColors = z.record(z.string(), z.string().regex(/^#[0-9a-f]{6}$/i));
export const colorwayDesignSchema = z.object({
  material: z.string().min(1),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  buttoned: z.boolean(),
  unfastened: z.array(z.string()).optional(),
  catalogFabric: catalogFabricSchema.optional(),
  pieceColors,
});
const colorway = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(64),
  design: colorwayDesignSchema,
});
export const shirtColorwaysSchema = z.object({
  current: z.string().min(1),
  choices: z.array(colorway).min(1),
});
export type ShirtDesign = z.infer<typeof colorwayDesignSchema>;
export type ShirtColorways = z.infer<typeof shirtColorwaysSchema>;

export function activeColorway(state: ShirtColorways) {
  return state.choices.find(({ id }) => id === state.current) ?? state.choices[0]!;
}

export function ShirtColorwayMenu({
  value,
  size,
  sizes,
  onSizeChange,
  sizeDisabled,
  localCuts,
  grades,
  onChange,
  disabled,
}: {
  value: ShirtColorways;
  size: string;
  sizes: readonly string[];
  onSizeChange: (size: string) => void;
  sizeDisabled: boolean;
  localCuts?: readonly string[];
  grades?: {
    options: readonly { size: string; color: string }[];
    shown: readonly string[];
    onToggleAll: () => void;
    onChange: (size: string, shown: boolean) => void;
  };
  onChange: (value: ShirtColorways) => void;
  disabled: boolean;
}) {
  const nameInput = useId();
  const active = activeColorway(value);
  const [name, setName] = useState(active.name);
  const updateName = () => {
    const next = name.trim();
    if (!next || next === active.name) return;
    onChange({
      ...value,
      choices: value.choices.map((choice) =>
        choice.id === active.id ? { ...choice, name: next } : choice,
      ),
    });
  };
  return (
    <GenericPopover
      noTail
      triggerProps={{
        className:
          'flex min-h-8 max-w-full items-center gap-1 border border-borderColor bg-bgColor px-2 [@media(pointer:coarse)]:min-h-11',
        disabled,
      }}
      contentProps={{ side: 'top', align: 'start', sideOffset: 6 }}
      openElement={
        <>
          <Text component='span' size='micro' className='min-w-0 max-w-36 truncate' title={active.name}>
            {active.name}
          </Text>
          <Text component='span' size='micro' className='shrink-0 whitespace-nowrap'>
            · Size {size}
            {localCuts?.length ? ' · LOCAL CUT' : ''}
          </Text>
        </>
      }
    >
      <div className='w-56 space-y-2'>
        {!!localCuts?.length && (
          <Text component='p' size='micro' role='status'>
            Size {size} uses the local cut for {localCuts.join(', ')}. The grading table keeps its own outline.
          </Text>
        )}
        {sizes.length > 1 && (
          <Select
            name='project-size'
            placeholder='Pattern size'
            value={size}
            items={sizes.map((value) => ({ value, label: value }))}
            disabled={sizeDisabled}
            onValueChange={onSizeChange}
          />
        )}
        {grades && (
          <div className='space-y-2 border-y border-borderColor py-2' role='group' aria-label='Grade sizes'>
            <Button type='button' size='xs' variant={grades.shown.length ? 'main' : 'secondary'}
              aria-pressed={grades.shown.length > 0} onClick={grades.onToggleAll}>
              Grade lines
            </Button>
            <div className='flex flex-wrap gap-2'>
              {grades.options.map(({ size: token, color }) => (
                <label key={token} htmlFor={nameInput + '-grade-' + token}
                  className='flex min-h-6 cursor-pointer items-center gap-1 border border-borderColor px-1 text-micro'>
                  <CheckboxCommon name={nameInput + '-grade-' + token} checked={grades.shown.includes(token)}
                    aria-label={'Show grade ' + token} onChange={(checked) => grades.onChange(token, checked)} />
                  <span className='h-px w-3' style={{ backgroundColor: color }} aria-hidden />
                  {token}
                </label>
              ))}
            </div>
          </div>
        )}
        <Select
          name='colorway'
          placeholder='Colorway'
          value={active.id}
          items={value.choices.map(({ id, name }) => ({ value: id, label: name }))}
          onValueChange={(current) => {
            const next = value.choices.find(({ id }) => id === current);
            if (!next) return;
            onChange({ ...value, current });
            setName(next.name);
          }}
        />
        <form
          onSubmit={(event) => {
            event.preventDefault();
            updateName();
          }}
        >
          <label htmlFor={nameInput} className='text-micro'>
            Colorway name
            <Input
              name={nameInput}
              required
              maxLength={64}
              value={name}
              onChange={(event: ChangeEvent<HTMLInputElement>) => setName(event.target.value)}
            />
          </label>
          <div className='mt-2 flex flex-wrap gap-2'>
            <Button type='submit' size='xs' variant='secondary'>
              Rename
            </Button>
            <Button
              type='button'
              size='xs'
              variant='secondary'
              onClick={() => {
                const next = {
                  id: uuidv4(),
                  name: `Colorway ${value.choices.length + 1}`,
                  design: active.design,
                };
                onChange({ current: next.id, choices: [...value.choices, next] });
                setName(next.name);
              }}
            >
              Add colorway
            </Button>
            <Button
              type='button'
              size='xs'
              variant='underline'
              disabled={value.choices.length < 2}
              onClick={() => {
                const choices = value.choices.filter(({ id }) => id !== active.id);
                if (!choices[0]) return;
                onChange({ current: choices[0].id, choices });
                setName(choices[0].name);
              }}
            >
              Delete
            </Button>
          </div>
        </form>
      </div>
    </GenericPopover>
  );
}
