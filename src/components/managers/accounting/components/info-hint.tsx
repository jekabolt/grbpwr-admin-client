import { cn } from 'lib/utility';
import { ReactNode } from 'react';
import { GenericPopover } from 'ui';

type Props = {
  children: ReactNode;
  label: string;
  caveat?: boolean;
};

// Both the trigger and the portal can bubble clicks to a journal row.
export function InfoHint({ children, label, caveat }: Props) {
  return (
    <GenericPopover
      title={label}
      triggerTooltip={label}
      noTail
      openElement={caveat ? '!' : '?'}
      triggerProps={{
        'aria-label': label,
        onClick: (event) => event.stopPropagation(),
        className: cn(
          'inline-flex size-8 shrink-0 cursor-help items-center justify-center self-center border align-middle text-control font-bold select-none [@media(pointer:coarse)]:size-11',
          caveat
            ? 'border-error text-error'
            : 'border-borderColor text-labelColor hover:border-textColor hover:text-textColor',
        ),
      }}
      contentProps={{
        'aria-label': label,
        onClick: (event) => event.stopPropagation(),
        align: 'center',
      }}
    >
      <span className='block text-textBaseSize whitespace-normal [overflow-wrap:anywhere]'>
        {children}
      </span>
    </GenericPopover>
  );
}
