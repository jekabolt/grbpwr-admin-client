import { stemOf } from '../utils/format';

/**
 * A file's name as it is called, extension included: a long name loses its middle, never its
 * extension («lekalo-anya-compet….html») — the type is read from the name, not from a badge.
 */
export function FileName({ name }: { name: string }) {
  const stem = stemOf(name);
  const tail = name.slice(stem.length);
  if (!tail) return <span className='block truncate'>{name}</span>;
  return (
    <span className='flex min-w-0'>
      <span className='min-w-0 truncate'>{stem}</span>
      <span className='flex-none'>{tail}</span>
    </span>
  );
}
