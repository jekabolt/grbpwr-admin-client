import {
  FinishNumberSetting,
  FinishSettingsDialog,
  type FinishFieldValidation,
} from './finish-number-setting';
import { useId } from 'react';
import { FinishOptionGrid } from './finish-option-grid';
import { attachmentStitch } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/garment-label-picture';
import { labelAttachmentFact } from 'components/managers/tech-card/components/label-attach-stitch';
import { FinishMaterialField } from './catalog-picker';
import { LabelShapeIcon } from 'components/managers/tech-card/components/label-shape-icon';
import { Button, Input, Select, Text } from 'ui';
import {
  labelKinds,
  garmentLabelKindName,
  labelPreset,
  labelStitches,
  labelDesignShape,
  workbenchLabelKinds,
  type GarmentLabel,
} from './garment-label';
import type { ShirtPoint } from './fixture';

export function GarmentLabelIcon() {
  return (
    <svg
      viewBox='0 0 20 20'
      width={18}
      height={18}
      fill='none'
      stroke='currentColor'
      strokeWidth='1.5'
      aria-hidden
    >
      <path d='M4 5h11v13H4zM7 8h5m-5 3h5m-5 3h3M8 5V2h9v12h-2' />
    </svg>
  );
}

export function LabelGlyph({
  value,
  point,
  selected = false,
  onBeginTurn,
}: {
  value: GarmentLabel;
  point: ShirtPoint;
  selected?: boolean;
  onBeginTurn?: (event: React.PointerEvent<SVGCircleElement>) => void;
}) {
  const w = value.widthMm / 2,
    h = value.heightMm / 2;
  const font = Math.min(
    value.heightMm * 0.3,
    value.widthMm / Math.max(4, value.words.length * 0.58),
  );
  const tag = value.kind === 'Hang tag';
  return (
    <g transform={'translate(' + point.x + ',' + -point.y + ') rotate(' + -value.turn + ')'}>
      <rect
        data-garment-label={value.kind}
        x={-w}
        y={-h}
        width={2 * w}
        height={2 * h}
        fill={value.color}
        stroke={selected ? 'var(--color-highlightColor)' : '#645a51'}
        vectorEffect='non-scaling-stroke'
      />
      {attachmentStitch(
        labelDesignShape(value),
        [
          [-w, h],
          [w, h],
          [w, -h],
          [-w, -h],
        ],
        1,
        '#6e5f55',
        'non-scaling-stroke',
      )}
      {tag && (
        <path
          d={'M 0 ' + (-h + 3) + ' q -6 -12 0 -12 q 6 0 0 12'}
          fill='none'
          stroke='#645a51'
          vectorEffect='non-scaling-stroke'
          pointerEvents='none'
        />
      )}
      {!!value.words && (
        <text
          x={0}
          y={font / 3}
          textAnchor='middle'
          fontSize={font}
          fill='#201b16'
          pointerEvents='none'
        >
          {value.words}
        </text>
      )}
      {selected && onBeginTurn && (
        <circle
          data-label-turn=''
          aria-label='Rotate label'
          cx={w}
          cy={-h}
          r={Math.max(3, Math.min(7, h / 3))}
          fill='var(--color-bgColor)'
          stroke='var(--color-highlightColor)'
          strokeWidth={2}
          vectorEffect='non-scaling-stroke'
          pointerEvents='all'
          className='cursor-grab'
          onPointerDown={onBeginTurn}
        />
      )}
    </g>
  );
}

export function LabelLibrary({
  value,
  size,
  onChange,
  onClose,
  onDone,
  error,
}: {
  value: GarmentLabel;
  size: string;
  onChange: (choice: GarmentLabel) => void;
  onClose: () => void;
  onDone: () => void;
  error?: string;
}) {
  return (
    <FinishSettingsDialog
      lowercase
      sheet
      open
      title='Edit label'
      confirmLabel='Apply changes'
      closeOnConfirm={false}
      onCancel={onClose}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onConfirm={onDone}
    >
      {(report) => (
        <LabelFields
          value={value}
          onChange={onChange}
          size={size}
          error={error}
          onInvalid={report}
        />
      )}
    </FinishSettingsDialog>
  );
}

