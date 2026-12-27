'use client';

import { common_Collection, common_Size } from 'api/proto-http/admin';
import { Chip, ChipRow, Text } from 'ui';

export function formatSizeName(name: string): string {
  const match = name.match(/_(\d+)(?:ta|bo)_[mf]$/);
  return match ? match[1] : name;
}

type FilterItem = common_Size | common_Collection;

function getItemName(item: FilterItem): string {
  return item.name?.toLowerCase() || '';
}

const SIZE_PATTERNS = {
  numeric: /^\d+(\.\d+)?$/,
  bottoms: /_\d+bo_[mf]$/,
  tailored: /_\d+ta_[mf]$/,
} as const;

export default function FilterOptionButtons({
  selectedValues,
  values,
  title,
  showSeparated = false,
  gender,
  handleFilterChange,
}: {
  selectedValues: string[];
  values: FilterItem[];
  topCategoryId?: string;
  title?: string;
  showSeparated?: boolean;
  gender?: string;
  handleFilterChange: (id: string) => void;
}) {
  const isSizeType = (name: string, type: keyof typeof SIZE_PATTERNS) =>
    SIZE_PATTERNS[type].test(name);

  const isStandardSize = (name: string) =>
    !isSizeType(name, 'numeric') && !isSizeType(name, 'bottoms') && !isSizeType(name, 'tailored');

  const nonNumericValues = values.filter((f) => isStandardSize(getItemName(f)));
  const numericValues = values.filter((f) => isSizeType(getItemName(f), 'numeric'));
  const bottomsValues = values.filter((f) => isSizeType(getItemName(f), 'bottoms'));
  const tailoredValues = values.filter((f) => isSizeType(getItemName(f), 'tailored'));

  const renderButton = (factor: FilterItem) => {
    const factorId = showSeparated ? String(factor.id) : factor.name || '';
    const isSelected = selectedValues.includes(factorId);
    const menCount = factor.countMen || 0;
    const womenCount = factor.countWomen || 0;

    const isAvailable =
      !showSeparated ||
      isSelected ||
      (gender === 'men'
        ? menCount > 0
        : gender === 'women'
          ? womenCount > 0
          : menCount > 0 || womenCount > 0);

    const displayName = showSeparated ? formatSizeName(getItemName(factor)) : factor.name;

    return (
      <Chip
        onClick={() => handleFilterChange(factorId)}
        disabled={!isAvailable}
        selected={isSelected}
        pressed={isSelected}
        className='min-h-8 min-w-8 max-w-full justify-center whitespace-normal [overflow-wrap:anywhere]'
        key={factorId}
      >
        {displayName}
      </Chip>
    );
  };

  const groups = showSeparated
    ? [
        { label: title || 'size', items: nonNumericValues },
        { label: 'tailored', items: tailoredValues },
        { label: 'bottoms', items: bottomsValues },
        { label: 'shoe size', items: numericValues },
      ]
    : [{ label: title, items: values }];
  return (
    <div className='grid min-w-0 gap-gutter'>
      {groups
        .filter(({ items }) => items.length)
        .map(({ label, items }) => (
          <div key={label} className='min-w-0 space-y-stack'>
            {label && <Text variant='uppercase'>{label}</Text>}
            <ChipRow>{items.map(renderButton)}</ChipRow>
          </div>
        ))}
    </div>
  );
}
