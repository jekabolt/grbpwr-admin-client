import {
  finishColourClass,
  FinishNumberSetting,
  type FinishFieldValidation,
} from './finish-number-setting';
import { FinishMaterialField } from './catalog-picker';
import { useId, type ChangeEvent } from 'react';
import { FinishOptionGrid } from './finish-option-grid';
import { Button, Input, Select, Text, ViewSwitch, EmptyCell } from 'ui';
import { waistbandLogoColor } from './waistband-logo';
import {
  exposedWaistband,
  knitWaistbandLength,
  waistbandElastic,
  waistbandLines,
  waistbandMaterial,
  waistbandKinds,
  waistbandStations,
  waistbandStock,
  waistbandTightness,
  type Waistband,
  type WaistbandKind,
} from './waistband';

const stations = [
  { value: 'waist', label: 'Waist' },
  { value: 'high_hip', label: 'High hip' },
  { value: 'hip', label: 'Hip' },
] as const;

function WaistbandDiagram({ kind, compact }: { kind: WaistbandKind; compact?: boolean }) {
  const elastic = exposedWaistband(kind);
  const height = kind === 'Yoga band' ? 16 : 12;
  const lines = waistbandLines(kind);
  return (
    <svg
      viewBox='0 0 52 28'
      aria-hidden
      data-waistband-diagram={kind}
      className={compact ? 'h-5 w-8' : 'h-8 w-14'}
      fill='none'
      stroke='currentColor'
      strokeWidth={1}
      strokeLinecap='round'
    >
      <path d={'M6 6h40v' + height + 'H6Z'} vectorEffect='non-scaling-stroke' />
      {kind.startsWith('Covered') &&
        Array.from({ length: lines }, (_, index) => (
          <path
            key={index}
            d={'M8 ' + (8 + ((index + 1) * 8) / (lines + 1)) + 'h36'}
            strokeDasharray='2 2'
            vectorEffect='non-scaling-stroke'
          />
        ))}
      {elastic && (
        <path
          d={
            kind === 'Logo elastic'
              ? 'M15 14h5m5 0h3m5 0h5'
              : 'M11 12h30m-25-3-5 3 5 3m20-6 5 3-5 3'
          }
          vectorEffect='non-scaling-stroke'
        />
      )}
      {kind === 'Rib band' && (
        <path d='M10 8v8m5-8v8m5-8v8m5-8v8m5-8v8m5-8v8m5-8v8' vectorEffect='non-scaling-stroke' />
      )}
      {(kind === 'Yoga band' || kind === 'Self-fabric band') && (
        <path
          d={'M8 ' + (4 + height) + 'h36'}
          strokeDasharray='2 2'
          vectorEffect='non-scaling-stroke'
        />
      )}
      {!elastic && (
        <path
          d={'M8 ' + (6 + height) + 'v5h36v-5'}
          stroke='var(--color-labelColor)'
          vectorEffect='non-scaling-stroke'
        />
      )}
    </svg>
  );
}

export function WaistbandStyleGallery({
  value,
  onChange,
}: {
  value: WaistbandKind;
  onChange: (kind: WaistbandKind) => void;
}) {
  const id = useId();
  return (
    <div role='radiogroup' aria-label='Waistband style' className='grid gap-1'>
      <p className='m-0 text-micro text-labelColor'>Waistband style</p>
      <FinishOptionGrid
        name={id}
        value={value}
        onChange={onChange}
        options={waistbandKinds.map((kind) => ({
          kind,
          name: [kind, waistbandMaterial(kind)?.label].filter(Boolean).join(' · '),
          label: kind,
          diagram: <WaistbandDiagram kind={kind} />,
        }))}
      />
    </div>
  );
}