export function LabelFields({
  value,
  size,
  onChange,
  error,
  onInvalid,
}: {
  value: GarmentLabel;
  onChange: (choice: GarmentLabel) => void;
  size: string;
  error?: string;
  onInvalid?: FinishFieldValidation;
}) {
  const id = useId();
  return (
    <div className='space-y-3'>
      <div role='radiogroup' aria-label='Label type' className='grid gap-1'>
        <Text component='p' size='micro' className='m-0 text-labelColor'>
          Label type
        </Text>
        <FinishOptionGrid
          name={id}
          value={value.kind}
          onChange={(kind) => onChange(labelPreset(kind, size))}
          options={labelKinds.map((kind) => {
            const name = garmentLabelKindName(kind);
            const shape = labelDesignShape(kind === value.kind ? value : labelPreset(kind, size));
            return { kind, name, label: name, diagram: <LabelShapeIcon size={34} label={shape} /> };
          })}
        />
      </div>
      <FinishMaterialField
        group='label'
        article={value.article}
        label='Label article'
        onChange={(choice) => {
          const kind = labelKinds.find((item) => workbenchLabelKinds[item] === choice?.labelKind);
          const base = kind && kind !== value.kind ? labelPreset(kind, size) : value;
          onChange({ ...base, article: choice?.article, color: choice?.color ?? base.color });
        }}
      />
      <label className='grid gap-1 text-micro'>
        Words
        <Input
          type='text'
          maxLength={60}
          value={value.words}
          onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
            onChange({ ...value, words: event.target.value })
          }
        />
      </label>
      <div className='grid grid-cols-2 gap-2'>
        {(
          [
            ['widthMm', 'Width (mm)', 4, 200],
            ['heightMm', 'Height (mm)', 4, 200],
          ] as const
        ).map(([field, label, min, max]) => (
          <FinishNumberSetting
            key={field + value.kind}
            label={label}
            min={min}
            max={max}
            value={value[field]}
            error='Enter 4–200 mm.'
            onChange={(size) => onChange({ ...value, [field]: size })}
            onInvalid={(invalid) => onInvalid?.(field, invalid)}
          />
        ))}
        <label className='grid gap-1 text-micro'>
          Attachment
          <Select
            name='label-stitch'
            value={value.stitch}
            placeholder='Attachment'
            items={(value.kind === 'Hang tag'
              ? (['Thread loop'] as const)
              : labelStitches.slice(0, 3)
            ).map((item) => ({
              value: item,
              label: labelAttachmentFact(labelDesignShape({ ...value, stitch: item })).words.split(
                ' · ',
              )[0]!,
            }))}
            onValueChange={(stitch) =>
              onChange({ ...value, stitch: stitch as GarmentLabel['stitch'] })
            }
          />
        </label>
      </div>
      <details className='border-t border-hairline pt-2'>
        <summary className='cursor-pointer text-micro'>Colour and rotation</summary>
        <div className='mt-2 grid grid-cols-2 gap-2'>
          <label className='grid gap-1 text-micro'>
            Colour
            <Input
              type='color'
              value={value.color}
              onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                onChange({ ...value, color: event.target.value })
              }
            />
          </label>
          <FinishNumberSetting
            key={value.kind}
            label='Rotation (°)'
            min={-360}
            max={360}
            value={value.turn}
            error='Enter −360° to 360°.'
            onChange={(turn) => onChange({ ...value, turn })}
            onInvalid={(invalid) => onInvalid?.('turn', invalid)}
          />
        </div>
      </details>
      {value.kind === 'Hang tag' && (
        <Text component='p' size='micro'>
          Attached with a thread loop.
        </Text>
      )}
      {error && (
        <p role='alert' className='text-micro'>
          {error}
        </p>
      )}
    </div>
  );
}
