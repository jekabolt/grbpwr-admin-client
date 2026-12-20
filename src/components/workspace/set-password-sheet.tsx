import type { TeamMember } from 'api/proto-http/admin';
import { useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { Avatar, Button, ConfirmationModal, Input, PersonName, Text } from 'ui';
import { avatarName, passwordErrorWord, personWord } from './model';

const MIN = 8;
const HINT = '8+ characters';

/**
 * `set password` behind a person's dots (mockup v7.4): who, one field, `set password`. The
 * password lives only in this sheet's state; it is mounted while open, so closing drops it.
 * The button is always live: pressed on a short password it sends nothing and turns the
 * `8+ characters` hint red. A refusal stays under the field; a write that went through closes
 * the sheet.
 */
export function SetPasswordSheet({
  member,
  onSet,
  onClose,
}: {
  member: TeamMember;
  /** resolves to the refusal's word, or '' when the password is set */
  onSet: (password: string) => Promise<string>;
  onClose: () => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (busy) return;
    if (password.length < MIN) {
      setError(HINT);
      field.current?.focus();
      return;
    }
    setBusy(true);
    setError('');
    const refusal = await onSet(password);
    setBusy(false);
    if (!refusal) return onClose();
    setError(refusal);
    field.current?.focus();
  };

  return (
    <ConfirmationModal
      open
      width='sm'
      lowercase
      sheet
      title='set password'
      confirmLabel='set password'
      cancelLabel='cancel'
      confirmDisabled={busy}
      closeOnConfirm={false}
      cancelDisabled={busy}
      onConfirm={submit}
      onOpenChange={(v) => !v && !busy && onClose()}
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        field.current?.focus();
      }}
    >
      <div className='flex flex-col gap-3'>
        <span className='flex min-w-0 items-center gap-2 py-1'>
          <Avatar
            name={member.name?.trim() || avatarName(member)}
            identity={member.username}
            src={member.avatarUrl || undefined}
            size={20}
          />
          {/* the person by @handle, as in the mockup; a name only when there is no handle */}
          <PersonName
            name={member.publicUsername?.trim() ? undefined : member.name}
            username={member.publicUsername}
            fallback={member.email || personWord(member)}
            short
          />
        </span>
        <div className='flex flex-col gap-1'>
          <Text
            variant='label'
            size='micro'
            tracking='label'
            component='label'
            htmlFor='member-new-password'
          >
            new password
          </Text>
          <div className='flex items-center gap-2'>
            <div className='min-w-0 flex-1'>
              <Input
                ref={field}
                id='member-new-password'
                name='member-new-password'
                type={shown ? 'text' : 'password'}
                autoComplete='new-password'
                placeholder={HINT}
                value={password}
                aria-invalid={!!error}
                className='aria-[invalid=true]:placeholder:text-error'
                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                  setPassword(e.target.value);
                  if (error) setError('');
                }}
                onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void submit();
                  }
                }}
              />
            </div>
            <Button
              variant='underline'
              type='button'
              aria-pressed={shown}
              onClick={() => setShown((v) => !v)}
            >
              {shown ? 'hide' : 'show'}
            </Button>
          </div>
          {error && password && (
            <Text variant='errorLabel' role='alert'>
              {error}
            </Text>
          )}
        </div>
      </div>
    </ConfirmationModal>
  );
}

export const setPasswordRefusal = (e: unknown) => passwordErrorWord(e, 'not saved');
