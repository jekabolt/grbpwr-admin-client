import { common_ArchiveList } from 'api/proto-http/admin';
import { ROUTES } from 'constants/routes';
import { failureClassOfError } from 'components/managers/tech-card/components/useTechCardAutosave';
import { notify } from 'lib/stores/store';
import { useState } from 'react';
import { generatePath, Link } from 'react-router-dom';
import { Close, ConfirmationModal, Text } from 'ui';
import { ArchiveTile, archiveLabel } from './archive-tile';
import { useDeleteArchive } from './useArchiveQuery';

interface ArchiveItemProps {
  archive: common_ArchiveList;
  canEdit: boolean;
}

export function ArchiveItem({ archive, canEdit }: ArchiveItemProps) {
  const deleteArchiveMutation = useDeleteArchive();

  // A5: this used to be a generic native window.confirm — no entry name, no undo,
  // and inconsistent with the app's own ConfirmationModal used one screen away
  // (inside the editor).
  const [confirmOpen, setConfirmOpen] = useState(false);

  const entryName = archiveLabel(archive);

  // Route-E: navigate to /timeline/{pretty}-{code}. `pretty` is a slug of the heading/tag; the tail
  // is the public code (or the internal id for rows not yet code-backfilled during the cutover).
  const buildHandle = () => {
    const pretty =
      (archive.translations?.[0]?.heading || archive.tag || 'archive')
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'archive';
    const tail = archive.code || (archive.id != null ? String(archive.id) : '');
    return `${pretty}-${tail}`;
  };

  const handleDeleteArchive = async () => {
    if (!canEdit || !archive.id) return;
    try {
      // The card leaving the grid is the receipt.
      await deleteArchiveMutation.mutateAsync(archive.id);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to delete archive';
      notify({
        sev: 'error',
        subject: `TIMELINE ${archive.id ?? ''}`.trim(),
        text: 'not deleted',
        detail: msg,
        action:
          failureClassOfError(error) === 'transient'
            ? { label: 'retry', onClick: () => void handleDeleteArchive() }
            : undefined,
      });
    }
  };
  return (
    <div className='relative min-w-0'>
      <Link
        to={generatePath(ROUTES.singleArchive, { handle: buildHandle() })}
        aria-label={entryName}
        title={entryName}
        className='block h-full'
      >
        <ArchiveTile archive={archive} />
      </Link>
      {canEdit && !!archive.id && (
        <>
          <Close
            aria-label={`delete ${entryName}`}
            onClick={() => setConfirmOpen(true)}
            className='absolute right-1 top-1 bg-bgColor'
            disabled={deleteArchiveMutation.isPending}
          />
          <ConfirmationModal
            open={confirmOpen}
            onOpenChange={setConfirmOpen}
            onConfirm={handleDeleteArchive}
            title='delete timeline entry'
            confirmLabel='delete'
          >
            <Text className='[overflow-wrap:anywhere]'>
              delete &ldquo;{entryName}&rdquo;? this cannot be undone.
            </Text>
          </ConfirmationModal>
        </>
      )}
    </div>
  );
}
