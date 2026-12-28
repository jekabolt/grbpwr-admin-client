import { MODEL_OPEN_REFERENCE_FULL_BODY_POSE_LIMITS_V4 } from 'lib/cloth/body/model-open-reference-full-body-pose-contract-v4';
import { FinishNumberSetting } from './finish-number-setting';
import { useState, type ReactNode } from 'react';
import { GenericPopover, Button, Select, ToggleSwitch, Text } from 'ui';
import type { MeasurementSurfaceWorkbenchAppearanceV1 } from 'components/managers/lekalo/vendor/components/shared/measurement-watertight-surface-v1-stage';

const environments = [
  { label: 'None', value: '' },
  { label: 'Default', value: 'theme' },
  { label: 'Monochrome', value: '#737373' },
  { label: 'Warm', value: '#9b7c65' },
  { label: 'Cool', value: '#60758c' },
  { label: 'Vibrant', value: '#826b9a' },
  { label: 'Hot', value: '#a2554d' },
  { label: 'Ice & Moss', value: '#81958a' },
  { label: 'Basement', value: '#373a3d' },
  { label: 'Hall', value: '#a6a195' },
  { label: 'Photo Studio', value: '#d8d8d5' },
  { label: 'Alien', value: '#516656' },
  { label: 'Sunset', value: '#9d6b66' },
  { label: 'Dawn', value: '#8096ac' },
];

const lighting = [
  { label: 'None', value: 'none', levels: [1, 0, 0] },
  { label: 'Flat', value: 'flat', levels: [2.8, 0, 0] },
  { label: 'Studio', value: 'studio', levels: [1.5, 2.8, 1.8] },
  { label: 'Product', value: 'product', levels: [1.95, 1.85, 1.18] },
  { label: 'Editorial', value: 'editorial', levels: [1.6, 3.2, 0.6] },
  { label: 'Dramatic', value: 'dramatic', levels: [0.55, 3.5, 2.75] },
  { label: 'Thumbnail', value: 'thumbnail', levels: [3, 1.6, 1.2] },
  { label: 'Clay', value: 'clay', levels: [1.65, 1.65, 0.4] },
] as const;

const bodies = [
  { label: 'Neutral', value: 'theme' },
  { label: 'Ivory', value: '#faf0df' },
  { label: 'Clay', value: '#b48776' },
  { label: 'Charcoal', value: '#4d4744' },
];

const qualityOptions = [
  { label: 'Auto', value: 'auto', pixels: undefined },
  { label: 'Low', value: 'low', pixels: 125_000 },
  { label: 'Medium', value: 'medium', pixels: 225_000 },
  { label: 'High', value: 'high', pixels: 600_000 },
  { label: 'Ultra', value: 'ultra', pixels: 1_300_000 },
];

export const defaultStageSettings = {
  environment: 'theme',
  lighting: 'product' as string,
  quality: 'auto',
  bodyColor: 'theme',
  showDesign: true,
  showBackground: true,
};
export type ShirtStageSettings = typeof defaultStageSettings;

export function shirtStageAppearance(
  value: ShirtStageSettings,
  fitted = false,
  settling = false,
): MeasurementSurfaceWorkbenchAppearanceV1 {
  const quality = fitted && value.quality === 'auto' ? 'ultra' : value.quality;
  // Resolve the weave at up to 2x on high-density screens. Keep the existing
  // drawing budget while the GPU is assembling or moving the cloth.
  const pixelBudget =
    fitted && !settling && quality === 'ultra'
      ? 4_800_000
      : qualityOptions.find(({ value: id }) => id === quality)?.pixels;
  return {
    visibleBackground: value.showBackground && value.environment !== 'none',
    visibleDesign: value.showDesign,
    backgroundColor: value.environment.startsWith('#') ? value.environment : undefined,
    bodyColor: value.bodyColor.startsWith('#') ? value.bodyColor : undefined,
    lighting: lighting.find(({ value: id }) => id === value.lighting)?.levels,
    antialias: true,
    clothShadows: true,
    pixelBudget,
  };
}

