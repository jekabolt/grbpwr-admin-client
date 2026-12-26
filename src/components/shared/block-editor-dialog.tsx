import { useEffect, useRef, type ReactNode } from 'react';
import { Button, ConfirmationModal } from 'ui';

// Ignore structural keys, seeded empty translations and untouched switches.
function hasContent(value: unknown): boolean {
  if (typeof value === 'string') return !!value.trim();
  if (typeof value === 'number') return true;
  if (value === null || typeof value !== 'object') return false;
  return Object.entries(value).some(
    ([key, child]) => !['type', '_uid', 'languageId'].includes(key) && hasContent(child),
  );
}

type Props = {
  open: boolean;
  editingUid: string | null;
  index: number;
  block: unknown;
  typeLabel: string;
  isNew: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm?: () => void;
  onDuplicate?: (uid: string) => void;
  children: ReactNode;
};

export function BlockEditorDialog({
  open,
  editingUid,
  index,
  block,
  typeLabel,
  isNew,
  onOpenChange,
  onConfirm,
  onDuplicate,
  children,
}: Props) {
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
  }, [editingUid]);
  const guard = isNew && hasContent(block);
  return (
    <ConfirmationModal
      open={open}
      onOpenChange={onOpenChange}
      title={'#' + (index + 1) + ' ' + typeLabel}
      description='Edit block fields in the live preview'
      width='lg'
      bodyRef={bodyRef}
      onEscapeKeyDown={guard ? (event) => event.preventDefault() : undefined}
      preventOutsideDismiss={guard}
      hideCancel={!isNew}
      confirmLabel={isNew ? 'add block' : 'done'}
      closeOnConfirm={false}
      onConfirm={() => (isNew ? onConfirm?.() : onOpenChange(false))}
      footerActions={
        !isNew &&
        onDuplicate &&
        editingUid && (
          <Button variant='secondary' size='sm' onClick={() => onDuplicate(editingUid)}>
            duplicate
          </Button>
        )
      }
    >
      {children}
    </ConfirmationModal>
  );
}
