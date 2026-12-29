import { useViewerFocus } from 'components/shared/use-viewer-focus';
import * as Dialog from '@radix-ui/react-dialog';
import type { KeyboardEventHandler, ReactNode } from 'react';

/** Shared fullscreen frame for the PDF reader, tables and task files. */
export function ViewerShell({
  name,
  onEscape,
  onKeyDown,
  description,
  onClose,
  children,
}: {
  name: string;
  description: string;
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>;
  onEscape?: (event: KeyboardEvent) => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const viewerFocus = useViewerFocus();
  return (
    <Dialog.Root
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className='files-reader-overlay fixed inset-0 z-[var(--z-modal)] bg-overlay' />
        <Dialog.Content
          {...viewerFocus}
          onEscapeKeyDown={onEscape}
          onKeyDown={onKeyDown}
          className='files-reader-content fixed inset-0 z-[var(--z-modal)] flex flex-col gap-2.5 bg-pageBg p-2.5 focus:outline-none'
        >
          <Dialog.Title className='sr-only'>{name}</Dialog.Title>
          <Dialog.Description className='sr-only'>{description}</Dialog.Description>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
