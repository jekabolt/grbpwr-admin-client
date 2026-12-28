import { cn } from 'lib/utility';
import { Button, Text } from 'ui';

export function LoadError({
  subject,
  retry,
  className,
}: {
  subject: string;
  retry: () => void;
  className?: string;
}) {
  return (
    <div
      role='alert'
      className={cn('flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1', className)}
    >
      <Text variant='error' size='micro' component='span'>
        could not load {subject}
      </Text>
      <Button
        type='button'
        variant='underline'
        size='sm'
        className='ui-menu-row'
        onClick={(event) => {
          event.stopPropagation();
          retry();
        }}
      >
        retry
      </Button>
    </div>
  );
}
