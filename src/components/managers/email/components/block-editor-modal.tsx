import { emailBlockTypes } from 'constants/email-campaign';
import { useFormContext, useWatch } from 'react-hook-form';
import { BlockEditorDialog } from 'components/shared/block-editor-dialog';
import { ProductSelectionApi } from '../../hero/components/useProductSelection';
import { BlockEditor } from './block-editor';
import { CampaignSchema } from './schema';

interface BlockEditorModalProps {
  /** uid of the block being edited, or null when closed. */
  editingUid: string | null;
  onOpenChange: (open: boolean) => void;
  featuredProducts: ProductSelectionApi;
  /** True while editing a freshly-added, unconfirmed block — cancel/close discards it. */
  isNew?: boolean;
  /** Confirm/keep the new block (leaves it in the list). */
  onConfirm?: () => void;
  /** Clone this block (deep copy under a fresh uid); shown for existing blocks. */
  onDuplicate?: (uid: string) => void;
}

/**
 * Click-to-edit modal for a single email block. Resolves the live block + index
 * from `editingUid` via its own watch of the campaign `body`. Near-verbatim fork
 * of hero/components/block-editor-modal.tsx.
 */
export function BlockEditorModal({
  editingUid,
  onOpenChange,
  featuredProducts,
  isNew = false,
  onConfirm,
  onDuplicate,
}: BlockEditorModalProps) {
  const { control } = useFormContext<CampaignSchema>();
  const body = (useWatch({ control, name: 'body' }) || []) as any[];
  const index = editingUid ? body.findIndex((b) => b?._uid === editingUid) : -1;
  const block = index >= 0 ? (body[index] as CampaignSchema['body'][number]) : null;
  const open = index >= 0 && !!block;
  const typeLabel = block
    ? emailBlockTypes.find((t) => t.value === block.type)?.label ?? block.type
    : '';

  return (
    <BlockEditorDialog
      open={open}
      editingUid={editingUid}
      index={index}
      block={block}
      typeLabel={String(typeLabel)}
      isNew={isNew}
      onOpenChange={onOpenChange}
      onConfirm={onConfirm}
      onDuplicate={onDuplicate}
    >
      {block && index >= 0 && (
        <BlockEditor prefix={`body.${index}`} block={block} featuredProducts={featuredProducts} />
      )}
    </BlockEditorDialog>
  );
}
