import {
  MEASUREMENT_SURFACE_FIT_MAP_COLORS_V1,
  type MeasurementSurfaceFitMapKindV1,
} from 'components/managers/lekalo/vendor/components/shared/measurement-surface-fit-map-scale-v1';
import { useState } from 'react';
import { Select, Button, Close, Text } from 'ui';
import { useCadKeyboardHints } from './use-cad-keyboard-hints';

const limits = { strain: [10, 20, 40], pressure: [1, 5, 20, 100] } as const;

export function FitMapIcon() {
  return (
    <svg
      viewBox='0 0 20 20'
      width={16}
      height={16}
      fill='none'
      stroke='currentColor'
      strokeWidth={1.5}
      strokeLinecap='round'
      strokeLinejoin='round'
      aria-hidden
    >
      <path d='M4 13c1.7-5 4-5.8 6.2-3.5S14.5 13 16 7M4 17c2-3 3.8-3.5 5.7-2.2s3.7 2 6.3-1.8M4 8c2.2-3.2 4.5-3.8 6.5-2S14.7 7.5 16 3' />
    </svg>
  );
}

export function ShirtFitMapPanel({
  kind,
  limit,
  status,
  reading,
  onKind,
  onLimit,
  onClose,
}: {
  kind: MeasurementSurfaceFitMapKindV1;
  limit: number;
  status?: string;
  reading?: { value: number; piece?: string };
  onKind: (kind: MeasurementSurfaceFitMapKindV1) => void;
  onLimit: (limit: number) => void;
  onClose: () => void;
}) {
  const touch = !useCadKeyboardHints();
  const [expanded, setExpanded] = useState(false);
  const strain = kind === 'strain';
  const colors = MEASUREMENT_SURFACE_FIT_MAP_COLORS_V1[kind];
  const legend = strain
    ? [`≤${100 - limit}%`, '100%', `≥${100 + limit}%`]
    : ['0 kPa', `≥${limit} kPa`];
  return (
    <section
      id='lekalo-fit-map'
      aria-label='Fit map'
      className='cad-bottom-panel absolute top-23 right-2 z-20 grid max-h-[calc(100%-11rem)] w-52 max-w-[calc(100%-1rem)] gap-2 overflow-y-auto overscroll-contain border border-borderColor bg-bgColor p-2'
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
    >
      <header className='flex items-center justify-between gap-2'>
        {touch && !status ? (
          <Button
            type='button'
            size='xs'
            className='min-h-8 flex-1'
            variant={expanded ? 'main' : 'secondary'}
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded
              ? 'Hide scale'
              : strain
                ? `Scale · ${100 - limit}–${100 + limit}%`
                : `Scale · ${limit} kPa`}
          </Button>
        ) : (
          <Text component='h2' size='micro' className='font-semibold'>
            Fit map
          </Text>
        )}
        <Close
          type='button'
          className='cad-panel-close'
          aria-label='Close fit map'
          onClick={onClose}
        />
      </header>
      <div role='group' aria-label='Fit map type' className='grid grid-cols-2 gap-1'>
        {(['strain', 'pressure'] as const).map((next) => (
          <Button
            key={next}
            type='button'
            size='xs'
            variant={kind === next ? 'main' : 'secondary'}
            aria-pressed={kind === next}
            className='min-h-8'
            onClick={() => onKind(next)}
          >
            {next === 'strain' ? 'Strain' : 'Pressure'}
          </Button>
        ))}
      </div>
      {status ? (
        <Text component='p' size='micro' className='text-labelColor' role='status'>
          {status}
        </Text>
      ) : (
        <>
          {(!touch || expanded) && (
            <>
              <label className='flex items-center justify-between gap-2 text-micro'>
                Scale maximum
                <Select
                  native
                  value={limit}
                  onChange={(event) => onLimit(Number(event.currentTarget.value))}
                >
                  {limits[kind].map((value) => (
                    <option key={value} value={value}>
                      {strain ? `${100 + value}%` : `${value} kPa`}
                    </option>
                  ))}
                </Select>
              </label>
              <div className='grid gap-1'>
                <div
                  className='h-2 border border-hairline'
                  aria-hidden
                  style={{
                    backgroundImage: `linear-gradient(to right, ${colors.minimum}, ${strain ? colors.neutral + ', ' : ''}${colors.maximum})`,
                  }}
                />
                <div className='flex justify-between gap-1 text-micro tabular-nums'>
                  {legend.map((label) => (
                    <span key={label}>{label}</span>
                  ))}
                </div>
              </div>
              <Text component='p' size='micro' className='text-labelColor'>
                {strain
                  ? 'Maximum local stretch. Flat fabric is 100%.'
                  : 'Estimated contact pressure on the form.'}
              </Text>
            </>
          )}
          <Text
            component='p'
            size='micro'
            role='status'
            className='border-t border-hairline pt-1.5 tabular-nums [overflow-wrap:anywhere]'
          >
            {reading ? (
              <>
                <span className='mr-1.5'>{reading.piece ?? 'Selected point'}</span>
                <strong>
                  {strain
                    ? `${((1 + reading.value) * 100).toFixed(1)}%`
                    : `${(reading.value / 1000).toFixed(2)} kPa`}
                </strong>
              </>
            ) : (
              touch ? 'Tap the fabric.' : 'Pick a point on the garment.'
            )}
          </Text>
        </>
      )}
    </section>
  );
}
