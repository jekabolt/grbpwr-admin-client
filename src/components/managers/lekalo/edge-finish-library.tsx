import { FinishMaterialField } from './catalog-picker';
import type { FinishMaterial } from './finish-material';
import { useId, useState } from 'react';
import { Button, LINE, LINE_HAIRLINE, Text, ToggleSwitch } from 'ui';
import { ConfirmationModal } from 'components/managers/lekalo/vendor/ui/components/confirmation-modal';
import { edgeFinishCatalog, edgeFinishKind, type ShirtEdgeFinish } from './edge-finishing';
import { projectEdgeTreatments } from './edge-treatment-geometry';
import { FinishOptionGrid } from './finish-option-grid';
import { FinishCategoryTabs } from './finish-category-tabs';
import { FinishNumberSetting } from './finish-number-setting';
import {
  SeamIcon,
  type SeamKind as DesignSeamKind,
} from 'components/managers/lekalo/vendor/components/managers/tech-card/components/design/seam-icons';

type EdgeKind = ShirtEdgeFinish['kind'];
type EdgeGroup = 'Hems' | 'Edge finishes' | 'Bindings & bands' | 'Casings' | 'Pattern';
const bandKinds = ['Rib band', 'Self-fabric band'] as const;
type BandKind = (typeof bandKinds)[number];
export type EdgeFinishChoice =
  | Omit<ShirtEdgeFinish, 'from' | 'to'>
  | { kind: BandKind; article?: FinishMaterial };

export function isBandFinish(
  choice: EdgeFinishChoice,
): choice is { kind: BandKind; article?: FinishMaterial } {
  return choice.kind === 'Rib band' || choice.kind === 'Self-fabric band';
}

export function edgeChoiceLabel(choice: EdgeFinishChoice) {
  return isBandFinish(choice) ? choice.kind : edgeFinishCatalog[choice.kind].label;
}

function categoryOf(kind: EdgeKind): EdgeGroup {
  const group = edgeFinishCatalog[kind].group;
  if (group !== 'Bindings and casings') return group;
  return kind === 'elastic-casing' || kind === 'drawcord-casing' || kind === 'elastic-drawcord'
    ? 'Casings'
    : 'Bindings & bands';
}

const designKinds: Partial<Record<EdgeKind, DesignSeamKind>> = {
  raw: 'sm_hem_raw',
  'double-hem': 'sm_hem_turned',
  'blind-hem': 'sm_hem_blind',
  'rolled-hem': 'sm_hem_rolled',
  'coverstitched-hem': 'sm_hem_cover',
  'bias-double': 'sm_hem_bound',
  'overlock-three': 'sm_edge_overlocked',
  'faced-edge': 'sm_hem_faced',
  'piped-edge': 'sm_piping',
  'lettuce-edge': 'sm_hem_lettuce',
  'elastic-casing': 'sm_casing_elastic',
  'drawcord-casing': 'sm_casing_drawcord',
};

const bandIcons: Record<BandKind, DesignSeamKind> = {
  'Rib band': 'sm_rib_band',
  'Self-fabric band': 'sm_self_band',
};

const swatch = [
  { x: 4, y: 8 },
  { x: 65, y: 8 },
  { x: 65, y: 21 },
  { x: 4, y: 21 },
];
const swatchGeometry = new Map<EdgeKind, ReturnType<typeof projectEdgeTreatments>>(
  (['pinked', 'zigzag', 'overlock-two', 'overlock-three', 'overlock-four'] as const).map((kind) => [
    kind,
    projectEdgeTreatments(
      [
        {
          a: swatch[0]!,
          b: swatch[1]!,
          unit: { x: 1, y: 0 },
          finish: { from: 'start', to: 'end', kind, widthMm: 0 },
        },
      ],
      swatch,
      1,
    ),
  ]),
);
const svgPoints = (points: readonly { x: number; y: number }[]) =>
  points.map(({ x, y }) => x + ',' + (y + 3)).join(' ');

const views: Record<
  EdgeKind,
  {
    label: string;
    fold?: string;
    detail?: string;
    stitches?: string;
  }
