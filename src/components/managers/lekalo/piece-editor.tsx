import { useId, useState } from 'react';
import { Button, Input, Text } from 'ui';
import type { ShirtFixture } from './fixture';
import { shirtPieceDimensions, type ShirtPieceEdit } from './piece-edits';

type Piece = ShirtFixture['pieces'][number];

export function defaultPieceEdit(piece: Piece, name: string): ShirtPieceEdit {
  return { name, ...shirtPieceDimensions(piece), moves: [] };
}

export function ShirtPieceFields({
  edit,
  canSetAllowance = false,
  disabled,
  onApply,
  onRestore,
}: {
  edit: ShirtPieceEdit;
  canSetAllowance?: boolean;
  disabled: boolean;
  onApply: (edit: ShirtPieceEdit) => void;
  onRestore?: () => void;
}) {
  const id = useId();
  const [error, setError] = useState('');
  function commit(field: 'name' | 'allowanceMm', input: HTMLInputElement) {
    const value = input.value.trim();
    const next = field === 'name' ? value : Number(value);
    if ((edit[field] ?? 0) === next) return;
    const valid = field === 'name' ? !!value : Number(value) >= 0 && Number(value) <= 100;
    if (!valid) {
      input.value = input.defaultValue;
      setError(
        field === 'allowanceMm' ? 'Enter an allowance from 0 to 100 mm.' : 'Enter a piece name.',
      );
      return;
    }
    try {
      onApply({ ...edit, [field]: next });
      setError('');
    } catch (reason) {
      input.value = input.defaultValue;
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  return (
    <div aria-label='Piece geometry' className='space-y-2'>
      <label className='block text-micro' htmlFor={`${id}-name`}>
        Name
        <Input
          key={edit.name}
          name={`${id}-name`}
          defaultValue={edit.name}
          maxLength={80}
          disabled={disabled}
          onBlur={(event: React.FocusEvent<HTMLInputElement>) =>
            commit('name', event.currentTarget)
          }
          onKeyDown={(event: React.KeyboardEvent<HTMLInputElement>) => {
            if (event.key === 'Enter') event.currentTarget.blur();
            if (event.key === 'Escape') {
              event.currentTarget.value = event.currentTarget.defaultValue;
              event.currentTarget.blur();
            }
          }}
        />
      </label>
      {canSetAllowance && (
        <label className='block text-micro' htmlFor={`${id}-allowance`}>
          Seam allowance (mm)
          <Input
            name={`${id}-allowance`}
            key={edit.allowanceMm ?? 0}
            type='number'
            min={0}
            max={100}
            step='any'
            defaultValue={edit.allowanceMm ?? 0}
            disabled={disabled}
            onBlur={(event: React.FocusEvent<HTMLInputElement>) =>
              commit('allowanceMm', event.currentTarget)
            }
            onKeyDown={(event: React.KeyboardEvent<HTMLInputElement>) => {
              if (event.key === 'Enter') event.currentTarget.blur();
              if (event.key === 'Escape') {
                event.currentTarget.value = event.currentTarget.defaultValue;
                event.currentTarget.blur();
              }
            }}
          />
        </label>
      )}
      {onRestore && (
        <Button type='button' size='xs' variant='underline' disabled={disabled} onClick={onRestore}>
          Restore original piece
        </Button>
      )}
      {error && (
        <Text component='p' role='alert' variant='errorLabel'>
          {error}
        </Text>
      )}
    </div>
  );
}
