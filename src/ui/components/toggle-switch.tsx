import { Label } from '@radix-ui/react-label';
import * as Switch from '@radix-ui/react-switch';
import { useId, useState } from 'react';

import Text from './text';

const THUMB = [
  // off: an empty square on the left; on: the black square on the right
  'block h-2 w-2 translate-x-0.5 border border-textColor bg-bgColor',
  'data-[state=checked]:translate-x-3 data-[state=checked]:bg-textColor',
  // held down (pointer or space): a 12×8 strip against its own edge; a disabled switch stays put
  'group-enabled/switch:group-active/switch:w-3',
  'group-enabled/switch:group-active/switch:data-[state=checked]:translate-x-2',
  // slide and fill in 160ms, stretch in 100ms; none of it under reduced motion
  'motion-safe:data-moving:transition-[translate,width,background-color]',
  'motion-safe:data-moving:duration-[160ms] motion-safe:data-moving:ease-[cubic-bezier(0.2,0,0,1)]',
  'motion-safe:data-moving:group-active/switch:duration-100',
].join(' ');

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
  // Motion starts with the first press on this switch or its label, so a value that lands after
  // the first paint (a form reset, a late query) puts the square in place without a slide.
  const [moving, setMoving] = useState(false);
  const arm = () => {
    if (!moving) setMoving(true);
  };

  return (
    <div
      className='flex items-start gap-5 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:items-center [@media(pointer:coarse)]:gap-0'
      onPointerDown={arm}
      onKeyDown={arm}
    >
      <Switch.Root
        id={id}
        checked={checked}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        onCheckedChange={onCheckedChange}
        className='group/switch relative mt-0.5 h-3 w-6 shrink-0 cursor-pointer border border-textColor bg-bgColor [@media(pointer:coarse)]:mt-0 [@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:-inset-y-[17px] [@media(pointer:coarse)]:after:-inset-x-px'
      >
        <Switch.Thumb data-moving={moving || undefined} className={THUMB} />
      </Switch.Root>
      {label && (
        <Label
          htmlFor={id}
          className='min-w-0 flex-1 [@media(pointer:coarse)]:flex [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:items-center [@media(pointer:coarse)]:pl-5'
        >
          <Text className='break-words'>{label}</Text>
        </Label>
      )}
    </div>
  );
}