> = {
  allowance: { label: 'Edge allowance', detail: 'M8 13h54' },
  'single-hem': { label: 'Single turn', fold: 'M5 22h54q5 0 5-4v-3H33', stitches: 'M43 13v12' },
  'double-hem': {
    label: 'Double turn',
    fold: 'M5 24h54q5 0 5-4v-6H32q-3 0-3 3v2h23',
    stitches: 'M37 12v15',
  },
  'blind-hem': {
    label: 'Blind hem',
    fold: 'M5 22h54q5 0 5-4v-3H24',
    stitches: 'M25 14l4 4 4-4 4 4 4-4',
  },
  'rolled-hem': {
    label: 'Rolled hem',
    fold: 'M5 21h49q8 0 8-7a5 5 0 0 0-10 0q0 3 4 3',
    stitches: 'M51 12q-1 8 7 11',
  },
  'coverstitched-hem': {
    label: 'Coverstitch',
    fold: 'M5 22h54q5 0 5-4v-3H32',
    stitches: 'M43 12v13m8-13v13',
  },
  'narrow-hem': {
    label: 'Narrow hem',
    fold: 'M5 23h54q5 0 5-4v-5H44v4h12',
    stitches: 'M50 12v14',
  },
  'baby-hem': {
    label: 'Baby hem',
    fold: 'M5 23h54q5 0 5-5v-3H50v4h7',
    stitches: 'M55 12v14',
  },
  'curved-hem': {
    label: 'Curved hem',
    fold: 'M5 13q29 21 59 0m-53 0q23 14 47 0',
    stitches: 'M11 17q24 15 48 0',
  },
  'denim-hem': {
    label: 'Denim chainstitch',
    fold: 'M5 24h54q5 0 5-4v-6H34v5h19',
    stitches: 'M40 11v17m-4 1q4-5 8 0m-6 0q4-5 8 0',
  },
  'wide-coverstitch': {
    label: 'Wide coverstitch',
    fold: 'M5 22h54q5 0 5-4v-3H25',
    stitches: 'M36 12v13m16-13v13',
  },
  'coat-blind-hem': {
    label: 'Coat blind hem',
    fold: 'M5 24h54q5 0 5-4v-5H14',
    stitches: 'M15 14l4 4 4-4 4 4 4-4',
  },
  raw: { label: 'Raw edge' },
  pinked: { label: 'Pinked' },
  'overlock-three': { label: 'Overlock · 3' },
  'overlock-four': { label: 'Overlock · 4' },
  zigzag: { label: 'Zigzag' },
  turned: { label: 'Turned & stitched', fold: 'M5 22h54q5 0 5-4v-4H48', stitches: 'M54 12v13' },
  'overlock-two': { label: 'Overlock · 2' },
  laser: { label: 'Laser cut', detail: 'M61 7v11m-5-5h10' },
  'bias-single': {
    label: 'Single-fold bias',
    fold: 'M5 21h55',
    detail: 'M42 15h18q4 0 4 5t-4 5H42',
    stitches: 'M49 13v14',
  },
  'bias-double': {
    label: 'Double-fold bias',
    fold: 'M5 21h55',
    detail: 'M53 17H41v-4h18q5 0 5 7t-5 7H41v-4h12',
    stitches: 'M48 11v18',
  },
  'fold-over-elastic': {
    label: 'Fold-over elastic',
    fold: 'M5 21h55',
    detail: 'M40 15h20q5 0 5 6t-5 6H40',
    stitches: 'M43 17l3 7 3-7 3 7 3-7 3 7',
  },
  'elastic-casing': {
    label: 'Elastic casing',
    fold: 'M5 25h53q6 0 6-6t-6-6H29',
    detail: 'M35 17h23v4H35Z',
    stitches: 'M30 11v17',
  },
  'drawcord-casing': {
    label: 'Drawcord casing',
    fold: 'M5 25h53q6 0 6-6t-6-6H29',
    detail: 'M55 19a3 3 0 1 0-6 0 3 3 0 1 0 6 0',
    stitches: 'M30 11v17',
  },
  'elastic-drawcord': {
    label: 'Elastic & drawcord',
    fold: 'M5 25h53q6 0 6-7t-6-7H29',
    detail: 'M35 14h23v3H35Zm20 7a2 2 0 1 0-4 0 2 2 0 1 0 4 0',
    stitches: 'M30 10v17',
  },
  'faced-edge': { label: 'Faced edge' },
  'piped-edge': { label: 'Piped edge' },
  'lettuce-edge': { label: 'Lettuce edge' },
  'knit-waistband-fold': {
    label: 'Knit waistband',
    fold: 'M5 25h52q7 0 7-7t-7-7H15',
    detail: 'M24 13v9m6-9v9m6-9v9m6-9v9m6-9v9',
    stitches: 'M18 10v17',
  },
};

