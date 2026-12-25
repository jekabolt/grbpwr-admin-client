import { useState, type ReactNode } from 'react';
import { Button, Select, ToggleSwitch } from 'ui';
import GenericPopover from 'components/managers/lekalo/vendor/ui/components/popover';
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
    <Button size='xs' variant='secondary' className='min-h-7 normal-case!'>
      {name}
    </Button>
  );
  return (
    <>
      <GenericPopover
        noTail
        triggerProps={triggerProps}
        contentProps={above}
        openElement={label('Quality')}
      >
        <div className='w-36' role='group' aria-label='View quality'>
          {qualityOptions.map(({ value, label }) => (
            <Button
              key={value}
              type='button'
              size='xs'
              variant={settings.quality === value ? 'main' : 'underline'}
              className='w-full justify-start [@media(pointer:coarse)]:min-h-11'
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
        <div className='w-52 space-y-2'>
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
      open={mannequinOpen}
      onOpenChange={setMannequinOpen}
      openElement={
        <Button size='xs' variant={mannequinOpen ? 'main' : 'secondary'}>
          Mannequin
        </Button>
      }
    >
      <div className='w-48 space-y-2'>
        {modelPicker}
        <Button
          type='button'
          size='xs'
          variant='secondary'
          className='[@media(pointer:coarse)]:min-h-11'
          disabled={!onEditPose}
          onClick={() => {
            setMannequinOpen(false);
            onEditPose?.();
          }}
        >
          Edit pose
        </Button>
        <ToggleSwitch label='Show body' checked={showBody} onCheckedChange={onShowBody} />
        <Select
          name='body-material'
          aria-label='Body material'
          placeholder='Body material'
          value={settings.bodyColor}
          items={bodies}
          onValueChange={(bodyColor) => update({ bodyColor })}
        />
      </div>
    </GenericPopover>
  );
}
