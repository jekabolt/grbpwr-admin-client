import { FinishValidationNotice, useFinishFieldValidation } from './finish-number-setting';
import { FinishMaterialField } from './catalog-picker';
import type { FinishMaterial } from './finish-material';
import { useId, useRef, useState } from 'react';
import { Input, Select } from 'ui';
import { ConfirmationModal } from 'components/managers/lekalo/vendor/ui/components/confirmation-modal';
import { ButtonFinishFields } from './button-finishing-panel';
import type { ButtonSettings } from './button-finishing';
import { EdgeFinishFields, type EdgeFinishChoice } from './edge-finish-library';
import { LabelFields } from './garment-label-panel';
import type { GarmentLabel } from './garment-label';
import { HardwareFields } from './hardware-panel';
import type { Hardware } from './hardware';
import {
  ReinforcementCatalog,
  type ReinforcementMode,
  type ReinforcementSettings,
} from './reinforcement-panel';
import { SeamFinishFields } from './seam-finish-panel';
import type { SeamFinish } from './seam-finish';
import {
  finishStitchModes,
  StitchFinishIcon,
  StitchSettingsFields,
  type FinishStitchMode,
} from './stitch-finish-panel';
import { finishingThreadTex, stitchRowsTooWide, type StitchSettings } from './stitch-finish';
import { ZipperFields, type ZipperMeasurement } from './zipper-panel';
import type { ZipperSettings } from './zipper';
import type { WaistbandKind } from './waistband';
import { FinishOptionGrid } from './finish-option-grid';
import { WaistbandStyleGallery } from './waistband-fields';

const categories = [
  'Seam types',
  'Edges & hems',
  'Waistbands',
  'Stitches',
  'Threads',
  'Buttons',
  'Zippers',
  'Tapes',
  'Hardware',
  'Labels',
] as const;
export type FinishingLibraryCategory = (typeof categories)[number];

export type FinishingLibraryPresets = {
  seam: SeamFinish;
  edge: EdgeFinishChoice;
  waistband?: WaistbandKind;
  waistbandArticle?: FinishMaterial;
  stitch: StitchSettings;
  stitchMode: FinishStitchMode;
  button: ButtonSettings;
  zipper: ZipperSettings;
  reinforcement: ReinforcementSettings;
  reinforcementMode: ReinforcementMode;
  hardware: Hardware;
  label: GarmentLabel;
};

export function FinishingLibraryIcon() {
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
      <path d='M10 5C7 3 4 3 2 4v12c3-1 6-1 8 1 2-2 5-2 8-1V4c-2-1-5-1-8 1v12' />
    </svg>
  );
}

const actions: Record<FinishingLibraryCategory, string> = {
  'Seam types': 'Choose seam',
  'Edges & hems': 'Pick free edge',
  Waistbands: 'Choose waist edge',
  Stitches: 'Use stitch settings',
  Threads: 'Use thread settings',
  Buttons: 'Place button pair',
  Zippers: 'Pick sewn edge',
  Tapes: 'Place reinforcement',
  Hardware: 'Place hardware',
  Labels: 'Place label',
};

