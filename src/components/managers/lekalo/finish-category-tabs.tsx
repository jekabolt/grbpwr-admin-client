import * as Tabs from '@radix-ui/react-tabs';
import type { ReactNode } from 'react';

export function FinishCategoryTabs<Category extends string>({
  categories,
  value,
  onChange,
  label,
  children,
}: {
  categories: readonly Category[];
  value: Category;
  onChange: (value: Category) => void;
  label: string;
  children: ReactNode;
}) {
  return (
    <Tabs.Root
      value={String(categories.indexOf(value))}
      onValueChange={(selected) => {
        const category = categories[Number(selected)];
        if (category) onChange(category);
      }}
    >
      <Tabs.List aria-label={label} className='flex flex-wrap gap-x-2 border-b border-hairline'>
        {categories.map((category, index) => (
          <Tabs.Trigger
            key={category}
            value={String(index)}
            className='-mb-px min-h-8 border-b border-transparent bg-transparent px-1 text-micro text-labelColor
              hover:text-textColor focus-visible:outline focus-visible:-outline-offset-2
              data-[state=active]:border-textColor data-[state=active]:text-textColor'
          >
            {category}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      {categories.map((category, index) => (
        <Tabs.Content
          key={category}
          value={String(index)}
          tabIndex={-1}
          className='data-[state=active]:mt-2'
        >
          {category === value ? children : null}
        </Tabs.Content>
      ))}
    </Tabs.Root>
  );
}
