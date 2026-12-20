import { cn } from 'lib/utility';

import { SheetInput, SheetLink } from './sheet';

/**
 * An address already given, as a locked field in the grid with the others (owner's pick «полем в
 * форме», 19.12); `onChange` puts the same `change` word inside the field, at its right. A long
 * address ends in an ellipsis before that word; the whole of it is in the field's `title`.
 */
export function LockedEmail({ value, onChange }: { value: string; onChange?: () => void }) {
  const field = (
    <SheetInput
      type='email'
      name='email'
      value={value}
      title={value}
      autoComplete='username'
      disabled
      readOnly
      className={cn('truncate', onChange && 'pr-16')}
    />
  );
  if (!onChange) return field;
  return (
    <div className='relative'>
      {field}
      <span className='absolute inset-y-0 right-2 flex items-center'>
        <SheetLink onClick={onChange}>change</SheetLink>
      </span>
    </div>
  );
}
