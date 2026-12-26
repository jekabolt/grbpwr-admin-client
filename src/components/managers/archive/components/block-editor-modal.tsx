import { useFormContext, useWatch } from 'react-hook-form';
import { BlockEditorDialog } from 'components/shared/block-editor-dialog';
import { ProductSelectionApi } from '../../hero/components/useProductSelection';
import { BlockEditor } from './block-editor';
import { ARCHIVE_ITEM_TYPE_LABEL } from './item-types';
import { ArchiveFormData } from './schema';

interface BlockEditorModalProps {
  editingUid: string | null;
  onOpenChange: (open: boolean) => void;
  productApi: ProductSelectionApi;
  isNew?: boolean;
  onConfirm?: () => void;
  onDuplicate?: (uid: string) => void;
}

/**
 * Click-to-edit modal for a single archive body block. Resolves the live item +
 * its index from `editingUid` via its own watch, so the parent only holds a uid
 * string. Edits write straight to the form and stream to the live preview.
 * Mirrors the hero BlockEditorModal.
 */
export function BlockEditorModal({
  editingUid,
  onOpenChange,
  productApi,
  isNew = false,
  onConfirm,
  onDuplicate,
}: BlockEditorModalProps) {
  const { control } = useFormContext<ArchiveFormData>();
  const items = (useWatch({ control, name: 'items' }) || []) as any[];
  const index = editingUid ? items.findIndex((e) => e?._uid === editingUid) : -1;
  const item = index >= 0 ? items[index] : null;
  const open = index >= 0 && !!item;
  const typeLabel = item ? ARCHIVE_ITEM_TYPE_LABEL[item.type] ?? item.type : '';

  return (
    <BlockEditorDialog
      open={open}
      editingUid={editingUid}
      index={index}
      block={item}
      typeLabel={String(typeLabel)}
      isNew={isNew}
      onOpenChange={onOpenChange}
      onConfirm={onConfirm}
      onDuplicate={onDuplicate}
    >
      {item && index >= 0 && <BlockEditor index={index} item={item} productApi={productApi} />}
    </BlockEditorDialog>
  );
}
