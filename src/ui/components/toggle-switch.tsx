import { Label } from '@radix-ui/react-label';
import * as Switch from '@radix-ui/react-switch';
import { useId } from 'react';

import Text from './text';

export function ToggleSwitch({
  checked = false,
  label,
  disabled,
  invalid,
  onCheckedChange,
}: {
  checked?: boolean;
  label?: string;
  disabled?: boolean;
  /** The last write of this switch was refused; the reason stands in the caller's line. */
  invalid?: boolean;
  onCheckedChange?: (checked: boolean) => void;
}) {
  const id = useId();

  return (
    <div className='flex items-start gap-5'>
      <Switch.Root
        id={id}
        checked={checked}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        onCheckedChange={onCheckedChange}
        // off: an empty track with an empty square on the left; on: the black square on the right
        className='relative mt-0.5 h-3 w-6 shrink-0 cursor-pointer border border-textColor bg-bgColor focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-textColor'
      >
        <Switch.Thumb className='block h-2 w-2 translate-x-0.5 border border-textColor bg-bgColor data-[state=checked]:translate-x-3 data-[state=checked]:bg-textColor' />
      </Switch.Root>
      {label && (
        <Label htmlFor={id} className='min-w-0 flex-1'>
          <Text className='break-words'>{label}</Text>
        </Label>
      )}
    </div>
  );
}
