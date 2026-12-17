import { FinishMaterialField } from './catalog-picker';
import { useId, useState } from 'react';
import { LINE, LINE_HAIRLINE, Select, Text } from 'ui';
import { ConfirmationModal } from 'components/managers/lekalo/vendor/ui/components/confirmation-modal';
import { seamFinishKind, seamFinishPresets, type SeamFinish } from './seam-finish';
import { FinishOptionGrid } from './finish-option-grid';
import { FinishCategoryTabs } from './finish-category-tabs';
import {
  SeamIcon,
  type SeamKind as DesignSeamKind,
} from 'components/managers/lekalo/vendor/components/managers/tech-card/components/design/seam-icons';

export function SeamFinishIcon() {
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
      <path d='M6 3H3v14h3m8-14h3v14h-3M10 3v2m0 3v2m0 3v2m0 2v1' />
    </svg>
  );
}

type SeamKind = SeamFinish['kind'];
const diagrams: Partial<
  Record<
    SeamKind,
    {
      label: string;
      cloth: readonly [string, string];
      stitches: string;
      overedge?: string;
    }
  >
> = {
  'butted-zigzag': {
    label: 'Butted zigzag',
    cloth: ['M6 22h34', 'M82 22H48'],
    stitches: 'M30 22l6-6 8 12 8-12 6 6',
  },
  'plain-open': {
    label: 'Plain · open',
    cloth: ['M6 22h33q3 0 3-3v-4q0-2-2-2H23', 'M82 22H49q-3 0-3-3v-4q0-2 2-2h17'],
    stitches: 'M40 17h8',
  },
  'plain-to-one-side': {
    label: 'Plain · to side',
    cloth: ['M6 22h32q3 0 3-3v-4q0-2 3-2h21', 'M82 22H47q-3 0-3-3v-2q0-1 2-1h19'],
    stitches: 'M39 17h8',
  },
  welt: {
    label: 'Welt',
    cloth: ['M6 22h33q3 0 3-3v-7q0-3 3-3h19', 'M82 19H48q-3 0-3-3v-3h8'],
    stitches: 'M39 14h9m11-7v15',
  },
  'double-welt': {
    label: 'Double welt',
    cloth: ['M6 22h29q6 0 6-5v-6h22', 'M82 22H54q-6 0-6-5v-3H29'],
    stitches: 'M33 11v14m22-16v16',
  },
  'safety-four': {
    label: 'Safety · 4 threads',
    cloth: ['M6 23h28q4 0 4-4V8', 'M82 23H48q-5 0-5-4V8'],
    stitches: 'M35 18h11',
    overedge: 'M35 13q-4-8 5-8t6 8',
  },
};

const designKinds: Partial<Record<SeamKind, DesignSeamKind>> = {
  'plain-open-overlocked': 'sm_plain_open',
  french: 'sm_french',
  'flat-felled': 'sm_flat_felled',
  'mock-felled': 'sm_mock_felled',
  lapped: 'sm_lapped',
  overlocked: 'sm_plain_overlock',
  'safety-five': 'sm_safety',
  piped: 'sm_piping',
  'hong-kong': 'sm_hong_kong',
  bound: 'sm_bound',
  taped: 'sm_taped',
  bonded: 'sm_bonded',
  flatlock: 'sm_flatlock',
};
const labels: Partial<Record<SeamKind, string>> = {
  french: 'French',
  'flat-felled': 'Flat-felled',
  'mock-felled': 'Mock-felled',
  lapped: 'Lapped',
  piped: 'Piped',
  overlocked: 'Overlocked',
  'safety-five': 'Safety · 5 threads',
  'plain-open-overlocked': 'Open + overlock',
  'hong-kong': 'Hong Kong',
  bound: 'Bound',
  taped: 'Taped',
  bonded: 'Bonded',
};
const boundAndSealed: readonly SeamKind[] = ['hong-kong', 'bound', 'taped', 'bonded'];
const overedgeAndFlat: readonly SeamKind[] = [
  'plain-open-overlocked',
  'overlocked',
  'safety-four',
  'safety-five',
  'flatlock',
  'butted-zigzag',
];

