import { useSearchParams } from 'react-router-dom';
import { filterValues } from './utility';

interface UseFilterSelectionProps {
  filterKey: 'size' | 'collection';
  multiSelect?: boolean;
}

// One source of truth for the drawer, active chips, and browser navigation.
export function useFilterSelection({ filterKey, multiSelect = false }: UseFilterSelectionProps) {
  const [params, setParams] = useSearchParams();
  const selectedValues = filterValues(params, filterKey);

  const handleToggle = (value: string) => {
    const values = selectedValues.includes(value)
      ? selectedValues.filter((v) => v !== value)
      : multiSelect
        ? [...selectedValues, value]
        : [value];
    const next = new URLSearchParams(params);
    next.delete(filterKey + 's');
    next.delete(filterKey);
    if (filterKey === 'collection') {
      next.delete('collection[]');
      for (const name of values) next.append('collection[]', name);
    } else if (values.length) next.set(filterKey, values.join(','));
    setParams(next, { replace: true });
  };

  return { selectedValues, handleToggle };
}
