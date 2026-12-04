import { useState } from 'react';
import { Button, Input, Select, GenericPopover } from 'ui';
import { ColourPicker } from 'components/managers/tech-card/components/design/assets/colour-picker';
import { normaliseTypedHex } from 'components/managers/tech-card/components/design/render/model';
import { boardPaints, colors, type BoardObject, type ObjectKind } from '../model/objects';
import { arrangements, type Arrangement } from '../model/arrange';

const palette = Object.entries(colors);

function sharedValue<T>(values: T[]): T | undefined {
  return values.every((value) => value === values[0]) ? values[0] : undefined;
}

function Paint({
  label,
  value,
  save,
}: {
  label: string;
  value: string | undefined;
  save: (hex: string) => void;
}) {
  const [draft, setDraft] = useState(value ?? boardPaints.White);
  const [open, setOpen] = useState(false);
  const hex = normaliseTypedHex(draft);
  function apply(color: string) {
    save(color);
    setOpen(false);
  }
  return (
    <ColourPicker
      open={open}
      label={label}
      hex={draft}
      onPick={setDraft}
      onOpenChange={(next) => {
        if (next) setDraft(value ?? boardPaints.White);
        setOpen(next);
      }}
      face={
        <span className='flex items-center gap-1 text-small'>
          <span className='size-3 border border-borderColor' style={{ backgroundColor: value }} />
          {label}
          {value === undefined ? ' (mixed)' : ''}
        </span>
      }
    >
      <div className='flex flex-wrap gap-1'>
        {Object.entries(boardPaints).map(([name, color]) => (
          <Button
            key={name}
            title={name}
            aria-label={name}
            variant='simpleReverse'
            className='size-5'
            style={{ backgroundColor: color }}
            onClick={() => apply(color)}
          >
            <span className='sr-only'>{name}</span>
          </Button>
        ))}
      </div>
      <Button
        variant='simpleReverse'
        disabled={!/^#[0-9a-f]{6}$/i.test(hex)}
        onClick={() => apply(hex)}
      >
        Apply color
      </Button>
    </ColourPicker>
  );
}

type StyleChange = (kinds: ObjectKind[], patch: Partial<BoardObject>) => void;
export function Appearance({
  items,
  change,
  sticky,
}: {
  items: BoardObject[];
  change: StyleChange;
  sticky: (color: keyof typeof colors) => void;
}) {
  const shapes = items.filter((o) => o.kind === 'shape');
  const filled = items.filter((o) => o.kind === 'shape' || o.kind === 'section');
  const texts = items.filter((o) => o.kind === 'text');
  const notes = items.filter((o) => o.kind === 'sticky');
  const opacity = sharedValue(shapes.map((o) => o.fillOpacity ?? 1));
  const percent = opacity === undefined ? '' : String(Math.round(opacity * 100));
  return (
    <>
      {!!notes.length && (
        <Select
          name='sticky-color'
          placeholder='Sticky color'
          value={notes.every((o) => o.color === notes[0].color) ? notes[0].color : undefined}
          items={palette.map(([value]) => ({ value, label: value }))}
          onValueChange={(v) => sticky(v as keyof typeof colors)}
        />
      )}
      {!!filled.length && (
        <Paint
          label='Fill'
          value={sharedValue(filled.map((o) => o.fill ?? boardPaints.White))}
          save={(fill) => change(['shape', 'section'], { fill })}
        />
      )}
      {!!shapes.length && (
        <>
          <label className='flex items-center gap-1 text-small'>
            Opacity
            <Input
              key={percent}
              name='fill-opacity'
              aria-label='Fill opacity percent'
              type='number'
              min={0}
              max={100}
              placeholder={opacity === undefined ? 'Mixed' : undefined}
              defaultValue={percent}
              className='w-14'
              onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
              onBlur={(e: React.FocusEvent<HTMLInputElement>) => {
                const n = e.target.valueAsNumber;
                const next = Number.isFinite(n) ? String(Math.max(0, Math.min(100, n))) : percent;
                e.target.value = next;
                if (next !== percent) change(['shape'], { fillOpacity: Number(next) / 100 });
              }}
            />
            %
          </label>
          <Paint
            label='Border'
            value={sharedValue(shapes.map((o) => o.stroke ?? boardPaints.Black))}
            save={(stroke) => change(['shape'], { stroke })}
          />
          <Select
            name='border-style'
            placeholder='Border style'
            value={sharedValue(shapes.map((o) => o.strokeStyle ?? 'Solid'))}
            items={['Solid', 'Dashed', 'Dotted', 'None'].map((value) => ({ value, label: value }))}
            onValueChange={(v) =>
              change(['shape'], { strokeStyle: v as BoardObject['strokeStyle'] })
            }
          />
        </>
      )}
      {!!texts.length && (
        <Paint
          label='Text color'
          value={sharedValue(texts.map((o) => o.textColor ?? boardPaints.Black))}
          save={(textColor) => change(['text'], { textColor })}
        />
      )}
    </>
  );
}

export function ArrangeMenu({
  run,
  count,
}: {
  count: number;
  run: (action: Arrangement, gap?: number) => void;
}) {
  const [gap, setGap] = useState('');
  return (
    <GenericPopover title='Arrange' openElement='Arrange'>
      <div className='grid gap-1'>
        {arrangements.map((action) => (
          <Button
            key={action}
            disabled={action.startsWith('Distribute') && gap === '' && count < 3}
            variant='simpleReverse'
            onClick={() =>
              run(action, action.startsWith('Distribute') && gap !== '' ? Number(gap) : undefined)
            }
          >
            {action}
          </Button>
        ))}
        <Input
          name='object-gap'
          type='number'
          min={0}
          aria-label='Object gap'
          placeholder='Auto spacing'
          value={gap}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
            setGap(e.target.value === '' ? '' : String(Math.max(0, Number(e.target.value))))
          }
        />
      </div>
    </GenericPopover>
  );
}
