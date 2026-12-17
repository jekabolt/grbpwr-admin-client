import { useEffect, useId, useState, type ChangeEvent } from 'react';
import { Button, Input, Text, ToggleSwitch } from 'ui';
import type { ShirtArtworkImage } from './artwork';
import type { ShirtArtworkState } from './artwork-storage';
import type { ShirtPrintPlacement } from './print-placement';

const fields = [
  ['widthMm', 'Width (mm)'],
  ['heightMm', 'Height (mm)'],
  ['rotationDeg', 'Rotation (°)'],
] as const;

export function ShirtGraphicEditor({
  artwork,
  image,
  pieceId,
  onClose,
}: {
  artwork: ShirtArtworkState;
  image: ShirtArtworkImage & { placement: ShirtPrintPlacement };
  pieceId: string;
  onClose: () => void;
}) {
  const id = useId();
  const [values, setValues] = useState(image.placement);
  useEffect(() => setValues(image.placement), [image.placement]);
  const [keepRatio, setKeepRatio] = useState(true);
  const ratio = image.placement.widthMm / image.placement.heightMm;
  const disabled = artwork.status !== 'ready';
  const save = () => {
    void artwork.changePlacement(pieceId, {
      ...values,
      name: values.name.trim() || image.fileName,
    });
  };

  return (
    <form
      className='space-y-stack'
      aria-label='Edit graphic'
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <label htmlFor={`${id}-name`} className='text-micro'>
        Name
        <Input
          name={`${id}-name`}
          maxLength={100}
          value={values.name}
          onChange={(event: ChangeEvent<HTMLInputElement>) =>
            setValues({ ...values, name: event.target.value })
          }
        />
      </label>
      <Text component='p' size='micro'>
        Drag the graphic on the 2D piece to place it.
      </Text>
      <img alt={values.name} src={image.imageUrl} className='max-h-40 w-full object-contain' />
      <ToggleSwitch label='Preserve ratio' checked={keepRatio} onCheckedChange={setKeepRatio} />
      <div className='grid grid-cols-2 gap-2'>
        {fields.map(([field, label]) => (
          <label key={field} htmlFor={`${id}-${field}`} className='text-micro'>
            {label}
            <Input
              name={`${id}-${field}`}
              type='number'
              required
              step='any'
              min={field === 'widthMm' || field === 'heightMm' ? 0.1 : undefined}
              value={Number.isFinite(values[field]) ? values[field] : ''}
              onChange={(event: ChangeEvent<HTMLInputElement>) => {
                const value = event.target.valueAsNumber;
                setValues((current) => ({
                  ...current,
                  [field]: value,
                  ...(keepRatio && field === 'widthMm' ? { heightMm: value / ratio } : {}),
                  ...(keepRatio && field === 'heightMm' ? { widthMm: value * ratio } : {}),
                }));
              }}
            />
          </label>
        ))}
      </div>
      <div className='flex flex-wrap gap-1'>
        <Button
          type='button'
          size='xs'
          variant='secondary'
          onClick={() => setValues({ ...values, rotationDeg: (values.rotationDeg - 45) % 360 })}
        >
          Rotate 45°
        </Button>
        <Button
          type='button'
          size='xs'
          variant='secondary'
          aria-pressed={values.flipX}
          onClick={() => setValues({ ...values, flipX: !values.flipX })}
        >
          Flip horizontally
        </Button>
        <Button
          type='button'
          size='xs'
          variant='secondary'
          aria-pressed={values.flipY}
          onClick={() => setValues({ ...values, flipY: !values.flipY })}
        >
          Flip vertically
        </Button>
      </div>
      <ToggleSwitch
        label='Repeat print'
        checked={values.repeat}
        onCheckedChange={(repeat) => setValues({ ...values, repeat })}
      />
      <div className='flex flex-wrap gap-1'>
        <Button type='button' size='xs' variant='secondary' onClick={onClose}>
          Close
        </Button>
        <Button type='submit' size='xs' variant='main' disabled={disabled}>
          Apply graphic
        </Button>
      </div>
      {artwork.error && (
        <Text component='p' role='alert' variant='errorLabel'>
          {artwork.error}
        </Text>
      )}
    </form>
  );
}
