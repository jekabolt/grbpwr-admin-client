import { useState, type ReactNode } from 'react';
import { Button, Close, Glyph, Input, Toolbar } from 'ui';

export function NotePhoneHeader({
  name,
  onNameChange,
  dirty,
  saving,
  canSave,
  onSave,
  onLeave,
  leaveLabel = 'done',
  placeholder = 'note',
  fresh,
  beforeSave,
  afterSave,
}: {
  name: string;
  onNameChange: (next: string) => void;
  dirty: boolean;
  saving: boolean;
  canSave: boolean;
  onSave: () => void;
  onLeave: () => void;
  leaveLabel?: string;
  placeholder?: string;
  fresh?: boolean;
  beforeSave?: ReactNode;
  afterSave?: ReactNode;
}) {
  // The page owns every keystroke, including while switching layouts or saving with a keyboard.
  // Only the value to restore on cancel is local to this field.
  const [original, setOriginal] = useState<string | null>(null);
  const editing = original !== null;
  const finish = (cancel: boolean) => {
    if (original === null) return;
    onNameChange(cancel || !name.trim() ? original : name.trim());
    setOriginal(null);
  };
  return (
    <Toolbar className='ui-command-strip shrink-0 flex-nowrap gap-1 px-1.5 py-1'>
      {editing ? (
        <div className='flex min-w-0 flex-1 items-center border border-textColor bg-bgColor'>
          <Input
            name='noteRename'
            aria-label='note name'
            enterKeyHint='done'
            autoFocus
            value={name}
            disabled={saving}
            placeholder={placeholder}
            autoComplete='off'
            autoCapitalize='off'
            autoCorrect='off'
            className='min-w-0 flex-1 border-0 font-bold'
            onChange={(e) => onNameChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Enter' || e.key === 'Escape') {
                e.preventDefault();
                finish(e.key === 'Escape');
              }
            }}
          />
          <Button
            type='button'
            variant='default'
            aria-label='save name'
            className='ui-menu-row flex size-8 shrink-0 items-center justify-center'
            disabled={saving || !name.trim()}
            onClick={() => finish(false)}
          >
            <Glyph name='check' />
          </Button>
          <Close
            type='button'
            aria-label='cancel rename'
            disabled={saving}
            onClick={() => finish(true)}
          />
        </div>
      ) : (
        <>
          <Button
            size='sm'
            variant='underline'
            disabled={saving}
            onClick={onLeave}
            className='shrink-0'
          >
            {leaveLabel}
          </Button>
          <Button
            type='button'
            variant='default'
            aria-label='rename'
            title={name || placeholder}
            disabled={saving}
            onClick={() => setOriginal(name)}
            className='ui-menu-row flex min-w-0 flex-1 items-center justify-center gap-1.5 font-bold'
          >
            {(!fresh || dirty) && (
              <span
                role='img'
                aria-label={dirty ? 'not saved' : 'saved'}
                className={dirty ? 'size-1.5 shrink-0 bg-error' : 'size-1.5 shrink-0 bg-success'}
              />
            )}
            <span className='truncate'>{name || placeholder}</span>
          </Button>
          {beforeSave}
        </>
      )}
      <Button
        size='sm'
        variant='main'
        className='shrink-0'
        onClick={onSave}
        disabled={!canSave || saving}
      >
        {saving ? 'saving…' : 'save'}
      </Button>
      {!editing && afterSave}
    </Toolbar>
  );
}
