import { useId, useState } from 'react';
import { FinishOptionGrid } from './finish-option-grid';
import { FinishCategoryTabs } from './finish-category-tabs';
import {
  finishColourClass,
  FinishNumberSetting,
  type FinishFieldValidation,
} from './finish-number-setting';
import { FinishToolHint, FinishToolMenuAction, FinishToolPicker } from './finish-tool-picker';
import { FinishMaterialField } from './catalog-picker';
import type { FinishMaterial } from './finish-material';
import { Button, Input, Text } from 'ui';
import { fuseWeights, tapeCatalog, type FuseWeight, type TapeKind } from './reinforcement';

export function ReinforcementIcon({
  mode = 'interfacing',
}: {
  mode?: 'interfacing' | 'tape' | 'boning';
}) {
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
      {mode === 'interfacing' ? (
        <path d='M4 3.5h12v13H4zM4 11l7.5-7.5M5 16.5l11-11M11 16.5l5-5' />
      ) : mode === 'tape' ? (
        <path d='M3 9c5-5 8 5 14 0m-14 3c5-5 8 5 14 0' />
      ) : (
        <path d='M5 15 13 3l2 1.5L7 17zM3 16l2 1m10-15 2 1' />
      )}
    </svg>
  );
}
export type ReinforcementSettings = {
  articles?: Partial<Record<ReinforcementMode, FinishMaterial>>;
  weight: FuseWeight;
  bandMm: number;
  tape: TapeKind;
  tapeMm: number;
  channelMm: number;
  color: string;
};
export const initialReinforcement: ReinforcementSettings = {
  weight: 'Medium',
  bandMm: 30,
  tape: 'Stay tape',
  tapeMm: 10,
  channelMm: 6,
  color: '#9b7b68',
};
export type ReinforcementMode = 'interfacing' | 'tape' | 'boning';
export function reinforcementWidthRange(mode: ReinforcementMode) {
  return mode === 'boning'
    ? { min: 4, max: 12, error: 'Enter 4–12 mm.' }
    : { min: 2, max: 100, error: 'Enter 2–100 mm.' };
}

const reinforcementTools = [
  ['interfacing', 'Interfacing', 'I'],
  ['tape', 'Tape', 'Y'],
  ['boning', 'Boning', 'K'],
] as const;
const tapeGroups = ['Stabilizers', 'Bindings', 'Elastic & cords', 'Decorative'] as const;
type TapeGroup = (typeof tapeGroups)[number];
const tapeGroup: Record<TapeKind, TapeGroup> = {
  'Stay tape': 'Stabilizers',
  'Twill tape': 'Stabilizers',
  'Hook-and-loop tape': 'Stabilizers',
  'Clear elastic': 'Elastic & cords',
  Elastic: 'Elastic & cords',
  Drawcord: 'Elastic & cords',
  'Hanger loop': 'Elastic & cords',
  Casing: 'Elastic & cords',
  'Bias binding': 'Bindings',
  'Piping cord': 'Bindings',
  'Single-fold bias tape': 'Bindings',
  'Double-fold bias tape': 'Bindings',
  'Fold-over elastic': 'Bindings',
  Lace: 'Decorative',
  Ribbon: 'Decorative',
  'Ric-rac': 'Decorative',
  Fringe: 'Decorative',
};
const tapeLines: Record<TapeKind, string> = {
  'Stay tape': 'M5 8h38v10H5Zm3 3h32m-32 4h32',
  'Twill tape': 'M5 8h38v10H5Zm3 3 3 4 3-4 3 4 3-4 3 4 3-4 3 4 3-4 3 4 3-4',
  'Hook-and-loop tape': 'M5 7h38v12H5Zm4 7q0-5 4-5v2m4 3q0-5 4-5v2m4 3q0-5 4-5v2m4 3q0-5 4-5v2',
  'Clear elastic': 'M7 10h34v6H7Z M9 13h30',
  Elastic: 'M6 9h36v8H6Zm8 4h20m-16-3-4 3 4 3m12-6 4 3-4 3',
  Drawcord: 'M6 16q10-12 21-4t15-2M6 13q10-12 21-4t15-2',
  'Hanger loop': 'M13 18v-6a11 8 0 0 1 22 0v6m-19 0v-6a8 5 0 0 1 16 0v6',
  Casing: 'M5 18h35q5 0 5-5t-5-5H22m10 5h9',
  'Bias binding': 'M5 15h34q5 0 5-4T39 7H24M5 18h34',
  'Piping cord': 'M5 16h27a5 5 0 1 0-5-5H5m2 2h22',
  'Single-fold bias tape': 'M7 16h34v-6H32m-25 6v-6',
  'Double-fold bias tape': 'M7 12h33q3 0 3 3t-3 3H7v-4h13m19 2H27',
  'Fold-over elastic': 'M5 10h38v8H5ZM5 14h38m-31-2v4m24-4v4',
  Lace: 'M5 8h38M5 14h38M5 14q4 12 8 0 4 12 8 0 4 12 8 0 4 12 8 0 3 8 6 0',
  Ribbon: 'M5 8h38l-4 5 4 5H5l4-5Z',
  'Ric-rac': 'M5 13q4-8 9 0t9 0 9 0 9 0M5 16q4-8 9 0t9 0 9 0 9 0',
  Fringe: 'M5 7h38v5H5Zm4 5v8m5-8v6m5-6v8m5-8v6m5-6v8m5-8v6m5-6v8',
};