function EdgeDiagram({ kind }: { kind: EdgeKind }) {
  const design = designKinds[kind];
  if (design)
    return <SeamIcon kind={design} band linework size={61} className='h-8 w-[66px] max-w-full' />;
  const geometry = swatchGeometry.get(kind);
  const { fold, detail, stitches } = views[kind];
  return (
    <svg
      viewBox='0 0 70 34'
      aria-hidden
      className='h-8 w-[66px] max-w-full'
      fill='none'
      strokeLinecap='round'
      strokeLinejoin='round'
    >
      {geometry ? (
        <>
          <polygon
            points={svgPoints(geometry.cut)}
            stroke='var(--color-textColor)'
            strokeWidth={LINE_HAIRLINE}
            vectorEffect={LINE.vectorEffect}
          />
          {geometry.strokes.map(({ points, needle }, index) => (
            <polyline
              key={index}
              points={svgPoints(points)}
              stroke='currentColor'
              strokeWidth={LINE_HAIRLINE}
              vectorEffect={LINE.vectorEffect}
              strokeDasharray={needle ? '1.8 1.15' : undefined}
            />
          ))}
        </>
      ) : (
        <>
          <path
            d={fold ?? (kind === 'laser' ? 'M5 22h59' : 'M5 22h59v-7')}
            stroke='var(--color-textColor)'
            strokeWidth={LINE_HAIRLINE}
            vectorEffect={LINE.vectorEffect}
          />
          {detail && (
            <path
              d={detail}
              stroke='var(--color-labelColor)'
              strokeWidth={LINE_HAIRLINE}
              vectorEffect={LINE.vectorEffect}
            />
          )}
          {stitches && (
            <path
              d={stitches}
              stroke='currentColor'
              strokeWidth={LINE_HAIRLINE}
              vectorEffect={LINE.vectorEffect}
              strokeDasharray='2 2'
            />
          )}
        </>
      )}
    </svg>
  );
}

const groups = ['Hems', 'Edge finishes', 'Bindings & bands', 'Casings'] as const;
const edgeOptions = [
  ...edgeFinishKind.options.map((kind) => ({
    kind,
    group: categoryOf(kind),
    name: edgeFinishCatalog[kind].label,
    label: views[kind].label,
    diagram: <EdgeDiagram kind={kind} />,
  })),
  ...bandKinds.map((kind) => ({
    kind,
    group: 'Bindings & bands' as const,
    name: kind,
    label: kind,
    diagram: (
      <SeamIcon
        kind={bandIcons[kind]}
        band
        linework
        size={61}
        className='h-8 w-[66px] max-w-full'
      />
    ),
  })),
];

export function EdgeFinishIcon() {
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
      <path d='M2 14h5l3-8 3 8h5M3 17h14' />
    </svg>
  );
}

export function EdgeFinishLibrary({
  value,
  target,
  onChange,
  error,
  onClose,
  onDone,
}: {
  target?: string;
  value: EdgeFinishChoice;
  error?: string;
  onChange: (choice: EdgeFinishChoice) => void;
  onClose: () => void;
  onDone: () => void;
}) {
  const [invalid, setInvalid] = useState(false);
  return (
    <ConfirmationModal
      open
      title='Edge finish'
      lowercase
      sheet
      confirmLabel={isBandFinish(value) ? 'Draft band' : 'Apply edge finish'}
      closeOnConfirm={false}
      confirmDisabled={invalid}
      onCancel={onClose}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onConfirm={onDone}
    >
      {target && (
        <Text component='p' size='micro' className='mb-3'>
          {target}
        </Text>
      )}
      <EdgeFinishFields value={value} onChange={onChange} onInvalid={setInvalid} />
      {error && (
        <Text component='p' role='alert' variant='errorLabel'>
          {error}
        </Text>
      )}
    </ConfirmationModal>
  );
}

function DoubleHemSteps({ width }: { width: number }) {
  const [step, setStep] = useState(2);
  return (
    <div className='grid gap-1 border-t border-borderColor pt-2' aria-label='Double-turn hem steps'>
      <div className='flex flex-wrap gap-1' role='group' aria-label='Preview hem step'>
        <Button
          type='button'
          size='xs'
          variant={step === 1 ? 'main' : 'secondary'}
          aria-pressed={step === 1}
          onClick={() => setStep(1)}
        >
          1. First turn
        </Button>
        <Button
          type='button'
          size='xs'
          variant={step === 2 ? 'main' : 'secondary'}
          aria-pressed={step === 2}
          onClick={() => setStep(2)}
        >
          2. Second turn
        </Button>
      </div>
      <svg
        viewBox='0 0 180 56'
        className='h-14 w-44 max-w-full'
        role='img'
        aria-label={step === 1 ? 'Raw edge turned in once' : 'Raw edge enclosed by the second turn'}
      >
        <path
          d={step === 1 ? 'M9 34H159' : 'M9 34H133'}
          fill='none'
          stroke='var(--color-textColor)'
          strokeWidth='1.5'
        />
        <path
          d={
            step === 1
              ? 'M159 34a6 6 0 0 0 0-12h-42'
              : 'M133 34a6 6 0 0 0 0-12H97a5 5 0 0 1 0-10h35'
          }
          fill='none'
          stroke='var(--color-highlightColor)'
          strokeWidth='2'
          strokeLinecap='round'
        />
        {step === 2 && (
          <path
            d='M96 42v6m0-3h43m0-3v6'
            fill='none'
            stroke='var(--color-textColor)'
            strokeWidth='1'
          />
        )}
      </svg>
      <Text component='p' size='micro'>
        {step === 1 ? 'Turn the raw edge in ' + width + ' mm.' : width + ' mm finished width'}
      </Text>
    </div>
  );
}