export function FinishingLibrary({
  start,
  value,
  size,
  returnFocusTo,
  onClose,
  onDone,
}: {
  start: FinishingLibraryCategory;
  value: FinishingLibraryPresets;
  size: string;
  returnFocusTo?: HTMLElement | null;
  onClose: () => void;
  onDone: (choice: FinishingLibraryCategory | undefined, presets: FinishingLibraryPresets) => void;
}) {
  const [category, setCategory] = useState(start);
  const stitchId = useId();
  const [draft, setDraft] = useState(value);
  const [invalidButton, setInvalidButton] = useState<
    Partial<Record<'diameter' | 'angle' | 'underbutton', boolean>>
  >({});
  const [invalidZip, setInvalidZip] = useState<Partial<Record<ZipperMeasurement, boolean>>>({});
  const validation = useFinishFieldValidation();
  const [invalidEdge, setInvalidEdge] = useState(false);
  const returnFocus = useRef(returnFocusTo ?? document.activeElement);
  const done = () =>
    onDone(
      category,
      category === 'Waistbands'
        ? { ...draft, waistband: draft.waistband ?? 'Covered, 1 line' }
        : draft,
    );
  function update<K extends keyof FinishingLibraryPresets>(
    key: K,
    next: FinishingLibraryPresets[K],
  ) {
    setDraft((current) => ({ ...current, [key]: next }));
  }

  function contents() {
    switch (category) {
      case 'Seam types':
        return <SeamFinishFields value={draft.seam} onChange={(next) => update('seam', next)} />;
      case 'Edges & hems':
        return (
          <EdgeFinishFields
            value={draft.edge}
            onChange={(next) => update('edge', next)}
            onInvalid={setInvalidEdge}
          />
        );
      case 'Waistbands':
        return (
          <>
            <WaistbandStyleGallery
              value={draft.waistband ?? 'Covered, 1 line'}
              onChange={(kind) => update('waistband', kind)}
            />
            <FinishMaterialField
              group='band'
              article={draft.waistbandArticle}
              onChange={(choice) => update('waistbandArticle', choice?.article)}
            />
          </>
        );
      case 'Stitches':
        return (
          <>
            <div role='radiogroup' aria-label='Stitch tool'>
              <FinishOptionGrid
                name={stitchId}
                columns={2}
                value={draft.stitchMode}
                options={finishStitchModes.map(([kind, label]) => ({
                  kind,
                  name: label,
                  label,
                  diagram: <StitchFinishIcon mode={kind} />,
                }))}
                onChange={(mode) => {
                  validation.reset();
                  update('stitchMode', mode);
                }}
              />
            </div>
            <StitchSettingsFields
              key={draft.stitchMode}
              mode={draft.stitchMode}
              settings={draft.stitch}
              onChange={(next) => update('stitch', next)}
              onInvalid={validation.report}
            />
          </>
        );
      case 'Threads':
        return (
          <div className='grid grid-cols-2 gap-3'>
            <div className='col-span-2'>
              <FinishMaterialField
                group='thread'
                article={draft.stitch.finish.article}
                label='Thread article'
                onChange={(choice) =>
                  update('stitch', {
                    ...draft.stitch,
                    finish: {
                      ...draft.stitch.finish,
                      article: choice?.article,
                      color: choice?.color ?? draft.stitch.finish.color,
                    },
                  })
                }
              />
            </div>
            <label className='grid gap-1 text-micro'>
              Thread weight
              <Select
                name='thread-weight'
                aria-label='Thread weight'
                value={String(draft.stitch.finish.tex)}
                items={finishingThreadTex}
                onValueChange={(tex) =>
                  update('stitch', {
                    ...draft.stitch,
                    finish: { ...draft.stitch.finish, tex: Number(tex) },
                  })
                }
              />
            </label>
            <label className='grid gap-1 text-micro'>
              Thread colour
              <Input
                type='color'
                value={draft.stitch.finish.color}
                onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                  update('stitch', {
                    ...draft.stitch,
                    finish: { ...draft.stitch.finish, color: event.target.value },
                  })
                }
              />
            </label>
          </div>
        );
      case 'Buttons':
        return (
          <ButtonFinishFields
            value={draft.button}
            onChange={(next) => update('button', next)}
            onInvalid={(field, invalid) =>
              setInvalidButton((prior) => ({ ...prior, [field]: invalid }))
            }
          />
        );
      case 'Zippers':
        return (
          <ZipperFields
            value={draft.zipper}
            onChange={(next) => update('zipper', next)}
            onInvalid={(field, invalid) =>
              setInvalidZip((prior) => ({ ...prior, [field]: invalid }))
            }
          />
        );
      case 'Tapes':
        return (
          <ReinforcementCatalog
            mode={draft.reinforcementMode}
            value={draft.reinforcement}
            onMode={(mode) => update('reinforcementMode', mode)}
            onChange={(next) => update('reinforcement', next)}
            onInvalid={validation.report}
          />
        );
      case 'Hardware':
        return (
          <HardwareFields
            value={draft.hardware}
            onChange={(next) => update('hardware', next)}
            onInvalid={validation.report}
          />
        );
      case 'Labels':
        return (
          <LabelFields
            value={draft.label}
            size={size}
            onChange={(next) => update('label', next)}
            onInvalid={validation.report}
          />
        );
    }
  }

  const invalid =
    !validation.valid ||
    (category === 'Stitches' &&
      draft.stitchMode === 'topstitch' &&
      stitchRowsTooWide(draft.stitch)) ||
    (category === 'Buttons' && Object.values(invalidButton).some(Boolean)) ||
    (category === 'Edges & hems' && invalidEdge) ||
    (category === 'Zippers' && Object.values(invalidZip).some(Boolean));
  return (
    <ConfirmationModal
      title='Finishing library'
      open
      sheet
      contentClassName='lg:top-[5dvh] lg:translate-y-0'
      lowercase
      confirmLabel={actions[category]}
      confirmDisabled={invalid}
      dock={invalid && <FinishValidationNotice />}
      onCancel={onClose}
      onCloseAutoFocus={(event) => {
        if (returnFocus.current instanceof HTMLElement && returnFocus.current.isConnected) {
          event.preventDefault();
          returnFocus.current.focus({ preventScroll: true });
        }
      }}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onConfirm={done}
    >
      <div className='min-w-0 space-y-3 lg:w-[31rem]'>
        <label className='grid gap-1 border-b border-hairline pb-3 text-micro'>
          Category
          <Select
            name='finishing-category'
            aria-label='Finishing category'
            value={category}
            items={categories.map((value) => ({ value, label: value }))}
            onValueChange={(selected) => {
              const next = categories.find((name) => name === selected);
              if (!next) return;
              setInvalidEdge(false);
              setInvalidButton({});
              setInvalidZip({});
              validation.reset();
              setCategory(next);
            }}
          />
        </label>
        <div key={category} className='min-w-0 space-y-3'>
          {contents()}
        </div>
      </div>
    </ConfirmationModal>
  );
}
