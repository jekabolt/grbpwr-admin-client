import { ViewSwitch, type ViewSwitchOption } from 'ui';
import type { LibraryView } from '../api/url-filter';

const OPTIONS: readonly ViewSwitchOption<LibraryView>[] = [
  { value: 'grid', label: 'grid' },
  { value: 'all', label: 'all inside' },
  { value: 'list', label: 'list' },
];

export function LibraryViewSwitch({
  value,
  phone,
  onChange,
}: {
  value: LibraryView;
  phone: boolean;
  onChange: (view: LibraryView) => void;
}) {
  return (
    <ViewSwitch
      label='library view'
      value={value}
      options={OPTIONS}
      onChange={onChange}
      className={phone ? '[&>span]:h-10' : '[&>span]:h-8'}
    />
  );
}
