import { v4 as uuidv4 } from 'uuid';
import { useId, useState, type ChangeEvent } from 'react';
import { Button, Input, Text } from 'ui';
import type { WorkspacePatternPiece } from './workspace-pieces';

export type DraftPieceShape = 'rectangle' | 'ellipse';

export function ShirtDraftPiece({
  shape,
  onSave,
  onClose,
}: {
  shape: DraftPieceShape;
  onSave: (piece: WorkspacePatternPiece) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [name, setName] = useState(shape === 'rectangle' ? 'Rectangle' : 'Ellipse');
  const [width, setWidth] = useState('200');
  const [height, setHeight] = useState('250');
  const [error, setError] = useState('');
  return (
    <form
      aria-label='New pattern piece'
      className='flex h-full flex-col overflow-auto bg-pageBg p-4 pb-14'
      onSubmit={(event) => {
        event.preventDefault();
        const w = Number(width);
        const h = Number(height);
        if (!name.trim() || !(w >= 1 && w <= 2000 && h >= 1 && h <= 2000)) return;
        const outline =
          shape === 'rectangle'
            ? [
                { x: 0, y: 0 },
                { x: w, y: 0 },
                { x: w, y: h },
                { x: 0, y: h },
              ]
            : Array.from({ length: 64 }, (_, index) => {
                const angle = (2 * Math.PI * index) / 64;
                return { x: (w * Math.cos(angle)) / 2, y: (h * Math.sin(angle)) / 2 };
              });
        try {
          onSave({ id: `piece-${uuidv4()}`, name: name.trim(), outline });
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : String(reason));
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <div className='space-y-2 border border-borderColor bg-bgColor p-3'>
        <Text component='h2' size='control' className='font-bold'>
          New pattern piece
        </Text>
        <label className='block text-micro' htmlFor={`${id}-name`}>
          Name
          <Input
            name={`${id}-name`}
            required
            maxLength={80}
            value={name}
            onChange={(event: ChangeEvent<HTMLInputElement>) => setName(event.target.value)}
          />
        </label>
        <div className='grid grid-cols-2 gap-3'>
          <label className='text-micro' htmlFor={`${id}-width`}>
            Width (mm)
            <Input
              name={`${id}-width`}
              required
              type='number'
              min={1}
              max={2000}
              step='any'
              value={width}
              onChange={(event: ChangeEvent<HTMLInputElement>) => setWidth(event.target.value)}
            />
          </label>
          <label className='text-micro' htmlFor={`${id}-height`}>
            Height (mm)
            <Input
              name={`${id}-height`}
              required
              type='number'
              min={1}
              max={2000}
              step='any'
              value={height}
              onChange={(event: ChangeEvent<HTMLInputElement>) => setHeight(event.target.value)}
            />
          </label>
        </div>
        {error && (
          <Text component='p' role='alert' variant='errorLabel'>
            {error}
          </Text>
        )}
        <div className='flex justify-end gap-2'>
          <Button type='button' size='xs' variant='secondary' onClick={onClose}>
            Cancel
          </Button>
          <Button type='submit' size='xs' variant='main'>
            Create piece
          </Button>
        </div>
      </div>
    </form>
  );
}
