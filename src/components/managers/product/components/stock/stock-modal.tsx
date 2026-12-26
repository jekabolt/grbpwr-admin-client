import { useState } from 'react';
import { Button, ConfirmationModal } from 'ui';

interface Props {
  children: React.ReactNode;
  title: string;
  // Optional controlled open state — lets the form auto-close the modal on a successful save
  // instead of leaving a silently-blanked form behind.
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function StockModal({ children, title, open, onOpenChange }: Props) {
  const [localOpen, setLocalOpen] = useState(false);
  return (
    <ConfirmationModal
      open={open ?? localOpen}
      onOpenChange={(next) => {
        if (open === undefined) setLocalOpen(next);
        onOpenChange?.(next);
      }}
      title={title}
      trigger={
        <Button variant='main' size='lg'>
          {title}
        </Button>
      }
      hideActions
      onConfirm={() => setLocalOpen(false)}
    >
      {children}
    </ConfirmationModal>
  );
}
