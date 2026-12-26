import { heroTypes } from 'constants/constants';
import { useFormContext, useWatch } from 'react-hook-form';
import { BlockEditorDialog } from 'components/shared/block-editor-dialog';
import { BlockEditor } from './block-editor';
import { HeroSchema } from './schema';
import { ProductSelectionApi } from './useProductSelection';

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
 * Click-to-edit modal for a single hero block (phase 4). It resolves the live
 * entity + its current index from `editingUid` via its own watch, so the parent
 * only holds a uid string (no extra per-keystroke re-render there). Edits write
 * straight to the form and stream to the live preview — there is no staged/
 * revert state, so closing just dismisses; the global Save persists.
 */
export function BlockEditorModal({
  editingUid,
  onOpenChange,
  featuredProducts,
  isNew = false,
  onConfirm,
  onDuplicate,
}: BlockEditorModalProps) {
  const { control } = useFormContext<HeroSchema>();
  const entities = (useWatch({ control, name: 'entities' }) || []) as any[];
  const index = editingUid ? entities.findIndex((e) => e?._uid === editingUid) : -1;
  const entity = index >= 0 ? (entities[index] as HeroSchema['entities'][number]) : null;
  const open = index >= 0 && !!entity;
  const typeLabel = entity
    ? heroTypes.find((t) => t.value === entity.type)?.label ?? entity.type
    : '';

  return (
    <BlockEditorDialog
      open={open}
      editingUid={editingUid}
      index={index}
      block={entity}
      typeLabel={String(typeLabel)}
      isNew={isNew}
      onOpenChange={onOpenChange}
      onConfirm={onConfirm}
      onDuplicate={onDuplicate}
    >
      {entity && index >= 0 && (
        <BlockEditor index={index} entity={entity} featuredProducts={featuredProducts} />
      )}
    </BlockEditorDialog>
  );
}
