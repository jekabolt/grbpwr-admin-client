import {
  finishColourClass,
  FinishNumberSetting,
  type FinishFieldValidation,
} from './finish-number-setting';
import { FinishToolHint, FinishToolMenuAction, FinishToolPicker } from './finish-tool-picker';
import { FinishMaterialField } from './catalog-picker';
import { Button, Input, Select, Text } from 'ui';
import {
  finishingThreadTex,
  maxStitchOffsetMm,
  maxStitchRows,
  minStitchOffsetMm,
  stitchRowsTooWide,
  stitchRowsWidthError,
  quiltPatterns,
  stitchStyles,
  type StitchSettings,
} from './stitch-finish';

export const finishStitchModes = [
  ['topstitch', 'Topstitch', 'T'],
  ['stitch-line', 'Stitch line', 'L'],
  ['bartack', 'Bartack', 'B'],
  ['quilting', 'Quilting', 'U'],
] as const;
export type FinishStitchMode = (typeof finishStitchModes)[number][0];

export function StitchFinishIcon({ mode }: { mode: FinishStitchMode }) {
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
      {mode === 'topstitch' ? (
        <path d='M2 12h16M3 8h1m3 0h1m3 0h1m3 0h1' />
      ) : mode === 'stitch-line' ? (
        <path d='m3 14 4-5 5 2 5-6' strokeDasharray='2 2' />
      ) : mode === 'bartack' ? (
        <path d='M3 15V5h14v10zM6 7l2 6 2-6 2 6 2-6' />
      ) : (
        <path d='m10 2 8 8-8 8-8-8zm-4 4 8 8m0-8-8 8' />
      )}
    </svg>
  );
}

export function FinishStitchMenu({
  mode,
  settings,
  onMode,
  onChange,
  onLibrary,
  hint,
  onInvalid,
}: {
  mode: FinishStitchMode;
  settings: StitchSettings;
  onMode: (mode: FinishStitchMode) => void;
  onChange: (value: StitchSettings) => void;
  onLibrary: () => void;
  hint: string;
  onInvalid?: FinishFieldValidation;
}) {
  return (
    <div className='grid gap-2'>
      <FinishToolPicker
        label='Stitch tools'
        columns={2}
        value={mode}
        onChange={onMode}
        options={finishStitchModes.map(([value, label, keycap]) => ({
          value,
          label,
          keycap,
          icon: <StitchFinishIcon mode={value} />,
        }))}
      />
      <StitchSettingsFields
        mode={mode}
        settings={settings}
        onChange={onChange}
        compact
        onLibrary={onLibrary}
        hint={hint}
        onInvalid={onInvalid}
      />
    </div>
  );
}

