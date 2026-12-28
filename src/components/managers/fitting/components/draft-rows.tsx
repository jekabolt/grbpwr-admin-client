import { Button, Chip, Close, CheckIcon } from 'ui';
import { notify } from 'lib/stores/store';
import { DraftEdit, useFittingWorkspace } from './workspace';
import { useAddEdit } from './use-add-edit';

// Individual and bulk acceptance share one lock. Remove only the confirmed
// draft from the current list, keeping newer drafts and any failed entries.
function useAcceptDrafts() {
  const { setDrafts, setDraftsBusy, draftsBusy, readOnly } = useFittingWorkspace();
  const addEdit = useAddEdit();
  return async (batch: DraftEdit[]) => {
    if (draftsBusy || readOnly) return;
    setDraftsBusy(true);
    try {
      for (const draft of batch) {
        await addEdit({ note: draft.note, target: draft.target });
        setDrafts((current) => current.filter((item) => item !== draft));
      }
    } catch {
      notify({ sev: 'error', subject: 'DRAFT EDITS', text: 'not added' });
    } finally {
      setDraftsBusy(false);
    }
  };
}

// Rendered by EditsList at the top of its list: one row per AI draft (✓ adds, × drops).
export function DraftRows() {
  const { drafts, setDrafts, readOnly, draftsBusy } = useFittingWorkspace();
  const accept = useAcceptDrafts();
  if (!drafts.length) return null;
  return (
    <>
      {drafts.map((d, i) => (
        <li
          key={`${i}-${d.note}`}
          className='flex flex-wrap items-start gap-x-2 border-b border-hairline py-1'
        >
          <span className='grid h-4 w-4 place-items-center border border-warning text-warning'>
            ·
          </span>
          <span className='min-w-0 flex-1 wrap-anywhere text-warning'>{d.note}</span>
          <span className='ui-command-strip flex items-center gap-1'>
            <Button
              type='button'
              variant='main'
              size='xs'
              aria-label='add draft'
              className='flex size-8 items-center justify-center p-0'
              disabled={draftsBusy || readOnly}
              onClick={() => accept([d])}
            >
              <CheckIcon aria-hidden className='size-4' />
            </Button>
            <Close
              aria-label='drop draft'
              disabled={draftsBusy || readOnly}
              onClick={() => setDrafts((current) => current.filter((item) => item !== d))}
            />
          </span>
          <span className='basis-full min-w-0 flex items-start gap-2 pl-6 text-labelColor'>
            <Chip tone='attention'>draft</Chip>
            {d.target && <span className='min-w-0 wrap-anywhere'>{d.target}</span>}
          </span>
        </li>
      ))}
    </>
  );
}

// Rendered in the Edits header after «N open»: adds every draft one after another.
export function DraftsAddAll() {
  const { drafts, readOnly, draftsBusy } = useFittingWorkspace();
  const accept = useAcceptDrafts();
  if (!drafts.length || readOnly) return null;
  return (
    <Button
      type='button'
      variant='underline'
      size='xs'
      className='text-warning'
      disabled={draftsBusy}
      onClick={() => accept(drafts)}
    >
      add all {drafts.length}
    </Button>
  );
}