export function WaistbandFields({
  value,
  lengthMm,
  closed,
  measurements,
  garmentColor,
  onChange,
  onInvalid,
}: {
  value: Waistband;
  lengthMm: number;
  closed: boolean;
  measurements: Readonly<Record<string, number>>;
  garmentColor: string;
  onChange: (value: Waistband) => void;
  onInvalid?: FinishFieldValidation;
}) {
  const elastic = waistbandElastic(value.kind);
  const knitLength = knitWaistbandLength(value, lengthMm, measurements.waist);
  const position = value.position ?? 'waist';
  const positionMm = measurements[position];
  const hip = measurements.hip;
  const stock = waistbandStock(value, lengthMm, closed);
  const elasticMm = stock.workingMm;
  const joinMm = exposedWaistband(value.kind) ? stock.spliceMm : 20;
  const formatCm = (mm: number) => Number((mm / 10).toFixed(1)) + ' cm';
  const ratioFor = (stationMm: number, tightness: keyof typeof waistbandTightness) =>
    lengthMm / (stationMm * waistbandTightness[tightness]);

  function changePosition(next: (typeof waistbandStations)[number]) {
    const tightness = value.tightness;
    const nextMm = measurements[next];
    const ratio = tightness && nextMm ? ratioFor(nextMm, tightness) : value.ratio;
    if (ratio >= 1 && ratio <= 4) onChange({ ...value, position: next, ratio });
    else onChange({ ...value, position: next, tightness: undefined });
  }

  return (
    <div className='grid gap-3'>
      <label className='grid gap-1 text-micro'>
        Waistband style
        <Select
          aria-label='Waistband style'
          name='waistband-style'
          value={value.kind}
          placeholder='Waistband style'
          items={waistbandKinds.map((kind) => ({
            value: kind,
            label: (
              <span className='flex items-center gap-2'>
                <WaistbandDiagram kind={kind} compact />
                {kind}
              </span>
            ),
          }))}
          onValueChange={(kind) => onChange({ ...value, kind: kind as WaistbandKind })}
        />
      </label>
      <FinishMaterialField
        group='band'
        article={value.article}
        onChange={(choice) => onChange({ ...value, article: choice?.article })}
      />
      {elastic && (
        <>
          <div className='grid gap-1'>
            <Text component='p' size='micro'>
              Sits at
            </Text>
            <ViewSwitch
              label='Sits at'
              value={position}
              options={stations.map((station) => ({
                ...station,
                disabled: !measurements[station.value],
              }))}
              onChange={changePosition}
            />
          </div>
          <div className='grid gap-1'>
            <Text component='p' size='micro'>
              Tightness
            </Text>
            <ViewSwitch
              label='Tightness'
              value={value.tightness ?? 'manual'}
              options={
                [
                  ...Object.entries(waistbandTightness).map(([name, fraction]) => {
                    const tightness = name as keyof typeof waistbandTightness;
                    const ratio = positionMm ? ratioFor(positionMm, tightness) : 0;
                    return {
                      value: tightness,
                      label: name + ' ' + Math.round(fraction * 100) + '%',
                      disabled: ratio < 1 || ratio > 4,
                      hint: positionMm
                        ? 'Choose a length from one quarter to the full waist edge.'
                        : 'The selected form has no measurement here.',
                    };
                  }),
                  { value: 'manual', label: 'Manual' },
                ] as const
              }
              onChange={(tightness) => {
                if (tightness === 'manual') onChange({ ...value, tightness: undefined });
                else if (positionMm)
                  onChange({ ...value, tightness, ratio: ratioFor(positionMm, tightness) });
              }}
            />
          </div>
          <FinishNumberSetting
            key={position + ':' + (value.tightness ?? 'manual')}
            label='Elastic length (cm)'
            min={Number((lengthMm / 40).toFixed(3))}
            max={Number((lengthMm / 10).toFixed(3))}
            value={elasticMm / 10}
            readOnly={Boolean(value.tightness)}
            error={
              'Enter ' + (lengthMm / 40).toFixed(3) + '–' + (lengthMm / 10).toFixed(3) + ' cm.'
            }
            onChange={(centimetres) =>
              onChange({ ...value, ratio: Math.max(1, Math.min(4, lengthMm / (centimetres * 10))) })
            }
            onInvalid={(invalid) => onInvalid?.('elastic length', invalid)}
          />
          <dl className='grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-micro'>
            <dt>Elastic to cut</dt>
            <dd>
              {joinMm
                ? formatCm(elasticMm) +
                  ' + ' +
                  formatCm(joinMm) +
                  ' = ' +
                  formatCm(elasticMm + joinMm)
                : formatCm(elasticMm)}
            </dd>
            {positionMm && (
              <>
                <dt>Gathers on form</dt>
                <dd>
                  {(lengthMm / positionMm).toFixed(2)}× · {formatCm(positionMm)} circumference
                </dd>
              </>
            )}
            <dt>Pulls on?</dt>
            <dd>
              {closed && hip
                ? (lengthMm >= hip ? 'Yes' : 'No') +
                  ' · ' +
                  formatCm(lengthMm) +
                  ' opening / ' +
                  formatCm(hip) +
                  ' hip'
                : closed
                  ? 'Hip measurement unavailable'
                  : 'Open waist'}
            </dd>
          </dl>
          <label className='grid gap-1 text-micro'>
            Puckers · {value.puckers ?? 50}%
            <Input
              type='range'
              aria-label='Puckers'
              className='w-full'
              min={0}
              max={100}
              value={value.puckers ?? 50}
              onChange={(event) =>
                onChange({ ...value, puckers: event.currentTarget.valueAsNumber })
              }
            />
          </label>
        </>
      )}
      {knitLength !== undefined && (
        <FinishNumberSetting
          label='Cut length (cm)'
          value={knitLength / 10}
          min={1}
          error='Enter at least 1 cm.'
          onChange={(centimetres) => onChange({ ...value, knitCutMm: centimetres * 10 })}
          onInvalid={(invalid) => onInvalid?.('cut length', invalid)}
        />
      )}
      <FinishNumberSetting
        label='Width (mm)'
        value={value.widthMm}
        min={10}
        max={130}
        error='Enter 10–130 mm.'
        onChange={(widthMm) => onChange({ ...value, widthMm })}
        onInvalid={(invalid) => onInvalid?.('band width', invalid)}
      />
      {value.kind === 'Logo elastic' && (
        <div className='grid gap-2'>
          <div className='grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2'>
            <label className='grid gap-1 text-micro'>
              Logo text
              <Input
                value={value.logo?.text ?? ''}
                maxLength={32}
                onChange={(event: ChangeEvent<HTMLInputElement>) =>
                  onChange({
                    ...value,
                    logo: { ...value.logo, text: event.currentTarget.value },
                  })
                }
              />
            </label>
            <label className='grid gap-1 text-micro'>
              Logo colour
              <Input
                type='color'
                className={finishColourClass}
                value={waistbandLogoColor(value, value.fabricColor ?? garmentColor)}
                onChange={(event: ChangeEvent<HTMLInputElement>) =>
                  onChange({
                    ...value,
                    logo: { text: value.logo?.text ?? '', color: event.currentTarget.value },
                  })
                }
              />
            </label>
          </div>
          <div
            aria-hidden
            className='grid grid-cols-3 gap-3 overflow-hidden px-2 py-1 text-center'
            style={{
              backgroundColor: value.fabricColor ?? garmentColor,
              color: waistbandLogoColor(value, value.fabricColor ?? garmentColor),
            }}
          >
            {[0, 1, 2].map((repeat) => (
              <span
                key={repeat}
                className='truncate border-y border-current py-0.5 text-micro font-bold'
              >
                {value.logo?.text.trim() || <EmptyCell />}
              </span>
            ))}
          </div>
        </div>
      )}
      <div className='flex flex-wrap items-end gap-3'>
        <label className='grid gap-1 text-micro'>
          Band colour
          <Input
            type='color'
            className={finishColourClass}
            value={value.fabricColor ?? garmentColor}
            onChange={(event: ChangeEvent<HTMLInputElement>) =>
              onChange({ ...value, fabricColor: event.currentTarget.value })
            }
          />
        </label>
        {value.fabricColor && (
          <Button
            type='button'
            size='xs'
            variant='underline'
            onClick={() => onChange({ ...value, fabricColor: undefined })}
          >
            Match garment
          </Button>
        )}
        <label className='grid gap-1 text-micro'>
          Stitch colour
          <Input
            type='color'
            className={finishColourClass}
            value={value.color}
            onChange={(event: ChangeEvent<HTMLInputElement>) =>
              onChange({ ...value, color: event.currentTarget.value })
            }
          />
        </label>
      </div>
    </div>
  );
}
