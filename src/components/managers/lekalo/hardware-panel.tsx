import { useId, useState } from 'react';
import { FinishOptionGrid } from './finish-option-grid';
import {
  FinishNumberSetting,
  FinishSettingsDialog,
  type FinishFieldValidation,
} from './finish-number-setting';
import { FinishMaterialField } from './catalog-picker';
import { Button, ChevronDownIcon, Input, Select, Text } from 'ui';
import {
  hardwareCatalog,
  hardwareFootprint,
  hardwareMaterials,
  type Hardware,
  type HardwareKind,
  type LacingSettings,
} from './hardware';
import type { ShirtPoint } from './fixture';
import { ptsAttr } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';

export function HardwareIcon({ lacing = false }: { lacing?: boolean }) {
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
      {lacing ? (
        <path d='M3 3h3l8 7-8 7H3m14-14h-3l-8 7 8 7h3' />
      ) : (
        <>
          <circle cx={10} cy={10} r={8} />
          <circle cx={10} cy={10} r={4} />
          <circle cx={10} cy={10} r={1} fill='currentColor' />
        </>
      )}
    </svg>
  );
}

const hardwareOutlines: Record<HardwareKind, string> = {
  'Sew-on snap':
    'M14 12a6 6 0 1 0 0 .1Zm14 0a6 6 0 1 0 0 .1ZM7 8v1m0 6v1m4-4h1m-9 0h1m17-4v1m0 6v1m4-4h1m-9 0h1',
  Snap: 'M6 17h20M12 17v-6h8v6M7 8q9-6 18 0v3H7Z',
  'Magnetic snap': 'M3 9h12v8H3ZM17 9h12v8H17ZM6 13h5m8 0h5m-2.5-2.5v5',
  'Hook and eye': 'M4 16h8q4 0 4-4t-4-4h-3v3h3q2 0 2 1t-2 1H4Zm17-8h4q4 0 4 4t-4 4h-4Zm3 3v2',
  'Trouser hook': 'M4 8h12l4 4v5h-3v-4h-4l-3 3H4ZM22 7h6v11h-6ZM7 11h2',
  Rivet: 'M6 9h20v3H6Zm8 3v6m4-6v6M10 19h12',
  Eyelet: 'M23 12a7 7 0 1 0 0 .1ZM19 12a3 3 0 1 0 0 .1Z',
  'Cord stop': 'M5 8h22v11H5ZM12 8V5h8v3M5 13h22M10 16h3m6 0h3',
  Aglet: 'M9 10h19v4H9Z M3 11h6m-6 2h6m5-3v4',
  'Hook-and-loop tape': 'M3 8h26v9H3ZM6 13q0-3 3-3v2m3 1q0-3 3-3v2m3 1q0-3 3-3v2m3 1q0-3 3-3v2',
  'D-ring': 'M9 5h9a7 7 0 0 1 0 14H9Zm3 3h6a4 4 0 0 1 0 8h-6Z',
  Slider: 'M5 6h22v12H5ZM8 9h6v6H8Zm10 0h6v6h-6Z',
  Buckle: 'M5 6h22v12H5ZM8 9h16v6H8Zm7 3h13',
};

function HardwareDiagram({ kind }: { kind: HardwareKind }) {
  return (
    <svg
      data-hardware-diagram={kind}
      viewBox='0 0 32 24'
      className='h-8 w-12'
      fill='none'
      stroke='currentColor'
      strokeLinecap='round'
      strokeLinejoin='round'
      aria-hidden
    >
      <path d={hardwareOutlines[kind]} strokeWidth={1} vectorEffect='non-scaling-stroke' />
    </svg>
  );
}

const hardwareOptions = (Object.keys(hardwareCatalog) as HardwareKind[]).map((kind) => ({
  kind,
  name: kind,
  label: kind,
  diagram: <HardwareDiagram kind={kind} />,
}));

