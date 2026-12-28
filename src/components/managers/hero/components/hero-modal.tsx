import { useState } from 'react';
import { Button, ConfirmationModal } from 'ui';

export function HeroModal({
  children,
  handleSave,
  confirmDisabled,
  open,
  onOpenChange,
  title = 'select products',
  trigger,
}: {
  children: React.ReactNode;
  open?: boolean;
  handleSave: () => void;
  confirmDisabled?: boolean;
  onOpenChange?: (open: boolean) => void;
  title?: string;
  trigger?: React.ReactNode | null;
}) {
  const defaultTrigger = (
    <Button variant='main' size='lg' type='button'>
      add products
    </Button>
  );
  const [localOpen, setLocalOpen] = useState(false);
  return (
    <ConfirmationModal
      open={open ?? localOpen}
      onOpenChange={(next) => {
        if (open === undefined) setLocalOpen(next);
        onOpenChange?.(next);
      }}
      title={title}
      trigger={trigger === null ? undefined : trigger ?? defaultTrigger}
      onConfirm={handleSave}
      confirmDisabled={confirmDisabled}
      confirmLabel='save'
      closeOnConfirm={false}
      width='lg'
    >
      {children}
    </ConfirmationModal>
  );
}
