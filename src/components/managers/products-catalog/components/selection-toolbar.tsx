import { Button, CheckboxCommon, Text } from 'ui';

interface Props {
  selectionMode: boolean;
  onEnter: () => void;
  onExit: () => void;
  selectedCount: number;
  totalOnPage: number;
  allOnPageSelected: boolean;
  onSelectAll: () => void;
}

// Slim utility row above the grid. Out of selection mode it is just the "select" entry point; in
// selection mode it exposes select-all-on-page and a live count.
export function SelectionToolbar({
  selectionMode,
  onEnter,
  onExit,
  selectedCount,
  totalOnPage,
  allOnPageSelected,
  onSelectAll,
}: Props) {
  if (!selectionMode) {
    return (
      <div className='flex items-center justify-end border-b border-borderColor pb-3'>
        <Button variant='secondary' size='lg' className='uppercase' onClick={onEnter}>
          select
        </Button>
      </div>
    );
  }

  return (
    <div className='flex flex-wrap items-center justify-between gap-3 border-b border-textColor pb-3'>
      <div className='flex flex-wrap items-center gap-4'>
        <label className='flex cursor-pointer items-center'>
          <CheckboxCommon
            name='catalog-select-all'
            cell
            className='ui-hit min-h-8 w-8 shrink-0'
            checked={allOnPageSelected}
            onChange={() => onSelectAll()}
          />
          <Text component='span' variant='uppercase' size='small'>
            {allOnPageSelected ? 'clear page' : `select all (${totalOnPage})`}
          </Text>
        </label>
        <Text variant='label' size='small'>
          {selectedCount} selected
        </Text>
      </div>
      <Button variant='secondary' size='lg' className='uppercase' onClick={onExit}>
        done
      </Button>
    </div>
  );
}