export function HardwareGlyph({
  value,
  point,
  selected = false,
}: {
  value: Hardware;
  point: ShirtPoint;
  selected?: boolean;
}) {
  const eyelet = ['Eyelet', 'D-ring', 'Slider', 'Buckle'].includes(value.kind);
  const radius = value.sizeMm / 2;
  const accent = selected ? 'var(--color-highlightColor)' : 'var(--color-textColor)';
  return (
    <g data-hardware-kind={value.kind} stroke={accent} strokeWidth={selected ? 2 : 1}>
      <polygon
        points={ptsAttr(hardwareFootprint(value, point))}
        fill={eyelet ? 'none' : value.color}
        vectorEffect='non-scaling-stroke'
      />
      {eyelet ? (
        <circle
          cx={point.x}
          cy={-point.y}
          r={radius * 0.54}
          stroke={value.color}
          strokeWidth={Math.max(1.3, radius * 0.22)}
          fill='none'
        />
      ) : (
        <path
          d={
            'M ' +
            (point.x - radius / 2) +
            ' ' +
            -point.y +
            ' h ' +
            radius +
            ' M ' +
            point.x +
            ' ' +
            (-point.y - radius / 3) +
            ' v ' +
            (radius * 2) / 3
          }
          vectorEffect='non-scaling-stroke'
        />
      )}
    </g>
  );
}

export function HardwareLibrary({
  value,
  onChange,
  onClose,
  onDone,
  error,
}: {
  value: Hardware;
  onChange: (choice: Hardware) => void;
  onClose: () => void;
  onDone: () => void;
  error?: string;
}) {
  return (
    <FinishSettingsDialog
      lowercase
      sheet
      open
      title='Edit hardware'
      confirmLabel='Apply changes'
      closeOnConfirm={false}
      onCancel={onClose}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onConfirm={onDone}
    >
      {(report) => (
        <>
          <HardwareFields value={value} onChange={onChange} onInvalid={report} />
          {error && (
            <Text component='p' role='alert' variant='errorLabel'>
              {error}
            </Text>
          )}
        </>
      )}
    </FinishSettingsDialog>
  );
}

export function HardwareFields({
  value,
  onChange,
  onInvalid,
}: {
  value: Hardware;
  onChange: (choice: Hardware) => void;
  onInvalid?: FinishFieldValidation;
}) {
  const id = useId();
  const presets = hardwareCatalog[value.kind];
  const [customSize, setCustomSize] = useState(!presets.includes(value.sizeMm));
  return (
    <div className='space-y-3'>
      <div role='radiogroup' aria-label='Hardware type' className='grid gap-1'>
        <Text component='p' size='micro' className='m-0 text-labelColor'>
          Hardware type
        </Text>
        <FinishOptionGrid
          name={id}
          options={hardwareOptions}
          value={value.kind}
          onChange={(kind) => {
            setCustomSize(false);
            onChange({ ...value, article: undefined, kind, sizeMm: hardwareCatalog[kind][0]! });
          }}
        />
      </div>
      <FinishMaterialField
        group='hardware'
        article={value.article}
        onChange={(choice) =>
          onChange({ ...value, article: choice?.article, color: choice?.color ?? value.color })
        }
      />
      <div className='grid grid-cols-2 gap-2'>
        <label className='grid content-start gap-1 text-micro'>
          Size
          <Select
            name='hardware-preset'
            aria-label='Hardware size'
            value={customSize ? 'custom' : String(value.sizeMm)}
            items={[
              ...presets.map((size) => ({ value: String(size), label: size + ' mm' })),
              { value: 'custom', label: 'Custom size' },
            ]}
            onValueChange={(size) => {
              setCustomSize(size === 'custom');
              if (size !== 'custom') onChange({ ...value, sizeMm: Number(size) });
            }}
          />
        </label>
        {customSize && (
          <FinishNumberSetting
            key={value.kind}
            label='Size (mm)'
            value={value.sizeMm}
            min={2}
            max={100}
            error='Enter 2–100 mm.'
            onChange={(sizeMm) => onChange({ ...value, sizeMm })}
            onInvalid={(invalid) => onInvalid?.('hardware size', invalid)}
          />
        )}
      </div>
      <details className='group border-t border-hairline'>
        <summary
          className='flex min-h-8 cursor-pointer list-none items-center justify-between gap-2
          text-control hover:bg-pageBg focus-visible:outline focus-visible:-outline-offset-1
          [&::-webkit-details-marker]:hidden'
        >
          Appearance and rotation
          <ChevronDownIcon
            width={14}
            height={14}
            className='mr-1 group-open:rotate-180'
            aria-hidden
          />
        </summary>
        <div className='grid grid-cols-2 gap-2 pt-2'>
          <label className='grid gap-1 text-micro'>
            Finish
            <Select
              name='hardware-material'
              value={value.material}
              items={Object.keys(hardwareMaterials).map((material) => ({
                value: material,
                label: material,
              }))}
              onValueChange={(material) => {
                const key = material as Hardware['material'];
                onChange({ ...value, material: key, color: hardwareMaterials[key] });
              }}
            />
          </label>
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
            label='Rotation (°)'
            value={value.angle}
            min={-360}
            max={360}
            error='Enter −360° to 360°.'
            onChange={(angle) => onChange({ ...value, angle })}
            onInvalid={(invalid) => onInvalid?.('hardware angle', invalid)}
          />
        </div>
      </details>
    </div>
  );
}

