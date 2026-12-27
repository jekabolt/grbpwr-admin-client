import { AdminAccount, AdminPermission, AdminSectionInfo } from 'api/proto-http/admin';
import { useEffect, useState } from 'react';
import { errorSentence, isRefusal } from 'components/shared/notify-failure';
import { CalloutBox, ConfirmationModal, Input, Text, ToggleSwitch } from 'ui';
import { useCreateAccount, useUpdateAccountPermissions } from '../utils/hooks';
import { PermissionPicker } from './permission-picker';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: 'create' | 'edit';
  account?: AdminAccount | null;
  sections: AdminSectionInfo[];
  sectionsLoading?: boolean;
}

export function AccountFormModal({
  open,
  onOpenChange,
  mode,
  account,
  sections,
  sectionsLoading,
}: Props) {
  const create = useCreateAccount();
  const update = useUpdateAccountPermissions();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [isSuper, setIsSuper] = useState(false);
  const [permissions, setPermissions] = useState<AdminPermission[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Reset the form each time the modal opens or the target account changes.
  useEffect(() => {
    if (!open) return;
    setError(null);
    setPassword('');
    if (mode === 'edit' && account) {
      setUsername(account.username ?? '');
      setIsSuper(account.isSuper ?? false);
      setPermissions((account.permissions ?? []).filter((p): p is AdminPermission => !!p.section));
    } else {
      setUsername('');
      setIsSuper(false);
      setPermissions([]);
    }
  }, [open, mode, account]);

  const isEdit = mode === 'edit';
  const pending = create.isPending || update.isPending;

  const handleSubmit = () => {
    setError(null);
    if (!isEdit) {
      if (!username.trim()) return setError('Username is required');
      if (!password.trim()) return setError('Password is required');
    }
    if (!isSuper && permissions.length === 0) {
      return setError('Grant at least one section, or make the account super');
    }

    // The dialog closes on the listed account: that is the receipt.
    const done = {
      onSuccess: () => onOpenChange(false),
      onError: (e: unknown) => isRefusal(e) && setError(errorSentence(e, 'not saved')),
    };
    if (isEdit) {
      update.mutate({ username, isSuper, permissions }, done);
    } else {
      create.mutate({ username: username.trim(), password, isSuper, permissions }, done);
    }
  };

  return (
    <ConfirmationModal
      open={open}
      onOpenChange={onOpenChange}
      description={isEdit ? 'Edit admin account access' : 'Create a new admin account'}
      title={isEdit ? username : 'new account'}
      onConfirm={handleSubmit}
      confirmLoading={pending}
      confirmLabel={isEdit ? 'save changes' : 'create account'}
      closeOnConfirm={false}
    >
      <div className='flex flex-col gap-2.5 min-w-0'>
        {isEdit ? (
          <Text variant='label' size='small'>
            Change the password from the account’s “password” action.
          </Text>
        ) : (
          <div className='grid grid-cols-1 gap-4 sm:grid-cols-2'>
            <Input
              name='newUsername'
              placeholder='username'
              aria-label='username'
              title='username'
              value={username}
              autoComplete='off'
              className='h-9'
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setUsername(e.target.value)}
            />
            <Input
              name='newPassword'
              type='text'
              placeholder='password'
              aria-label='password'
              title='password'
              value={password}
              autoComplete='new-password'
              className='h-9'
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPassword(e.target.value)}
            />
          </div>
        )}

        <div className='flex items-start justify-between gap-4 border border-borderColor p-3'>
          <div className='min-w-0'>
            <Text size='small' className='uppercase'>
              super admin
            </Text>
            <Text variant='label' size='small'>
              Full access to every section. Per-section grants are ignored.
            </Text>
          </div>
          <ToggleSwitch aria-label='super admin' checked={isSuper} onCheckedChange={setIsSuper} />
        </div>

        {!isSuper && (
          <PermissionPicker
            sections={sections}
            value={permissions}
            onChange={setPermissions}
            loading={sectionsLoading}
          />
        )}

        {error && (
          <CalloutBox tone='error'>
            <Text size='micro' component='span' role='alert'>
              <b>not saved</b> · {error}
            </Text>
          </CalloutBox>
        )}
      </div>
    </ConfirmationModal>
  );
}
