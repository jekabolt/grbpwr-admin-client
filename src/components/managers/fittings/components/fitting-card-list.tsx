import { PageEnd } from 'components/shared/page-end';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { techCardFittingsQuery } from 'components/managers/tech-cards/components/useTechCardQuery';
import { SECTION } from 'constants/routes';
import { useQueries } from '@tanstack/react-query';
import { findInDictionary } from 'lib/features/findInDictionary';
import { useDictionary } from 'lib/providers/dictionary-provider';
import { notify } from 'lib/stores/store';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Close, ConfirmationModal, Pill, Placeholder, Text, Tile, Tiles } from 'ui';
import { FittingTitle } from './fitting-title';
import { useDeleteFitting, useInfiniteFittings } from './useFittingQuery';
import { useModelsByIds, useSamplesByIds, useTechCardsByIds } from './useResolvers';
import { fittingOrdinal, fittingTitleParts, formatFittingDate, statusLabel } from './utils';

const LIMIT = 24;

export function FittingCardList() {
  const navigate = useNavigate();
  const deleteFitting = useDeleteFitting();
  const canEdit = usePermissions().canWrite(SECTION.fittings);

  // A fitting tries a SAMPLE of a tech card — it is not anchored to a catalogue product, so this list
  // is no longer filtered/labelled by product (that "select product" made no sense here).
  const query = useInfiniteFittings({}, LIMIT);
  const { data, isLoading } = query;
  const [pendingDelete, setPendingDelete] = useState<{ id: number } | null>(null);

  const fittings = data?.pages.flatMap((page) => page.fittings) ?? [];

  const modelMap = useModelsByIds(fittings.map((f) => f.fitting?.modelId ?? 0));
  const modelName = (id?: number) => (id ? modelMap.get(id)?.model?.name || `#${id}` : '—');

  // Resolve the raw tech_card_id/sample_id every card otherwise showed verbatim (M10) into the
  // same style/sample labels used elsewhere (tech-card-field.tsx, sample-picker.tsx).
  const techCardMap = useTechCardsByIds(fittings.map((f) => f.fitting?.techCardId ?? 0));
  const sampleMap = useSamplesByIds(fittings.map((f) => f.fitting?.sampleId ?? 0));
  // The card's title is the fitting screen's title: type · garment · size · fitting N.
  const { dictionary } = useDictionary();
  const techCardIds = Array.from(
    new Set(fittings.map((f) => f.fitting?.techCardId ?? 0).filter((id) => id > 0)),
  );
  const siblingResults = useQueries({ queries: techCardIds.map(techCardFittingsQuery) });
  const siblingsOf = new Map(techCardIds.map((id, i) => [id, siblingResults[i]?.data]));
  const cardTitle = (id: number, techCardId?: number, sampleId?: number) => {
    const tc = techCardId ? techCardMap.get(techCardId)?.techCard : undefined;
    const sizeId = sampleId ? sampleMap.get(sampleId)?.sample?.sizeId : undefined;
    const parts = fittingTitleParts({
      type: tc?.categoryId
        ? String(findInDictionary(dictionary, tc.categoryId, 'category') || '')
        : '',
      garment: tc?.name || tc?.styleNumber || '',
      size: sizeId ? String(findInDictionary(dictionary, sizeId, 'size') || sizeId) : '',
      ordinal: techCardId ? fittingOrdinal(siblingsOf.get(techCardId), id) : 0,
    });
    return parts;
  };

  const pending = pendingDelete && fittings.find((row) => row.id === pendingDelete.id)?.fitting;
  const deleting =
    pendingDelete && cardTitle(pendingDelete.id, pending?.techCardId, pending?.sampleId);

  function confirmDelete() {
    if (!pendingDelete) return;
    const id = pendingDelete.id;
    // The tile leaving the list is the receipt.
    deleteFitting.mutate(id, {
      onError: (error) =>
        notify({
          sev: 'error',
          subject: `FITTING ${id}`,
          text: 'not deleted',
          detail: error instanceof Error ? error.message : undefined,
        }),
    });
    setPendingDelete(null);
  }

  return (
    <div className='flex flex-col gap-4'>
      {isLoading ? (
        <Tiles min={160} className='max-[22rem]:grid-cols-2!' loading />
      ) : fittings.length === 0 ? (
        !query.isError && (
          <div className='flex justify-center py-20'>
            <Text variant='inactive' className='uppercase'>
              no fittings
            </Text>
          </div>
        )
      ) : (
        // Same card as the tech-cards list: the Tile primitive, a pill row for state and one
        // grey meta line. The delete control is rendered OUTSIDE the Tile â the Tile itself is a
        // <button>, so nesting another button in it is invalid and was swallowing clicks.
        <Tiles min={160} className='max-[22rem]:grid-cols-2!'>
          {fittings.map((fitting) => {
            const id = fitting.id ?? 0;
            const insert = fitting.fitting;
            const title = cardTitle(id, insert?.techCardId, insert?.sampleId);
            const photos = fitting.media?.length ?? 0;
            const openChanges = insert?.changeRequests?.filter((cr) => !cr.resolved).length ?? 0;
            const thumb = fitting.media?.[0]?.media?.thumbnail?.mediaUrl;
            // Only state earns a pill; everything descriptive goes to the meta line. With four
            // pills (and `outcome` being free text) the row wrapped to two or three lines, so a
            // card's height — and with it the thumbnail's position — moved with its content.
            const identity = [modelName(insert?.modelId), formatFittingDate(insert?.fittingDate)]
              .filter(Boolean)
              .join(' · ');
            const meta = [
              insert?.roundNumber ? `round\u00a0${insert.roundNumber}` : '',
              insert?.outcome ? insert.outcome.replace(/_/g, ' ') : '',
              photos ? `${photos}\u00a0photo${photos > 1 ? 's' : ''}` : '',
            ]
              .filter(Boolean)
              .join(' · ');
            return (
              <div key={id} className='relative'>
                <Tile
                  media={
                    thumb ? (
                      <img
                        src={thumb}
                        alt=''
                        loading='lazy'
                        className='aspect-[3/4] w-full border border-borderColor object-cover'
                      />
                    ) : (
                      <Placeholder aspect='3/4' label='fitting' />
                    )
                  }
                  name={
                    <span className='block min-h-[2lh]'>
                      {title.garment ? <FittingTitle parts={title} stacked /> : `fitting #${id}`}
                    </span>
                  }
                  onClick={() => navigate(`/fittings/${id}`)}
                  className='h-full w-full'
                >
                  <div className='mt-1 flex flex-wrap items-center gap-1'>
                    <Pill tone='mut'>{statusLabel(insert?.status)}</Pill>
                    {openChanges > 0 && <Pill tone='warn'>{openChanges} open</Pill>}
                  </div>
                  {identity && (
                    <Text size='nano' variant='label' className='mt-1 wrap-anywhere uppercase'>
                      {identity}
                    </Text>
                  )}
                  {meta && (
                    <Text size='nano' variant='label' className='wrap-anywhere uppercase'>
                      {meta}
                    </Text>
                  )}
                </Tile>
                {canEdit && (
                  <div className='absolute top-1 right-1'>
                    <Close
                      aria-label={`delete fitting #${id}`}
                      className='bg-bgColor'
                      onClick={(e: React.MouseEvent) => {
                        e.stopPropagation();
                        setPendingDelete({ id });
                      }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </Tiles>
      )}

      <PageEnd query={query} subject='fittings' />

      <ConfirmationModal
        open={!!pendingDelete}
        onOpenChange={(open) => !open && setPendingDelete(null)}
        onConfirm={confirmDelete}
        title={`delete fitting #${pendingDelete?.id ?? ''}`}
        confirmLabel='delete'
        cancelLabel='cancel'
      >
        {deleting && (
          <Text component='p' className='break-words'>
            {[
              deleting.head,
              deleting.garment,
              ...deleting.tail,
              pending?.roundNumber ? `round ${pending.roundNumber}` : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        )}
        <Text>delete this fitting? this cannot be undone.</Text>
      </ConfirmationModal>
    </div>
  );
}
