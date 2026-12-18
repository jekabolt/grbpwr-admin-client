import { FinishMaterialField } from './catalog-picker';
import { memo, useEffect, useMemo, useRef, useId, useState } from 'react';
import { zipperHardwareParts, type ZipperHardware } from 'components/managers/lekalo/vendor/lib/cloth/material/zipper-hardware-v1';
import { ChevronDownIcon, Input, Select, Text } from 'ui';
import { ConfirmationModal } from 'components/managers/lekalo/vendor/ui/components/confirmation-modal';
import { ptsAttr } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import type { ShirtFixture, ShirtSeam } from './fixture';
import {
  zipPointAt,
  zipStamp,
  selectZipperInstallation,
  selectZipperTeeth,
  zipperHandleHardware,
  zipperHandlePosition,
  zipperHandleRadiusMm,
  zipperFieldLabel,
  type ZipperField,
  zipperEnds,
  zipperInstallations,
  zipperPullers,
  zipperRenderPoints,
  zipperSliders,
  zipperTeeth,
  type Zipper,
  type ZipperSettings,
} from './zipper';
import { zipperInstallationLayout, zipperLaneColor } from './zipper-installation';
import { FinishOptionGrid } from './finish-option-grid';
import { FinishNumberSetting, FinishValidationNotice } from './finish-number-setting';

export type ZipperMeasurement = 'lengthMm' | 'tapeMm' | 'teethMm';
const installationView: Record<
  ZipperSettings['installation'],
  {
    leftLip: number;
    rightLip: number;
    stitches?: string;
    closed?: true;
    separating?: true;
    summary: string;
  }
> = {
  Centred: {
    leftLip: 49,
    rightLip: 51,
    stitches: 'M42 20v29m16-29v29',
    summary: 'Two folds meet over the teeth.',
  },
  Lapped: {
    leftLip: 57,
    rightLip: 54,
    stitches: 'M41 20v29',
    summary: 'One fold overlaps the teeth.',
  },
  Hidden: {
    leftLip: 50,
    rightLip: 50,
    closed: true,
    summary: 'Invisible coil sits behind the seam.',
  },
  Exposed: {
    leftLip: 38,
    rightLip: 62,
    stitches: 'M35 20v29m30-29v29',
    summary: 'Teeth and part of the tape are visible.',
  },
  Fly: {
    leftLip: 55,
    rightLip: 54,
    stitches: 'M63 16v19q0 11-13 12H44',
    summary: 'A fly shield covers the teeth, with curved topstitching.',
  },
  'Jacket front': {
    leftLip: 44,
    rightLip: 56,
    stitches: 'M40 20v29m20-29v29',
    separating: true,
    summary: 'Tape is sewn beside the front opening.',
  },
};

function ZipperInstallationDiagram({ kind }: { kind: ZipperSettings['installation'] }) {
  const view = installationView[kind];
  const cloth = 'var(--color-pageBg)';
  return (
    <svg
      viewBox='0 0 100 56'
      data-zipper-installation-diagram={kind}
      className='h-9 w-[76px] max-w-full'
      aria-hidden
      fill='none'
      strokeLinecap='round'
    >
      <path d='M38 17h24v34H38Z' fill='var(--color-hairline)' />
      <path
        d='M47 19h6m-6 4h6m-6 4h6m-6 4h6m-6 4h6m-6 4h6m-6 4h6m-6 4h6'
        stroke='currentColor'
        strokeWidth={1}
        vectorEffect='non-scaling-stroke'
      />
      <path
        d={`M93 14 82 7q-8 9-21 9h${view.rightLip - 61}V51H93Z`}
        fill={cloth}
        stroke='var(--color-borderColor)'
        vectorEffect='non-scaling-stroke'
      />
      <path
        d={`M7 14 18 7q8 9 21 9h${view.leftLip - 39}V51H7Z`}
        fill={cloth}
        stroke='var(--color-borderColor)'
        vectorEffect='non-scaling-stroke'
      />
      <path
        d={
          view.closed
            ? 'M50 17v34'
            : view.leftLip > view.rightLip
              ? `M${view.leftLip} 17v34`
              : `M${view.leftLip} 17v34M${view.rightLip} 17v34`
        }
        stroke='var(--color-labelColor)'
        strokeWidth={1}
        vectorEffect='non-scaling-stroke'
      />
      {view.stitches && (
        <path
          d={view.stitches}
          stroke='currentColor'
          strokeWidth={1}
          strokeDasharray='2 2'
          vectorEffect='non-scaling-stroke'
        />
      )}
      {view.separating && (
        <path
          d='M47 49h4v4h-4Zm6 1v3'
          stroke='currentColor'
          strokeWidth={1}
          vectorEffect='non-scaling-stroke'
        />
      )}
    </svg>
  );
}