export function ShirtStageSettingsMenu({
  settings,
  update,
  showStage,
  onShowStage,
  annotationControls,
}: {
  settings: ShirtStageSettings;
  update: (change: Partial<ShirtStageSettings>) => void;
  showStage: boolean;
  onShowStage: (show: boolean) => void;
  annotationControls?: ReactNode;
}) {
  const triggerProps = { asChild: true };
  const above = { side: 'top' as const, align: 'end' as const, sideOffset: 6 };
  const label = (name: string) => (
    <Button size='xs' variant='secondary' className='text-control!'>
      {name}
    </Button>
  );
  return (
    <>
      <GenericPopover
        noTail
        triggerProps={triggerProps}
        contentProps={above}
        className='w-44'
        openElement={label('Quality')}
      >
        <div className='grid w-full gap-0.5' role='group' aria-label='View quality'>
          {qualityOptions.map(({ value, label }) => (
            <Button
              key={value}
              type='button'
              size='xs'
              variant={settings.quality === value ? 'main' : 'default'}
              className='min-h-8 w-full px-2 text-left! text-control! aria-pressed:bg-textColor aria-pressed:text-bgColor hover:bg-pageBg'
              aria-pressed={settings.quality === value}
              onClick={() => update({ quality: value })}
            >
              {label}
            </Button>
          ))}
        </div>
      </GenericPopover>
      <GenericPopover
        noTail
        triggerProps={triggerProps}
        contentProps={above}
        openElement={label('Stage')}
      >
        <div className='grid w-full gap-2'>
          <ToggleSwitch
            label='Background'
            checked={settings.showBackground}
            onCheckedChange={(showBackground) => update({ showBackground })}
          />
          <ToggleSwitch
            label='Design'
            checked={settings.showDesign}
            onCheckedChange={(showDesign) => update({ showDesign })}
          />
          <ToggleSwitch label='Show stage' checked={showStage} onCheckedChange={onShowStage} />
          <Select
            name='environment'
            aria-label='Environment'
            placeholder='Environment'
            value={settings.environment}
            items={environments.map((item) => (item.value ? item : { ...item, value: 'none' }))}
            onValueChange={(environment) => update({ environment })}
          />
          <Select
            name='lighting'
            aria-label='Lighting'
            placeholder='Lighting'
            value={settings.lighting}
            items={lighting.map(({ label, value }) => ({ label, value }))}
            onValueChange={(value) => update({ lighting: value })}
          />
          {annotationControls}
        </div>
      </GenericPopover>
    </>
  );
}

export function ShirtMannequinSettingsMenu({
  settings,
  update,
  showBody,
  onShowBody,
  modelPicker,
  onEditPose,
}: {
  settings: ShirtStageSettings;
  update: (change: Partial<ShirtStageSettings>) => void;
  showBody: boolean;
  onShowBody: (show: boolean) => void;
  modelPicker?: React.ReactNode;
  onEditPose?: () => void;
}) {
  const [mannequinOpen, setMannequinOpen] = useState(false);
  return (
    <GenericPopover
      noTail
      triggerProps={{ asChild: true }}
      contentProps={{ side: 'top', align: 'end', sideOffset: 6 }}
      className='w-60 max-w-[calc(100vw-1rem)]'
      open={mannequinOpen}
      onOpenChange={setMannequinOpen}
      openElement={
        <Button size='xs' variant={mannequinOpen ? 'main' : 'secondary'} className='text-control!'>
          Mannequin
        </Button>
      }
    >
      <div className='grid w-full gap-2'>
        {modelPicker && (
          <div className='grid min-w-0 gap-1'>
            <span className='text-micro text-labelColor'>Mannequin profile</span>
            {modelPicker}
          </div>
        )}
        <div className='grid min-w-0 gap-1'>
          <span className='text-micro text-labelColor'>Body material</span>
          <Select
            name='body-material'
            aria-label='Body material'
            placeholder='Body material'
            value={settings.bodyColor}
            items={bodies}
            onValueChange={(bodyColor) => update({ bodyColor })}
          />
        </div>
        <div className='border-y border-hairline py-1'>
          <ToggleSwitch label='Show body' checked={showBody} onCheckedChange={onShowBody} />
        </div>
        <Button
          type='button'
          size='sm'
          variant='secondary'
          className='w-full text-control!'
          disabled={!onEditPose}
          onClick={() => {
            setMannequinOpen(false);
            onEditPose?.();
          }}
        >
          Edit pose
        </Button>
      </div>
    </GenericPopover>
  );
}

export function MannequinPoseToolbar({
  value,
  onChange,
  onReset,
  onFinish,
}: {
  value: number;
  onChange: (degrees: number) => void;
  onReset: () => void;
  onFinish: (save: boolean) => void;
}) {
  const { min, max, step } = MODEL_OPEN_REFERENCE_FULL_BODY_POSE_LIMITS_V4.bodyTwistDegrees;
  const [invalid, setInvalid] = useState(false);
  const [reset, setReset] = useState(0);
  return (
    <div
      role='toolbar'
      aria-label='Mannequin pose'
      className='absolute top-10 right-2 left-2 z-20 flex flex-wrap items-center gap-2 border border-borderColor bg-bgColor p-2'
    >
      <Text component='span' size='micro' className='mr-auto font-bold'>
        Edit pose
      </Text>
      <FinishNumberSetting
        key={reset}
        label='Torso twist'
        value={value}
        min={min}
        max={max}
        integer
        stepButtons={{ name: 'torso-twist', step }}
        onChange={onChange}
        error={`Enter a whole number from ${min}° to ${max}°.`}
        onInvalid={setInvalid}
      />
      <div className='ml-auto flex flex-wrap items-center justify-end gap-2'>
        <Button
          size='sm'
          variant='underline'
          onClick={() => {
            setInvalid(false);
            setReset((n) => n + 1);
            onReset();
          }}
        >
          Reset pose
        </Button>
        <Button size='sm' variant='underline' onClick={() => onFinish(false)}>
          Cancel
        </Button>
        <Button
          size='sm'
          variant='main'
          className='ui-menu-row'
          disabled={invalid}
          onClick={() => onFinish(true)}
        >
          Done
        </Button>
      </div>
    </div>
  );
}
