import { adminService } from 'api/api';
import { common_Colorway } from 'api/proto-http/admin';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { ROUTES, SECTION } from 'constants/routes';
import { isVideo } from 'lib/features/filterContentType';
import { notify } from 'lib/stores/store';
import { cn } from 'lib/utility';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArchiveIcon,
  Button,
  CheckIcon,
  ConfirmationModal,
  Media,
  ResetIcon,
  Text,
  Tile,
  TILE_CORNER,
} from 'ui';
import {
  CatalogCommerceTags,
  CatalogStateBadge,
  getCatalogStateMediaClass,
} from './state-treatment';

const corner = cn(
  TILE_CORNER,
  'absolute top-1 right-1 z-30 flex size-8 items-center justify-center p-0',
);

export function ProductItem({
  product,
  refresh,
  selectionMode = false,
  selected = false,
  onToggleSelect,
}: {
  product: common_Colorway;
  refresh: (id: number | undefined) => void;
  selectionMode?: boolean;
  selected?: boolean;
  onToggleSelect?: (id: number) => void;
}) {
  const thumbnail = product.display?.thumbnail?.media?.thumbnail?.mediaUrl;
  // R6: state now reads off the stored lifecycle status. ACTIVE is left unstyled; every other status
  // gets a distinct badge + media treatment (see state-treatment.tsx) so hidden vs archived vs draft
  // are unmistakable on the grid.
  const isArchived = product.status === 'COLORWAY_LIFECYCLE_STATUS_ARCHIVED';
  const mediaTreatment = getCatalogStateMediaClass(product.status);
  const description = [
    `[${product.id}]`,
    product.display?.merchandising?.brand,
    product.display?.translations?.[0]?.name,
  ]
    .filter(Boolean)
    .join(' ');
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const navigate = useNavigate();
  const canEdit = usePermissions().canWrite(SECTION.products);

  async function handleRestore(id: number | undefined, e: React.MouseEvent) {
    e.stopPropagation();
    if (id == null || restoring) return;
    setRestoring(true);
    try {
      // #60: restore a retired colourway back into the manageable set. TransitionColorwayStatus →
      // HIDDEN un-archives it (kept off the storefront until it is explicitly unhidden/published).
      await adminService.TransitionColorwayStatus({
        colorwayId: id,
        expectedVersion: product.lockVersion ?? 0,
        target: 'COLORWAY_LIFECYCLE_STATUS_HIDDEN',
      });
      // The badge turning «hidden» is the receipt.
      refresh(id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to restore product';
      notify({ sev: 'error', subject: `PRODUCT ${id}`, text: 'not restored', detail: msg });
    } finally {
      setRestoring(false);
    }
  }

  async function archive() {
    const id = product.id;
    if (id == null || archiving) return;
    setArchiving(true);
    try {
      await adminService.ArchiveColorwayByID({
        colorwayId: id,
        expectedVersion: product.lockVersion ?? 0,
      });
      setConfirmArchive(false);
      refresh(id);
    } catch (e) {
      notify({
        sev: 'error',
        subject: `PRODUCT ${id}`,
        text: 'not archived',
        detail: e instanceof Error ? e.message : 'Failed to archive product',
      });
    } finally {
      setArchiving(false);
    }
  }

  // Selection mode never hijacks the open-editor click: the card click still navigates, and selection
  // is driven only by the explicit checkbox affordance below.
  const handleProductClick = (id: number | undefined) => {
    navigate(`${ROUTES.product}/${id}`, { replace: true });
  };

  const handleToggleSelect = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (product.id != null) onToggleSelect?.(product.id);
  };

  return (
    // Same card as the tech-cards list: the Tile primitive carries the border, the fill and the
    // bold name; state pills ride on the thumbnail; every control sits OUTSIDE the Tile, which is
    // itself a <button>. Media keeps its native 4/5 catalogue ratio rather than the tech card's
    // 3/4 — the tiles match in construction, not in crop.
    <div className='relative'>
      <Tile
        media={
          <div className='relative'>
            <div
              className={cn(
                'transition-opacity duration-200 motion-reduce:transition-none',
                mediaTreatment,
              )}
            >
              <Media
                src={thumbnail || ''}
                alt=''
                type={isVideo(thumbnail) ? 'video' : 'image'}
                pixelPreview={product.display?.thumbnail?.media?.pixelPreview}
                blurhash={product.display?.thumbnail?.media?.blurhash}
                controls={isVideo(thumbnail)}
              />
            </div>
            <span className='absolute top-1 left-1 z-10'>
              <CatalogStateBadge status={product.status} />
            </span>
            <span className='absolute right-1 bottom-1 z-10 flex flex-wrap items-center justify-end gap-1'>
              <CatalogCommerceTags product={product} />
            </span>
          </div>
        }
        name={
          <span className='max-sm:line-clamp-2 max-sm:wrap-anywhere max-sm:whitespace-normal'>
            {description}
          </span>
        }
        title={description}
        selected={selected}
        onClick={() => handleProductClick(product.id)}
        className='h-full w-full'
      />

      {/* Selection checkbox — explicit affordance, never the card click. */}
      {selectionMode && (
        <Button
          variant='surface'
          aria-pressed={selected}
          aria-label={selected ? 'deselect product' : 'select product'}
          onClick={handleToggleSelect}
          className='absolute top-1 right-1 z-40 flex size-8 items-center justify-center'
        >
          <span
            className={cn(
              'flex h-5 w-5 items-center justify-center border border-textColor',
              selected ? 'bg-textColor text-bgColor' : 'bg-bgColor text-textColor',
            )}
          >
            {selected && <CheckIcon />}
          </span>
        </Button>
      )}

      {/* Per-card actions are hidden in selection mode to avoid competing affordances. */}
      {!selectionMode && canEdit && !isArchived && (
        <ConfirmationModal
          open={confirmArchive}
          onOpenChange={(open) => {
            if (!archiving) setConfirmArchive(open);
          }}
          width='sm'
          title='archive product?'
          confirmLabel='archive'
          confirmLoading={archiving}
          onConfirm={archive}
          closeOnConfirm={false}
          trigger={
            <Button
              variant='secondary'
              className={corner}
              aria-label='archive product'
              title='Archive product'
              disabled={product.id == null}
            >
              <ArchiveIcon />
            </Button>
          }
        >
          <Text className='[overflow-wrap:anywhere]'>{description}</Text>
          <Text variant='label'>You can restore this product as hidden.</Text>
        </ConfirmationModal>
      )}

      {!selectionMode && canEdit && isArchived && (
        <Button
          variant='secondary'
          className={corner}
          aria-label='restore product'
          title='Restore product'
          loading={restoring}
          onClick={(e: React.MouseEvent) => handleRestore(product.id, e)}
        >
          <ResetIcon />
        </Button>
      )}
    </div>
  );
}