function TapeDiagram({ kind, compact }: { kind: TapeKind; compact?: boolean }) {
  return (
    <svg
      viewBox='0 0 48 26'
      className={compact ? 'h-5 w-8' : 'h-8 w-14'}
      aria-hidden
      data-tape-diagram={kind}
      fill='none'
      stroke='currentColor'
      strokeLinecap='round'
      strokeLinejoin='round'
    >
      <path d={tapeLines[kind]} strokeWidth={1} vectorEffect='non-scaling-stroke' />
    </svg>
  );
}

const tapeOptions = tapeCatalog.map((kind) => ({
  kind,
  name: kind,
  label: kind,
  diagram: <TapeDiagram kind={kind} />,
}));
const reinforcementOptions = reinforcementTools.map(([kind, label]) => ({
  kind,
  name: label,
  label,
  diagram: <ReinforcementIcon mode={kind} />,
}));

export function ReinforcementCatalog({
  mode,
  value,
  onMode,
  onChange,
  onInvalid,
}: {
  mode: ReinforcementMode;
  value: ReinforcementSettings;
  onMode: (mode: ReinforcementMode) => void;
  onChange: (value: ReinforcementSettings) => void;
  onInvalid?: FinishFieldValidation;
}) {
  const id = useId();
  const [browsing, setBrowsing] = useState<TapeGroup>();
  const group = browsing ?? tapeGroup[value.tape];
  return (
    <div className='grid gap-3'>
      <div role='radiogroup' aria-label='Reinforcement type'>
        <FinishOptionGrid name={id} options={reinforcementOptions} value={mode} onChange={onMode} />
      </div>
      {mode === 'tape' && (
        <>
          <FinishCategoryTabs
            categories={tapeGroups}
            value={group}
            onChange={setBrowsing}
            label='Tape group'
          >
            <div role='radiogroup' aria-label='Tape type'>
              <FinishOptionGrid
                name={id + '-tape'}
                options={tapeOptions.filter(({ kind }) => tapeGroup[kind] === group)}
                value={value.tape}
                onChange={(tape) => {
                  setBrowsing(undefined);
                  onChange({ ...value, tape });
                }}
              />
            </div>
          </FinishCategoryTabs>
          {browsing && browsing !== tapeGroup[value.tape] && (
            <p role='status' className='text-micro text-labelColor'>
              Selected · {value.tape}
            </p>
          )}
        </>
      )}
      <ReinforcementFields mode={mode} value={value} onChange={onChange} onInvalid={onInvalid} />
    </div>
  );
}

