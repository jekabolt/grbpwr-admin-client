'use client';

import Text from './text';
import { Progress } from './progress';

interface LoaderProps {
  type?: 'default' | 'order-processing' | 'overlay';
  reverse?: boolean;
  children?: React.ReactNode;
  label?: string;
}

export function Loader({ type = 'default', reverse = false, children, label }: LoaderProps) {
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
    <div className='flex w-full min-w-0 flex-col items-center justify-center gap-1 p-2'>
      {label && (
        <Text
          component='span'
          variant='label'
          size='micro'
          className='text-center [overflow-wrap:anywhere]'
          aria-hidden
        >
          {label}
        </Text>
      )}
      <Progress label={label} reverse={reverse} className='h-0.5 max-w-44' />
    </div>
  );
}