function SectionDiagram({ kind }: { kind: SeamKind }) {
  const design = designKinds[kind];
  if (design)
    return <SeamIcon kind={design} band linework size={61} className='h-8 w-[66px] max-w-full' />;
  const diagram = diagrams[kind];
  if (!diagram) return null;
  const { cloth, stitches, overedge } = diagram;
  return (
    <svg
      viewBox='0 0 88 34'
      aria-hidden
      className='h-8 w-[66px] max-w-full'
      fill='none'
      strokeLinecap='round'
      strokeLinejoin='round'
    >
      <path
        d={cloth[0]}
        stroke='var(--color-textColor)'
        strokeWidth={LINE_HAIRLINE}
        vectorEffect={LINE.vectorEffect}
      />
      <path
        d={cloth[1]}
        stroke='var(--color-labelColor)'
        strokeWidth={LINE_HAIRLINE}
        vectorEffect={LINE.vectorEffect}
      />
      {overedge && (
        <path
          d={overedge}
          stroke='currentColor'
          strokeWidth={LINE_HAIRLINE}
          vectorEffect={LINE.vectorEffect}
        />
      )}
      <path
        d={stitches}
        stroke='currentColor'
        strokeWidth={LINE_HAIRLINE}
        vectorEffect={LINE.vectorEffect}
        strokeDasharray='2 2'
      />
    </svg>
  );
}

const seamOptions = seamFinishKind.options.map((kind) => ({
  kind,
  name: seamFinishPresets[kind].label,
  label: labels[kind] ?? diagrams[kind]?.label ?? seamFinishPresets[kind].label,
  diagram: <SectionDiagram kind={kind} />,
}));
const seamGroups = ['Construction', 'Bound & sealed', 'Overedge & flat'] as const;
type SeamGroup = (typeof seamGroups)[number];
function groupOf(kind: SeamKind): SeamGroup {
  if (boundAndSealed.includes(kind)) return 'Bound & sealed';
  if (overedgeAndFlat.includes(kind)) return 'Overedge & flat';
  return 'Construction';
}

export function SeamFinishLibrary({
  value,
  target,
  onChange,
  onClose,
  onDone,
}: {
  target?: string;
  value: SeamFinish;
  onChange: (value: SeamFinish) => void;
  onClose: () => void;
  onDone: () => void;
}) {
  return (
    <ConfirmationModal
      open
      title='Seam finish'
      lowercase
      sheet
      onCancel={onClose}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      confirmLabel='Apply seam finish'
      onConfirm={onDone}
    >
      {target && (
        <Text component='p' size='micro' className='mb-3'>
          {target}
        </Text>
      )}
      <SeamFinishFields value={value} onChange={onChange} />
    </ConfirmationModal>
  );
}

export function SeamFinishFields({
  value,
  onChange,
}: {
  value: SeamFinish;
  onChange: (choice: SeamFinish) => void;
}) {
  const active = seamFinishPresets[value.kind];
  const radioName = useId();
  const [browsing, setBrowsing] = useState<SeamGroup>();
  const selectedGroup = groupOf(value.kind);
  const group = browsing ?? selectedGroup;
  const options = seamOptions.filter(({ kind }) => groupOf(kind) === group);
  const pick = (kind: SeamKind) => {
    setBrowsing(undefined);
    onChange({
      ...value,
      kind,
      allowances: seamFinishPresets[kind].allowances ? value.allowances : 'keep',
    });
  };
  return (
    <div className='grid gap-3'>
      <FinishCategoryTabs
        label='Seam group'
        categories={seamGroups}
        value={group}
        onChange={setBrowsing}
      >
        <div role='radiogroup' aria-label='Seam type'>
          <FinishOptionGrid name={radioName} options={options} value={value.kind} onChange={pick} />
        </div>
      </FinishCategoryTabs>
      {group !== selectedGroup && (
        <Text component='p' role='status' size='micro'>
          Selected · {active.label}
        </Text>
      )}
      <FinishMaterialField
        group='seam'
        article={value.article}
        onChange={(choice) => onChange({ ...value, article: choice?.article })}
      />
      {active.allowances ? (
        <>
          <label className='grid gap-1 text-micro'>
            Allowances
            <Select
              name='seam-allowance-policy'
              aria-label='Seam allowance policy'
              value={value.allowances}
              items={[
                { value: 'preset', label: 'Use the seam type allowance' },
                { value: 'keep', label: 'Keep existing allowances' },
              ]}
              onValueChange={(allowances) => {
                if (allowances === 'preset' || allowances === 'keep')
                  onChange({ ...value, allowances });
              }}
            />
          </label>
          {value.allowances === 'preset' && (
            <Text component='p' size='micro'>
              {active.allowances[0]} mm on side A · {active.allowances[1]} mm on side B
            </Text>
          )}
        </>
      ) : (
        <Text component='p' size='micro'>
          Existing cut allowances are kept.
        </Text>
      )}
    </div>
  );
}
