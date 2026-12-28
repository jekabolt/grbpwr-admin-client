import { Button, CheckboxCommon, Text } from 'ui';

interface Props {
  onExit: () => void;
  selectedCount: number;
  totalOnPage: number;
  allOnPageSelected: boolean;
  onSelectAll: () => void;
}

export function SelectionToolbar({
  onExit,
  selectedCount,
  totalOnPage,
  allOnPageSelected,
  onSelectAll,
}: Props) {
  return (
    <div className='flex flex-wrap items-center justify-between gap-3 border-b border-textColor pb-3 max-md:pb-2'>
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
        <Text
          variant='label'
          size='small'
          className={selectedCount > 0 ? 'max-md:hidden' : undefined}
        >
          {selectedCount} selected
        </Text>
      </div>
      <Button variant='secondary' size='sm' className='uppercase' onClick={onExit}>
        done
      </Button>
    </div>
  );
}
