import { ReactNode } from 'react';
import { ConfirmationModal } from 'ui';

interface HeroSectionModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
}

// Settings for tags and featured navigation write straight to the form.
export function HeroSectionModal({ open, onOpenChange, title, children }: HeroSectionModalProps) {
  return (
    <ConfirmationModal
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      width='lg'
      hideActions
      onConfirm={() => onOpenChange(false)}
    >
      {children}
    </ConfirmationModal>
  );
}