export function EdgeFinishFields({
  value,
  onChange,
  onInvalid,
}: {
  value: EdgeFinishChoice;
  onChange: (choice: EdgeFinishChoice) => void;
  onInvalid: (invalid: boolean) => void;
}) {
  const radioName = useId();
  const [browsing, setBrowsing] = useState<EdgeGroup>();
  const [invalidWidth, setInvalidWidth] = useState(false);
  const validateWidth = (invalid: boolean) => {
    setInvalidWidth(invalid);
    onInvalid(invalid);
  };
  const band = isBandFinish(value);
  const preset = band ? undefined : edgeFinishCatalog[value.kind];
  const selectedGroup = band ? 'Bindings & bands' : categoryOf(value.kind);
  const group = browsing ?? selectedGroup;
  const visibleGroups: readonly EdgeGroup[] =
    selectedGroup === 'Pattern' ? [...groups, 'Pattern'] : groups;
  const options = edgeOptions.filter((option) => option.group === group);
  const pick = (kind: EdgeFinishChoice['kind']) => {
    setBrowsing(undefined);
    validateWidth(false);
    if (kind === 'Rib band' || kind === 'Self-fabric band') {
      onChange({ kind, article: isBandFinish(value) ? value.article : undefined });
      return;
    }
    const entry = edgeFinishCatalog[kind];
    onChange({
      kind,
      article: !isBandFinish(value) ? value.article : undefined,
      widthMm: entry.width,
      foldIn3d: entry.turns ? true : undefined,
    });
  };
  return (
    <div className='grid gap-3'>
      <FinishCategoryTabs
        label='Finish group'
        categories={visibleGroups}
        value={group}
        onChange={setBrowsing}
      >
        <div role='radiogroup' aria-label='Edge finish'>
          <FinishOptionGrid name={radioName} options={options} value={value.kind} onChange={pick} />
        </div>
      </FinishCategoryTabs>
      {group !== selectedGroup && (
        <Text component='p' role='status' size='micro'>
          Selected · {edgeChoiceLabel(value)}
        </Text>
      )}
      {band && (
        <Text component='p' size='micro'>
          Select a free edge to draft the band.
        </Text>
      )}
      <FinishMaterialField
        group={band ? 'band' : 'edge'}
        article={value.article}
        onChange={(choice) => onChange({ ...value, article: choice?.article })}
      />
      {!band && preset && preset.width > 0 && (
        <div className='grid gap-2'>
          <div className='flex flex-wrap items-end gap-x-4 gap-y-2'>
            <div className='min-w-32 flex-1'>
              <FinishNumberSetting
                key={value.kind}
                label={
                  value.kind === 'double-hem'
                    ? 'Finished width (mm)'
                    : preset.turns
                      ? 'Width per turn (mm)'
                      : 'Edge allowance (mm)'
                }
                min={preset.turns ? 0.5 : 0}
                max={100}
                value={value.widthMm}
                error={preset.turns ? 'Enter 0.5–100 mm.' : 'Enter 0–100 mm.'}
                onChange={(widthMm) => onChange({ ...value, widthMm })}
                onInvalid={validateWidth}
              />
            </div>
            {preset.turns > 0 && (
              <div className='shrink-0 py-1'>
                <ToggleSwitch
                  label='Fold in 3D'
                  checked={Boolean(value.foldIn3d)}
                  onCheckedChange={(folded) =>
                    onChange({ ...value, foldIn3d: folded ? true : undefined })
                  }
                />
              </div>
            )}
          </div>
          {preset.turns > 0 && !invalidWidth && (
            <Text component='p' size='micro'>
              {Number((value.widthMm * preset.turns).toFixed(2))} mm total allowance
            </Text>
          )}
          {value.kind === 'double-hem' && !invalidWidth && (
            <>
              <DoubleHemSteps width={value.widthMm} />
              {value.foldIn3d && value.widthMm < 2.5 && (
                <Text component='p' size='micro'>
                  Cloth thickness can open a narrow fold in 3D.
                </Text>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
