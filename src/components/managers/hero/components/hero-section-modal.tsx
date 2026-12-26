import { ReactNode } from 'react';
import { ConfirmationModal } from 'ui';

interface HeroSectionModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
}

/**
 * Generic titled dialog for hero editor side-surfaces (add-block palette,
 * nav-featured). Styled like the block editor modal; close via [x] / Esc /
 * overlay — no footer, since the content writes straight to the form.
 */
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
