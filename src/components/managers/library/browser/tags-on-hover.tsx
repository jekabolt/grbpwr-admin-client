import type { ReactNode } from 'react';

/**
 * The tile's second line: `rest` (size, «N items»), swapped for the tags while the pointer is on the
 * tile. Tailwind's group-hover only fires on hover-capable pointers, so touch keeps `rest`.
 */
export function TagsOnHover({ rest, tags }: { rest: ReactNode; tags: string[] }) {
  if (!tags.length) return <>{rest}</>;
  return (
    <>
      <span className='group-hover:hidden'>{rest}</span>
      <span className='hidden text-textColor group-hover:inline'>
        {tags.slice(0, 2).join(' · ')}
        {tags.length > 2 && <span className='text-labelColor'> +{tags.length - 2}</span>}
      </span>
    </>
  );
}