const attachmentOptions = zipperInstallations.map((kind) => ({
  kind,
  name: kind,
  label: kind,
  diagram: <ZipperInstallationDiagram kind={kind} />,
}));

function ZipperDetailPreview({ value }: { value: ZipperSettings }) {
  const centre = 41;
  const tape = Math.max(12, Math.min(42, value.tapeMm * 0.9));
  const top = centre - tape / 2;
  const bottom = centre + tape / 2;
  const teeth = Math.min(tape - 4, 5 + value.teethMm);
  const closed = value.end === 'Closed end';
  const coil = value.teeth === 'Coil' || value.teeth === 'Invisible';
  const toothWidth = value.teeth === 'Metal' ? 2 : 3;
  const accent = 'var(--color-highlightColor)';
  return (
    <figure
      className='m-0 grid min-w-0 items-center gap-3 border-t border-hairline pt-3
        min-[440px]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]'
      data-zipper-detail-preview
    >
      <svg
        viewBox='0 0 230 82'
        className='mx-auto block w-full max-w-[270px]'
        role='img'
        aria-label='Zipper slider and stops preview'
      >
        <path
          d={'M6 22 17 10H224V' + top + 'H6Z M6 ' + bottom + 'H224V72H17L6 60Z'}
          fill='var(--color-pageBg)'
          stroke='var(--color-borderColor)'
          vectorEffect='non-scaling-stroke'
        />
        <rect
          x={15}
          y={top + 1}
          width={202}
          height={tape - 2}
          fill={value.tapeColor}
          opacity={0.2}
        />
        <path
          d={'M17 ' + (top + 3) + 'H214M17 ' + (bottom - 3) + 'H214'}
          stroke='var(--color-labelColor)'
          strokeDasharray='2 3'
          vectorEffect='non-scaling-stroke'
        />
        <path
          d={'M17 ' + centre + 'H214'}
          stroke={accent}
          strokeDasharray={value.teeth === 'Invisible' ? '2 3' : undefined}
          opacity={0.62}
          vectorEffect='non-scaling-stroke'
        />
        {Array.from({ length: 38 }, (_, index) => {
          const x = 25 + index * 5;
          return coil ? (
            <path
              key={index}
              d={'M' + x + ' ' + (centre - teeth / 2) + 'q4 ' + teeth / 2 + ' 0 ' + teeth}
              fill='none'
              stroke={'color-mix(in srgb, ' + value.teethColor + ' 64%, ' + accent + ')'}
              strokeWidth={0.8}
              vectorEffect='non-scaling-stroke'
            />
          ) : (
            <rect
              key={index}
              x={x}
              y={centre - teeth / 2}
              width={toothWidth}
              height={teeth}
              fill={value.teethColor}
              stroke={accent}
              strokeWidth={0.65}
              vectorEffect='non-scaling-stroke'
              rx={value.teeth === 'Moulded' ? 0.8 : 0}
            />
          );
        })}
        <ZipperHardwareGlyph
          hardware={zipperHandleHardware(value, 'upperStop')}
          at={{ x: 21, y: -centre }}
          radius={5}
          angle={0}
          color={value.hardwareColor}
          diagram
        />
        <ZipperHardwareGlyph
          hardware={zipperHandleHardware(value, 'opening')}
          at={{ x: 68, y: -centre }}
          radius={9}
          angle={0}
          color={value.hardwareColor}
          diagram
        />
        {value.end === 'Two way' && (
          <ZipperHardwareGlyph
            hardware={zipperHandleHardware(value, 'bottomOpening')}
            at={{ x: 169, y: -centre }}
            radius={9}
            angle={0}
            color={value.hardwareColor}
            diagram
          />
        )}
        <ZipperHardwareGlyph
          hardware={zipperHandleHardware(value, 'lowerStop')}
          at={{ x: 213, y: -centre }}
          radius={closed ? 5 : 6}
          angle={0}
          color={value.hardwareColor}
          diagram
        />
      </svg>
      <figcaption className='min-w-0'>
        <dl className='m-0 divide-y divide-hairline text-micro'>
          <div className='grid grid-cols-[auto_1fr] gap-2 py-1.5'>
            <dt>Slider</dt>
            <dd className='m-0 text-right'>
              {value.sliderType} · {value.puller}
            </dd>
          </div>
          <div className='grid grid-cols-[auto_1fr] gap-2 py-1.5'>
            <dt>Bottom</dt>
            <dd className='m-0 text-right'>
              {value.end === 'Two way' ? 'Two sliders' : closed ? 'Fixed stop' : 'Box and pin'}
            </dd>
          </div>
        </dl>
      </figcaption>
    </figure>
  );
}

