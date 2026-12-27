'use client';

import { Progress } from './progress';

interface LoaderProps {
  type?: 'default' | 'order-processing' | 'overlay';
  reverse?: boolean;
  children?: React.ReactNode;
}

export function Loader({ type = 'default', reverse = false, children }: LoaderProps) {
  if (type === 'overlay') {
    return (
      <span className='relative block w-full'>
        {children}
        <span aria-hidden className='pointer-events-none absolute inset-x-0 -bottom-1'>
          <Progress reverse={reverse} className='h-0.5' />
        </span>
      </span>
    );
  }

  return (
    <div className='flex w-full justify-center p-2'>
      <Progress reverse={reverse} className='h-0.5 max-w-44' />
    </div>
  );
}