export function LacingFields({
  value,
  onChange,
  onInvalid,
}: {
  value: LacingSettings;
  onChange: (value: LacingSettings) => void;
  onInvalid?: FinishFieldValidation;
}) {
  return (
    <div className='space-y-2'>
      <div role='group' aria-label='Lacing style' className='flex gap-1'>
        {(['Criss-cross', 'Ladder'] as const).map((style) => (
          <Button
            key={style}
            type='button'
            size='xs'
            variant={value.style === style ? 'main' : 'secondary'}
            aria-pressed={value.style === style}
            onClick={() => onChange({ ...value, style })}
            className='flex items-center gap-1.5'
          >
            <svg
              viewBox='0 0 20 20'
              width={16}
              height={16}
              fill='none'
              stroke='currentColor'
              aria-hidden
            >
              <path d='M4 3v14m12-14v14' strokeDasharray='1 2' />
              <path
                d={
                  style === 'Ladder' ? 'M4 4h12M4 10h12M4 16h12' : 'm4 4 12 6-12 6m12-12L4 10l12 6'
                }
              />
            </svg>
            {style}
          </Button>
        ))}
      </div>
      <div className='grid grid-cols-3 gap-2'>
        {(
          [
            ['count', 'Eyelets per side', 4, 30],
            ['gapMm', 'Laced gap (mm)', 1, 100],
            ['diameterMm', 'Eyelet diameter (mm)', 2, 12],
          ] as const
        ).map(([field, label, min, max]) => (
          <FinishNumberSetting
            key={field}
            label={label}
            min={min}
            max={max}
            value={value[field]}
            integer={field === 'count'}
            error={'Enter ' + min + '–' + max + (field === 'count' ? ' eyelets.' : ' mm.')}
            onChange={(number) => onChange({ ...value, [field]: number })}
            onInvalid={(invalid) => onInvalid?.(field, invalid)}
          />
        ))}
      </div>
      <p className='text-micro text-labelColor'>
        Laced gap sets the distance between the edges in the fitting and is used to estimate cord
        length.
      </p>
      <FinishMaterialField
        group='tape'
        label='Cord article'
        article={value.article}
        onChange={(choice) =>
          onChange({ ...value, article: choice?.article, color: choice?.color ?? value.color })
        }
      />
      <FinishMaterialField
        group='hardware'
        label='Eyelet article'
        article={value.eyeletArticle}
        onChange={(choice) => onChange({ ...value, eyeletArticle: choice?.article })}
      />
      <label className='grid gap-1 text-micro'>
        Cord colour
        <Input
          type='color'
          value={value.color}
          onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
            onChange({ ...value, color: event.target.value })
          }
        />
      </label>
    </div>
  );
}
