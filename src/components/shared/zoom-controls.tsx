import type { ComponentType, ReactNode } from 'react';
import { Button, MinusIcon, PlusIcon } from 'ui';

type StepProps = {
  'aria-label': string;
  className: string;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
};

/** Keep both steps together when the parent toolbar wraps. The viewer owns its
 * dark button skin and each surface owns its zoom limits and optional readout. */
export function ZoomControls({
  onZoomOut,
  onZoomIn,
  canZoomOut = true,
  canZoomIn = true,
  action: Action,
  children,
}: {
  onZoomOut: () => void;
  onZoomIn: () => void;
  canZoomOut?: boolean;
  canZoomIn?: boolean;
  action?: ComponentType<StepProps>;
  children?: ReactNode;
}) {
  const step = (increase: boolean) => {
    const Icon = increase ? PlusIcon : MinusIcon;
    const props: StepProps = {
      'aria-label': increase ? 'Zoom in' : 'Zoom out',
      className:
        'flex size-8 shrink-0 items-center justify-center p-0 [@media(pointer:coarse)]:size-11',
      disabled: increase ? !canZoomIn : !canZoomOut,
      onClick: increase ? onZoomIn : onZoomOut,
      children: <Icon aria-hidden className='size-4' />,
    };
    return Action ? <Action {...props} /> : <Button variant='secondary' size='sm' {...props} />;
  };
  return (
    <span className='inline-flex shrink-0 items-center gap-1'>
      {step(false)}
      {children}
      {step(true)}
    </span>
  );
}
