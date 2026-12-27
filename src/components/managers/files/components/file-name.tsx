import { stemOf } from '../utils/format';

/**
 * A file's name as it is called, extension included: a long name loses its middle, never its
 * extension («lekalo-anya-compet….html») — the type is read from the name, not from a badge.
 */
export function FileName({ name }: { name: string }) {
  return <NameWithSuffix name={name} stem={stemOf(name)} />;
}

/** Keep the end of similar names visible while the middle gives way. */
export function NameWithSuffix({ name, stem = name }: { name: string; stem?: string }) {
  // Keep the distinguishing suffix of export batches (e.g. …-012.dxf).
  // Count code points so that the split cannot cut a surrogate pair in half.
  const letters = Array.from(stem);
  const head = letters.length > 12 ? letters.slice(0, -5).join('') : stem;
  const tail = name.slice(head.length);
  if (!tail) return <span className='block truncate'>{name}</span>;
  return (
    <span className='flex min-w-0'>
      <span className='min-w-0 overflow-hidden text-ellipsis whitespace-pre'>{head}</span>
      <span className='max-w-full flex-none overflow-hidden text-ellipsis whitespace-pre'>
        {tail}
      </span>
    </span>
  );
}