export function ZipperIcon() {
  return (
    <svg
      viewBox='0 0 20 20'
      width={18}
      height={18}
      fill='none'
      stroke='currentColor'
      strokeWidth='1.5'
      strokeLinejoin='round'
      strokeLinecap='round'
      aria-hidden
    >
      <path d='M10 2v5M7 3h6M7 6h6m-5 2h4l2 5-4 4-4-4zM10 10v2' />
    </svg>
  );
}

export function ZipperLibrary({
  value,
  error,
  onChange,
  onClose,
  onDone,
}: {
  value: ZipperSettings;
  error?: string;
  onChange: (choice: ZipperSettings) => void;
  onClose: () => void;
  onDone: () => void;
}) {
  const [invalid, setInvalid] = useState<Partial<Record<ZipperMeasurement, boolean>>>({});
  const blocked = Object.values(invalid).some(Boolean);
  return (
    <ConfirmationModal
      open
      title='Edit zipper'
      lowercase
      sheet
      confirmLabel='Apply zipper'
      confirmDisabled={blocked}
      dock={
        blocked ? (
          <FinishValidationNotice />
        ) : (
          error && (
            <p
              role='alert'
              className='border-t border-hairline px-2.5 py-1.5 text-micro text-error'
            >
              {error}
            </p>
          )
        )
      }
      closeOnConfirm={false}
      onCancel={onClose}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onConfirm={onDone}
    >
      <ZipperFields
        value={value}
        onChange={onChange}
        onInvalid={(field, invalid) => setInvalid((prior) => ({ ...prior, [field]: invalid }))}
      />
    </ConfirmationModal>
  );
}

