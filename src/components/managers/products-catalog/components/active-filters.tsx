import { useSearchParams } from 'react-router-dom';
import { Button, Chip, Text } from 'ui';
import { filterValues } from './utility';

const GENDER_LABELS: Record<string, string> = {
  GENDER_ENUM_FEMALE: 'women',
  GENDER_ENUM_MALE: 'men',
  GENDER_ENUM_UNISEX: 'unisex',
  men: 'men',
  women: 'women',
  unisex: 'unisex',
};

// Filter params represented as chips (navigational params like categories are excluded).
const CHIP_PARAM_KEYS = [
  'gender',
  'color',
  'collection[]',
  'collection',
  'collections',
  'currency',
  'sizes',
  'size',
  'sale',
  'preorder',
  'status',
  'hidden',
  'archived',
  'tag',
  'from',
  'to',
  'limit',
];

interface Chip {
  key: string;
  label: string;
  remove: () => void;
}

export function ActiveFilters() {
  const [searchParams, setSearchParams] = useSearchParams();
  const get = (k: string) => searchParams.get(k) || '';

  const removeKeys = (keys: string[]) => {
    const next = new URLSearchParams(searchParams);
    keys.forEach((k) => next.delete(k));
    setSearchParams(next);
  };

  const chips: Chip[] = [];

  const gender = get('gender');
  if (gender && gender !== 'all') {
    chips.push({
      key: 'gender',
      label: `gender: ${GENDER_LABELS[gender] ?? gender.toLowerCase()}`,
      remove: () => removeKeys(['gender']),
    });
  }

  const color = get('color');
  if (color && color !== 'all') {
    chips.push({ key: 'color', label: `color: ${color}`, remove: () => removeKeys(['color']) });
  }

  const collections = filterValues(searchParams, 'collection');
  if (collections.length) {
    chips.push({
      key: 'collection',
      label: `collections (${collections.length})`,
      remove: () => removeKeys(['collection[]', 'collection', 'collections']),
    });
  }

  const sizes = filterValues(searchParams, 'size');
  if (sizes.length) {
    chips.push({
      key: 'sizes',
      label: `sizes (${sizes.length})`,
      remove: () => removeKeys(['sizes', 'size']),
    });
  }

  if (get('sale') === 'true') {
    chips.push({ key: 'sale', label: 'on sale', remove: () => removeKeys(['sale']) });
  }
  if (get('preorder') === 'true') {
    chips.push({ key: 'preorder', label: 'preorder', remove: () => removeKeys(['preorder']) });
  }
  const status = get('status');
  if (status) {
    chips.push({ key: 'status', label: `${status} only`, remove: () => removeKeys(['status']) });
  }
  // Legacy params (superseded by `status`, kept for old links).
  if (!status && get('hidden') === 'false') {
    chips.push({ key: 'hidden', label: 'active only', remove: () => removeKeys(['hidden']) });
  }
  if (!status && get('archived') === 'true') {
    chips.push({
      key: 'archived',
      label: 'archived only',
      remove: () => removeKeys(['archived']),
    });
  }

  const tag = get('tag');
  if (tag) {
    chips.push({ key: 'tag', label: `tag: ${tag}`, remove: () => removeKeys(['tag']) });
  }

  const from = get('from');
  const to = get('to');
  if (from || to) {
    const currency = get('currency');
    const range = `${from || '0'}–${to || '∞'}${currency ? ` ${currency}` : ''}`;
    chips.push({
      key: 'price',
      label: `price: ${range}`,
      remove: () => removeKeys(['from', 'to']),
    });
  }

  const limit = get('limit');
  if (limit) {
    chips.push({ key: 'limit', label: `latest ${limit}`, remove: () => removeKeys(['limit']) });
  }

  if (!chips.length) return null;

  return (
    <div className='flex flex-wrap items-center gap-2'>
      <Text variant='inactive' size='small'>
        filters:
      </Text>
      {chips.map((chip) => (
        <Chip
          className='max-w-full whitespace-normal [overflow-wrap:anywhere]'
          key={chip.key}
          onClick={chip.remove}
          onRemove={chip.remove}
        >
          {chip.label}
        </Chip>
      ))}
      <Button variant='underline' onClick={() => removeKeys(CHIP_PARAM_KEYS)}>
        <Text variant='inactive' size='small'>
          clear all
        </Text>
      </Button>
    </div>
  );
}