export function StitchSettingsFields({
  mode,
  settings,
  onChange,
  compact = false,
  showRows = true,
  onLibrary,
  catalogCards = false,
  hint,
  onInvalid,
}: {
  mode: FinishStitchMode;
  settings: StitchSettings;
  onChange: (value: StitchSettings) => void;
  compact?: boolean;
  showRows?: boolean;
  onLibrary?: () => void;
  catalogCards?: boolean;
  hint?: string;
  onInvalid?: FinishFieldValidation;
}) {
  return (
    <div
      className={'grid gap-2' + (compact ? ' border-t border-hairline pt-2' : '')}
      aria-label='Stitch settings'
    >
      {mode === 'topstitch' && showRows && (
        <>
          <label className='grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 text-micro'>
            Technique
            <Select
              name='topstitch-technique'
              aria-label='Technique'
              value={
                settings.finish.technique === 'Edgestitch' ||
                settings.finish.technique === 'Understitch'
                  ? settings.finish.technique
                  : 'Topstitch'
              }
              items={(['Topstitch', 'Edgestitch', 'Understitch'] as const).map((technique) => ({
                value: technique,
                label: <span className='normal-case'>{technique}</span>,
              }))}
              onValueChange={(technique) => {
                if (
                  technique !== 'Topstitch' &&
                  technique !== 'Edgestitch' &&
                  technique !== 'Understitch'
                )
                  return;
                onChange({
                  ...settings,
                  offsetMm: technique === 'Edgestitch' ? 1.5 : technique === 'Understitch' ? 3 : 6,
                  finish: { ...settings.finish, technique },
                });
              }}
            />
          </label>
          <div className='grid grid-cols-3 gap-2'>
            <FinishNumberSetting
              label='Rows'
              value={settings.rows}
              min={1}
              max={maxStitchRows}
              integer
              error={'Enter a whole number from 1 to ' + maxStitchRows + '.'}
              onChange={(rows) => onChange({ ...settings, rows })}
              onInvalid={(invalid) => onInvalid?.('rows', invalid)}
            />
            <FinishNumberSetting
              key={settings.finish.technique}
              label='Offset (mm)'
              value={settings.offsetMm}
              min={minStitchOffsetMm}
              max={maxStitchOffsetMm}
              error='Enter 0.5–130 mm.'
              onChange={(offsetMm) => onChange({ ...settings, offsetMm })}
              onInvalid={(invalid) => onInvalid?.('offsetMm', invalid)}
            />
            {settings.rows > 1 && (
              <FinishNumberSetting
                key={'spacing:' + settings.finish.technique}
                label='Spacing (mm)'
                value={settings.spacingMm ?? settings.offsetMm}
                min={minStitchOffsetMm}
                max={maxStitchOffsetMm}
                error='Enter 0.5–130 mm.'
                onChange={(spacingMm) => onChange({ ...settings, spacingMm })}
                onInvalid={(invalid) => onInvalid?.('spacingMm', invalid)}
              />
            )}
          </div>
          {stitchRowsTooWide(settings) && (
            <Text component='p' role='alert' variant='errorLabel'>
              {stitchRowsWidthError}
            </Text>
          )}
        </>
      )}
      {mode === 'bartack' && (
        <>
          <FinishNumberSetting
            label='Bartack length (mm)'
            value={settings.bartackLength}
            min={3}
            max={50}
            error='Enter 3–50 mm.'
            onChange={(bartackLength) => onChange({ ...settings, bartackLength })}
            onInvalid={(invalid) => onInvalid?.('bartackLength', invalid)}
          />
          <FinishNumberSetting
            label='Angle from crossgrain (°)'
            value={settings.bartackAngle}
            min={-360}
            max={360}
            error='Enter −360° to 360°.'
            onChange={(bartackAngle) => onChange({ ...settings, bartackAngle })}
            onInvalid={(invalid) => onInvalid?.('bartackAngle', invalid)}
          />
        </>
      )}
      {mode === 'quilting' && (
        <>
          <Select
            name='quilt-pattern'
            aria-label='Quilt pattern'
            placeholder='Quilt pattern'
            value={settings.quilt.pattern}
            items={quiltPatterns.map((value) => ({ value, label: value }))}
            onValueChange={(pattern) =>
              onChange({
                ...settings,
                quilt: {
                  ...settings.quilt,
                  pattern: pattern as StitchSettings['quilt']['pattern'],
                },
              })
            }
          />
          {(
            [
              ['spacingMm', 'Spacing (mm)', 20, 150],
              ['paddingMm', 'Padding (mm)', 2, 30],
            ] as const
          ).map(([field, label, min, max]) => (
            <FinishNumberSetting
              key={field}
              label={label}
              value={settings.quilt[field]}
              min={min}
              max={max}
              error={'Enter ' + min + '–' + max + ' mm.'}
              onChange={(number) =>
                onChange({
                  ...settings,
                  quilt: { ...settings.quilt, [field]: number },
                })
              }
              onInvalid={(invalid) => onInvalid?.(field, invalid)}
            />
          ))}
        </>
      )}
      {!compact && !catalogCards && (
        <FinishMaterialField
          group='thread'
          article={settings.finish.article}
          label='Thread article'
          onChange={(choice) =>
            onChange({
              ...settings,
              finish: {
                ...settings.finish,
                article: choice?.article,
                color: choice?.color ?? settings.finish.color,
              },
            })
          }
        />
      )}
      {compact && hint && <FinishToolHint>{hint}</FinishToolHint>}
      {compact && onLibrary ? (
        <FinishToolMenuAction onClick={onLibrary}>Thread & stitch settings</FinishToolMenuAction>
      ) : (
        <>
          {!catalogCards && (
            <>
              <label className='grid gap-1 text-micro'>
                Thread weight
                <Select
                  name='stitch-thread'
                  aria-label='Thread weight'
                  placeholder='Thread weight'
                  value={String(settings.finish.tex)}
                  items={finishingThreadTex}
                  onValueChange={(value) =>
                    onChange({ ...settings, finish: { ...settings.finish, tex: Number(value) } })
                  }
                />
              </label>
              <label className='grid gap-1 text-micro'>
                Stitch
                <Select
                  name='stitch-style'
                  aria-label='Stitch'
                  placeholder='Stitch'
                  value={settings.finish.style}
                  items={stitchStyles.map((value) => ({ value, label: value }))}
                  onValueChange={(style) =>
                    onChange({
                      ...settings,
                      finish: {
                        ...settings.finish,
                        style: style as StitchSettings['finish']['style'],
                      },
                    })
                  }
                />
              </label>
            </>
          )}
          <div className='grid grid-cols-2 gap-2'>
            <FinishNumberSetting
              label='Stitch length (mm)'
              value={settings.stitchMm}
              min={1}
              max={10}
              error='Enter 1–10 mm.'
              onChange={(stitchMm) => onChange({ ...settings, stitchMm })}
              onInvalid={(invalid) => onInvalid?.('stitchMm', invalid)}
            />
            <label className='grid gap-1 text-micro'>
              Thread colour
              <Input
                type='color'
                className={finishColourClass}
                value={settings.finish.color}
                onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                  onChange({
                    ...settings,
                    finish: { ...settings.finish, color: event.target.value },
                  })
                }
              />
            </label>
          </div>
        </>
      )}
    </div>
  );
}

export function StitchLengthNotice({
  limit,
  reach,
  onMove,
}: {
  limit: number;
  reach: number;
  onMove: () => void;
}) {
  return (
    <div className='flex items-center gap-2 text-micro'>
      <Text component='span'>
        {reach.toFixed(1)} mm from seam · {limit.toFixed(1)} mm allowance
      </Text>
      <Button size='xs' type='button' variant='underline' onClick={onMove}>
        Move rows in
      </Button>
    </div>
  );
}
