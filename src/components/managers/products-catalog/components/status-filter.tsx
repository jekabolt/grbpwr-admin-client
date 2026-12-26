import { useSearchParams } from 'react-router-dom';
import { Text, ViewSwitch } from 'ui';

const OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'all' },
  { value: 'active', label: 'active' },
  { value: 'hidden', label: 'hidden' },
  { value: 'archived', label: 'archived' },
];

// One explicit lifecycle filter (all / active / hidden / archived) replacing the two overlapping
// checkboxes ("show drafts & hidden" + "archived only") that made the state model hard to read. Drives
// a single `status` URL param; getProductPagedParans maps it to the backend `statuses` set (and still
// honours the legacy hidden/archived params for old links).
export default function StatusFilter() {
  const [searchParams, setSearchParams] = useSearchParams();

  const current =
    searchParams.get('status') ||
    (searchParams.get('archived') === 'true'
      ? 'archived'
      : searchParams.get('hidden') === 'false'
        ? 'active'
        : '');

  const select = (value: string) => {
    const next = new URLSearchParams(searchParams);
    // Single source of truth: set `status`, retire the legacy toggles.
    next.delete('hidden');
    next.delete('archived');
    if (value) next.set('status', value);
    else next.delete('status');
    setSearchParams(next, { replace: true });
  };

  return (
    <div className='space-y-2'>
      <Text variant='uppercase'>status</Text>
      <ViewSwitch
        label='status'
        value={current}
        options={OPTIONS}
        onChange={select}
        className='max-w-full flex-wrap self-start'
      />
    </div>
  );
}
