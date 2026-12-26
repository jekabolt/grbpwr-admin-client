import { ConfirmationModal } from 'ui';

interface Props {
  open: boolean;
  children: React.ReactNode;
  onOpenChange: (open: boolean) => void;
  loading: boolean;
  onSave: () => void;
}

export function UpsertShippingModal({ open, children, onOpenChange, loading, onSave }: Props) {
  return (
    <ConfirmationModal
      title='shipping carrier'
      open={open}
      onOpenChange={onOpenChange}
      onConfirm={onSave}
      confirmLabel='save'
      confirmLoading={loading}
      closeOnConfirm={false}
    >
      {children}
    </ConfirmationModal>
  );
}