export function ReinforcementMenu({
  mode,
  value,
  onMode,
  onChange,
  onLibrary,
  hint,
  onInvalid,
}: {
  mode: ReinforcementMode;
  value: ReinforcementSettings;
  onMode: (mode: ReinforcementMode) => void;
  onChange: (value: ReinforcementSettings) => void;
  onLibrary: () => void;
  hint: string;
  onInvalid?: FinishFieldValidation;
}) {
  return (
    <div className='grid gap-2'>
      <FinishToolPicker
        label='Reinforcement tools'
        value={mode}
        onChange={onMode}
        options={reinforcementTools.map(([value, label, keycap]) => ({
          value,
          label,
          keycap,
          icon: <ReinforcementIcon mode={value} />,
        }))}
      />
      <div className='border-t border-hairline pt-2'>
        {mode === 'tape' && (
          <div className='mb-2 flex items-center gap-2 text-control'>
            <TapeDiagram kind={value.tape} compact />
            {value.tape}
          </div>
        )}
        <ReinforcementFields
          mode={mode}
          value={value}
          onChange={onChange}
          compact
          onInvalid={onInvalid}
        />
      </div>
      <FinishToolHint>{hint}</FinishToolHint>
      <FinishToolMenuAction onClick={onLibrary}>
        {mode === 'tape' ? 'Choose tape & material' : 'Materials & reinforcement settings'}
      </FinishToolMenuAction>
    </div>
  );
}

export function ReinforcementFields({
  mode,
  value,
  onChange,
  compact = false,
  onInvalid,
}: {
  mode: ReinforcementMode;
  value: ReinforcementSettings;
  onChange: (value: ReinforcementSettings) => void;
  compact?: boolean;
  onInvalid?: FinishFieldValidation;
}) {
  const name =
    mode === 'interfacing' ? 'Band width' : mode === 'tape' ? 'Tape width' : 'Channel width';
  const field = mode === 'interfacing' ? 'bandMm' : mode === 'tape' ? 'tapeMm' : 'channelMm';
  return (
    <div className='grid gap-2'>
      {mode === 'interfacing' && (
        <div role='group' aria-label='Interfacing weight' className='flex gap-1'>
          {fuseWeights.map((weight) => (
            <Button
              key={weight}
              type='button'
              size='xs'
              variant={weight === value.weight ? 'main' : 'secondary'}
              aria-pressed={weight === value.weight}
              onClick={() => onChange({ ...value, weight })}
            >
              {weight}
            </Button>
          ))}
        </div>
      )}
      {mode === 'tape' && !compact && (
        <label className='grid gap-1 text-micro'>
          Tape colour
          <Input
            type='color'
            className={finishColourClass}
            value={value.color}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
              onChange({ ...value, color: event.target.value })
            }
          />
        </label>
      )}
      {!compact && (
        <FinishMaterialField
          group={mode}
          article={value.articles?.[mode]}
          onChange={(choice) =>
            onChange({
              ...value,
              articles: { ...value.articles, [mode]: choice?.article },
              color: mode === 'tape' ? choice?.color ?? value.color : value.color,
            })
          }
        />
      )}
      <FinishNumberSetting
        key={field}
        label={name + ' (mm)'}
        value={value[field]}
        {...reinforcementWidthRange(mode)}
        onChange={(width) => onChange({ ...value, [field]: width })}
        onInvalid={(invalid) => onInvalid?.(field, invalid)}
      />
      {!compact && (
        <Text component='p' size='micro'>
          {mode === 'interfacing'
            ? 'Pick a piece or drag along an edge.'
            : mode === 'tape'
              ? 'Tap an edge or drag a span.'
              : 'Draw inside a piece, then select Finish line.'}
        </Text>
      )}
    </div>
  );
}