export function ZipperFields({
  value,
  onChange,
  onInvalid,
}: {
  value: ZipperSettings;
  onChange: (choice: ZipperSettings) => void;
  onInvalid: (field: ZipperMeasurement, invalid: boolean) => void;
}) {
  const id = useId();
  function pick<K extends keyof ZipperSettings>(field: K, input: ZipperSettings[K]) {
    onChange({ ...value, [field]: input });
  }
  return (
    <div className='grid gap-3'>
      <div role='radiogroup' aria-label='Zipper installation' className='grid gap-1'>
        <Text component='p' size='micro' className='m-0 text-labelColor'>
          Installation
        </Text>
        <FinishOptionGrid
          name={id}
          options={attachmentOptions}
          value={value.installation}
          onChange={(installation) => onChange(selectZipperInstallation(value, installation))}
        />
        <Text component='p' size='micro' className='m-0 pt-1 text-labelColor'>
          {installationView[value.installation].summary}
        </Text>
      </div>
      <div className='grid grid-cols-2 gap-2'>
        <label className='grid min-w-0 gap-1 text-micro'>
          Bottom end
          <Select
            name='zip-bottom-end'
            aria-label='Zipper bottom end'
            value={value.end}
            items={zipperEnds.map((value) => ({ value, label: value }))}
            onValueChange={(selected) => {
              const end = zipperEnds.find((item) => item === selected);
              if (end) pick('end', end);
            }}
          />
        </label>
        <label className='grid min-w-0 gap-1 text-micro'>
          Teeth
          <Select
            name='zip-teeth'
            aria-label='Zipper teeth'
            value={value.teeth}
            items={zipperTeeth.map((value) => ({ value, label: value }))}
            onValueChange={(selected) => {
              const teeth = zipperTeeth.find((item) => item === selected);
              if (teeth) onChange(selectZipperTeeth(value, teeth));
            }}
          />
        </label>
        <label className='grid min-w-0 gap-1 text-micro'>
          Size
          <Select
            name='zip-size'
            aria-label='Zipper size'
            value={value.size}
            items={['3', '4', '5', '7', '8', '10'].map((value) => ({ value, label: '#' + value }))}
            onValueChange={(selected) => {
              const size = selected as ZipperSettings['size'];
              const defaultWidth = value.size === '5' ? 6.2 : Number(value.size);
              const teethMm =
                value.teethMm === defaultWidth
                  ? size === '5'
                    ? 6.2
                    : Number(size)
                  : value.teethMm;
              onInvalid('teethMm', false);
              onChange({ ...value, size, teethMm });
            }}
          />
        </label>
        <label className='grid min-w-0 gap-1 text-micro'>
          Length
          <Select
            name='zip-length'
            aria-label='Zipper length'
            value={value.lengthMm === undefined ? 'whole' : 'custom'}
            items={[
              { value: 'whole', label: 'Whole seam' },
              { value: 'custom', label: 'Set length' },
            ]}
            onValueChange={(length) => {
              onInvalid('lengthMm', false);
              pick('lengthMm', length === 'custom' ? 200 : undefined);
            }}
          />
        </label>
        {value.lengthMm !== undefined && (
          <FinishNumberSetting
            label='Length (mm)'
            min={15}
            max={3000}
            value={value.lengthMm}
            error='Enter 15–3000 mm.'
            onChange={(length) => pick('lengthMm', length)}
            onInvalid={(invalid) => onInvalid('lengthMm', invalid)}
          />
        )}
      </div>
      <FinishMaterialField
        group='zipper'
        article={value.article}
        label='Zipper article'
        onChange={(choice) => pick('article', choice?.article)}
      />
      <details className='group border-t border-hairline'>
        <summary
          className='flex min-h-8 cursor-pointer list-none items-center gap-2 text-control
            hover:bg-pageBg focus-visible:outline focus-visible:-outline-offset-1
            [&::-webkit-details-marker]:hidden'
        >
          <ZipperIcon />
          <span className='flex-1'>Zipper details</span>
          <ChevronDownIcon
            width={14}
            height={14}
            className='mr-1 group-open:rotate-180'
            aria-hidden
          />
        </summary>
        <div className='grid gap-3 pb-1 pt-2'>
          <div className='grid grid-cols-2 gap-2' role='group' aria-label='Slider and puller'>
            {(
              [
                ['sliderType', 'Slider', zipperSliders],
                ['puller', 'Puller', zipperPullers],
              ] as const
            ).map(([field, label, options]) => (
              <label key={field} className='grid min-w-0 gap-1 text-micro'>
                {label}
                <Select
                  name={'zip-' + field}
                  value={value[field]}
                  aria-label={'Zipper ' + label.toLowerCase()}
                  items={[...new Set<string>([...options, value[field]])].map((value) => ({
                    value,
                    label: value,
                  }))}
                  onValueChange={(selected) =>
                    pick(field, selected as ZipperSettings[typeof field])
                  }
                />
              </label>
            ))}
          </div>
          <div className='grid grid-cols-2 gap-2' role='group' aria-label='Widths'>
            {(
              [
                ['tapeMm', 'Tape width (mm)', 8, 80],
                ['teethMm', 'Teeth width (mm)', 1, 16],
              ] as const
            ).map(([field, label, min, max]) => (
              <FinishNumberSetting
                key={field === 'teethMm' ? field + value.size : field}
                label={label}
                min={min}
                max={max}
                value={value[field]}
                error={'Enter ' + min + '–' + max + ' mm.'}
                onChange={(width) => pick(field, width)}
                onInvalid={(invalid) => onInvalid(field, invalid)}
              />
            ))}
          </div>
          <fieldset className='m-0 grid min-w-0 grid-cols-3 gap-2 border-0 p-0'>
            <legend className='mb-1 text-micro text-labelColor'>Colours</legend>
            {(
              [
                ['tapeColor', 'Tape'],
                ['teethColor', 'Teeth'],
                ['hardwareColor', 'Slider'],
              ] as const
            ).map(([field, label]) => (
              <label key={field} className='grid min-w-0 gap-1 text-micro'>
                <span>{label}</span>
                <span
                  className='flex min-h-8 min-w-0 items-center gap-1 border border-borderColor px-1
                  focus-within:border-textColor'
                >
                  <Input
                    type='color'
                    aria-label={label + ' colour'}
                    className='box-border h-6 w-6 shrink-0 cursor-pointer border-0 p-0
                      [&::-webkit-color-swatch-wrapper]:p-0.5 [&::-webkit-color-swatch]:border-borderColor'
                    value={value[field]}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                      pick(field, event.target.value)
                    }
                  />
                  <span aria-hidden className='hidden truncate tabular-nums min-[440px]:inline'>
                    {value[field].toUpperCase()}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
        </div>
      </details>
      <ZipperDetailPreview value={value} />
    </div>
  );
}

function ZipperHardwareGlyph({
  hardware,
  at,
  angle,
  radius,
  color,
  diagram = false,
}: {
  hardware: ZipperHardware;
  at: { x: number; y: number };
  angle: number;
  radius: number;
  color: string;
  diagram?: boolean;
}) {
  const contour = (points: readonly (readonly [number, number])[]) =>
    'M' + points.map(([x, y]) => `${radius * x},${-radius * y}`).join('L') + 'Z';
  return (
    <g
      transform={`translate(${at.x} ${-at.y}) rotate(${angle})`}
      aria-hidden
      data-zipper-hardware={hardware.kind}
      data-zipper-slider={hardware.kind === 'slider' ? hardware.slider : undefined}
      data-zipper-puller={hardware.kind === 'slider' ? hardware.puller : undefined}
    >
      {zipperHardwareParts(hardware).map(({ name, outline, hole }) => (
        <path
          key={name}
          d={contour(outline) + (hole ? ' ' + contour(hole) : '')}
          fill={diagram ? 'color-mix(in srgb, ' + color + ' 28%, var(--color-bgColor))' : color}
          fillRule='evenodd'
          stroke='var(--color-textColor)'
          strokeWidth={diagram ? 1 : 0.65}
          vectorEffect='non-scaling-stroke'
        />
      ))}
    </g>
  );
}

function ZipperTracksView({
  fixture,
  seam,
  pieceId,
  zip: saved,
  travel,
  preview = false,
  fabricColor = '#e7d9c8',
  showStitches = true,
  selection,
  onSelect,
  unit,
}: {
  fixture: ShirtFixture;
  seam: ShirtSeam;
  pieceId: string;
  zip: Zipper;
  travel?: Partial<Zipper>;
  preview?: boolean;
  fabricColor?: string;
  showStitches?: boolean;
  selection?: ZipperField;
  onSelect?: (seamId: string, pieceId: string, field: ZipperField) => void;
  unit: number;
}) {
  const upperStop = travel?.upperStop ?? saved.upperStop;
  const lowerStop = travel?.lowerStop ?? saved.lowerStop;
  const zip = travel ? { ...saved, ...travel } : saved;
  const layouts = useMemo(
    () =>
      preview
        ? []
        : zipperInstallationLayout(fixture, seam, pieceId, {
            ...saved,
            upperStop,
            lowerStop,
          }),
    [fixture, seam, pieceId, saved, preview, upperStop, lowerStop],
  );
  const parts = useMemo(() => zipperRenderPoints(fixture, seam, pieceId), [fixture, seam, pieceId]);
  return parts.map((part) => {
    const from = zipStamp(zip, part.from),
      to = zipStamp(zip, part.to);
    const low = Math.min(from, to),
      high = Math.max(from, to);
    const sideLength = high - low;
    if (high < zip.upperStop || low > zip.lowerStop || sideLength <= 0) return null;
    const local = (global: number) => (global - from) / (to - from);
    const first = local(Math.max(low, zip.upperStop));
    const last = local(Math.min(high, zip.lowerStop));
    const start = Math.min(first, last),
      end = Math.max(first, last);
    const line = Array.from({ length: 41 }, (_, index) =>
      zipPointAt(part.points, start + ((end - start) * index) / 40),
    );
    const handles = (
      [
        'upperStop',
        'lowerStop',
        'opening',
        ...(zip.settings.end === 'Two way' ? ['bottomOpening'] : []),
      ] as const
    ).map((kind) => kind as 'upperStop' | 'lowerStop' | 'opening' | 'bottomOpening');
    return (
      <g
        key={seam.id + ':' + part.key}
        data-zipper-path={preview ? 'preview' : zip.group}
        data-zipper-installation={preview ? undefined : zip.settings.installation}
        data-zipper-pair-track={!preview && selection ? part.key : undefined}
        fill='none'
        pointerEvents={preview ? 'none' : undefined}
      >
        {!preview && selection && <polyline points={ptsAttr(line)} pointerEvents='none'
          stroke='var(--color-highlightColor)' strokeOpacity={0.45} strokeWidth={7}
          vectorEffect='non-scaling-stroke' />}
        {preview ? (
          <polyline
            points={ptsAttr(line)}
            stroke='var(--color-highlightColor)'
            strokeWidth={4}
            vectorEffect='non-scaling-stroke'
            pointerEvents='none'
          />
        ) : (
          (['tape', 'teeth', 'cover', 'topstitch', 'bartack', 'retainer', 'pin'] as const).map(
            (lane) => {
              if (!showStitches && (lane === 'topstitch' || lane === 'bartack')) return null;
              const polygons = layouts
                .find(({ key }) => key === part.key)
                ?.faces.filter((face) => face.lane === lane);
              if (!polygons?.length) return null;
              const d = polygons
                .map(
                  ({ vertices }) =>
                    'M' + vertices.map(({ at }) => `${at.x},${-at.y}`).join('L') + 'Z',
                )
                .join(' ');
              return (
                <path
                  key={lane}
                  d={d}
                  data-zipper-component={lane}
                  pointerEvents='none'
                  fill={lane === 'cover' ? fabricColor : zipperLaneColor(zip, lane)}
                  fillOpacity={
                    lane === 'tape' &&
                    ['Hidden', 'Lapped', 'Fly'].includes(zip.settings.installation)
                      ? 0.4
                      : 1
                  }
                />
              );
            },
          )
        )}
        {!preview &&
          handles.map((kind) => {
            const pos = zipperHandlePosition(zip, kind);
            if (pos < low - 1e-8 || pos > high + 1e-8) return null;
            const fraction = Math.max(0, Math.min(1, local(pos)));
            const at = zipPointAt(part.points, fraction);
            const a = zipPointAt(part.points, Math.max(0, fraction - 0.008));
            const b = zipPointAt(part.points, Math.min(1, fraction + 0.008));
            const hardware = zipperHandleHardware(zip.settings, kind);
            const reverse = to < from !== (hardware.kind === 'slider' && hardware.reversed);
            const angle = Math.atan2(a.y - b.y, b.x - a.x) * (180 / Math.PI) + (reverse ? 180 : 0);
            const stop = kind === 'upperStop' || kind === 'lowerStop';
            const tangentLength = Math.hypot(b.x - a.x, b.y - a.y);
            // Put the stop grip beside the tape. A closed zip puts its slider on top of the stop.
            const offset = stop && tangentLength > 0 ? (part.key.startsWith('0:') ? 14 : -14) * unit / tangentLength : 0;
            const grip = { x: at.x - (b.y - a.y) * offset, y: at.y + (b.x - a.x) * offset };
            const selected = selection === kind;
            return (
              <g
                key={kind}
                data-zip-hardware-hit={kind}
                data-zip-seam={seam.id}
                data-zip-part={part.key}
                data-zip-end-selected={selected ? kind : undefined}
                role='button'
                tabIndex={onSelect ? 0 : undefined}
                aria-label={zipperFieldLabel(kind) + (part.key.startsWith('0:') ? ' on side A' : ' on side B')}
                aria-pressed={selected}
                aria-disabled={!onSelect}
                className='cursor-grab outline-none focus-visible:drop-shadow-[0_0_2px_var(--color-highlightColor)]'
                onKeyDown={(event) => {
                  if (!onSelect || (event.key !== 'Enter' && event.key !== ' ')) return;
                  event.preventDefault();
                  event.stopPropagation();
                  onSelect(seam.id, pieceId, kind);
                }}
              >
                <ZipperHardwareGlyph
                  hardware={hardware}
                  at={at}
                  angle={angle}
                  radius={zipperHandleRadiusMm(zip.settings, hardware)}
                  color={zip.settings.hardwareColor}
                />
                {stop && <line x1={at.x} y1={-at.y} x2={grip.x} y2={-grip.y}
                  stroke={selected ? 'var(--color-highlightColor)' : 'var(--color-labelColor)'}
                  strokeWidth={1} vectorEffect='non-scaling-stroke' pointerEvents='none' />}
                {(stop || selected) && <circle cx={grip.x} cy={-grip.y} r={(selected ? 5 : 3.5) * unit}
                  fill='var(--color-bgColor)' stroke={selected ? 'var(--color-highlightColor)' : 'var(--color-textColor)'}
                  strokeWidth={selected ? 2 : 1} vectorEffect='non-scaling-stroke' pointerEvents='none' />}
                <circle data-zip-handle={kind} data-zip-seam={seam.id} data-zip-part={part.key}
                  cx={grip.x} cy={-grip.y} r={Math.max(7 * unit, stop ? 0 : 7)}
                  fill='transparent' />
              </g>
            );
          })}
      </g>
    );
  });
}

export const ZipperTracks = memo(ZipperTracksView);

type ZipperOpening = Partial<Pick<Zipper, 'opening' | 'bottomOpening'>>;

export function ZipperPositionFields({
  value,
  disabled,
  pending,
  onPreview,
  onCommit,
}: {
  value: Zipper;
  disabled: boolean;
  pending: boolean;
  onPreview: (change: ZipperOpening | undefined) => void;
  onCommit: (change: ZipperOpening) => void;
}) {
  const openingFields =
    value.settings.end === 'Two way'
      ? (['opening', 'bottomOpening'] as const)
      : (['opening'] as const);
  return (
    <div className='grid gap-2' aria-busy={pending}>
      {openingFields.map((field) => (
        <ZipperOpeningField
          key={field}
          label={field === 'opening' ? 'Open zipper' : 'Open from lower end'}
          value={value[field]}
          max={1 - value[field === 'opening' ? 'bottomOpening' : 'opening']}
          disabled={disabled}
          pending={pending}
          onPreview={(next) => onPreview(next === undefined ? undefined : { [field]: next })}
          onCommit={(next) => onCommit({ [field]: next })}
        />
      ))}
    </div>
  );
}

function ZipperOpeningField({
  label,
  value,
  max,
  disabled,
  pending,
  onPreview,
  onCommit,
}: {
  label: string;
  value: number;
  max: number;
  disabled: boolean;
  pending: boolean;
  onPreview: (value: number | undefined) => void;
  onCommit: (value: number) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelled = useRef(false);
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    // The browser emits input while dragging and change when the range is committed.
    const commit = () => {
      if (!cancelled.current && !disabled && !pending) {
        onCommit(Math.min(max, input.valueAsNumber / 100));
      }
    };
    input.addEventListener('change', commit);
    return () => input.removeEventListener('change', commit);
  }, [disabled, max, onCommit, pending]);

  const percent = Math.round(value * 100) + '%';
  return (
    <label className='grid gap-1 text-micro'>
      <span className='flex justify-between gap-2'>
        {label}
        <span aria-hidden='true' className='tabular-nums'>
          {percent}
        </span>
      </span>
      <Input
        ref={inputRef}
        type='range'
        className='appearance-auto accent-textColor'
        min={0}
        max={max * 100}
        step='any'
        value={value * 100}
        aria-valuetext={percent}
        aria-disabled={pending || undefined}
        disabled={disabled}
        onPointerDown={(event: React.PointerEvent<HTMLInputElement>) => {
          cancelled.current = false;
          if (pending) event.preventDefault();
          else event.currentTarget.focus({ preventScroll: true });
        }}
        onPointerCancel={() => {
          cancelled.current = true;
          onPreview(undefined);
        }}
        onKeyDown={(event: React.KeyboardEvent<HTMLInputElement>) => {
          cancelled.current = event.key === 'Escape';
          if (cancelled.current) {
            event.preventDefault();
            event.stopPropagation();
            onPreview(undefined);
          }
        }}
        onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
          if (!cancelled.current && !pending) {
            onPreview(Math.min(max, event.currentTarget.valueAsNumber / 100));
          }
        }}
      />
    </label>
  );
}
