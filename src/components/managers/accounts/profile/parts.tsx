import { useQuery } from '@tanstack/react-query';
import { authService } from 'api/api';
import { cn } from 'lib/utility';
import type { ReactNode } from 'react';
import { Text } from 'ui';

// Shared bits of the profile blocks: the two reads, the plain row (word · quiet · control) and
// the two button sizes the mockup draws.

export const myProfileKey = ['myProfile'] as const;
export const mySessionsKey = ['mySessions'] as const;

export function useMyProfile(staleTime = 0) {
  return useQuery({
    queryKey: myProfileKey,
    queryFn: () => authService.GetMyProfile({}),
    retry: false,
    staleTime,
  });
}

export function useMySessions(enabled: boolean) {
  return useQuery({
    queryKey: mySessionsKey,
    queryFn: () => authService.ListMySessions({}),
    retry: false,
    staleTime: 0,
    enabled,
  });
}

/** label · value: two columns from md, the label above the value on a phone. */
export function Line({
  label,
  top,
  children,
}: {
  label: ReactNode;
  top?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        'grid grid-cols-1 gap-1.5 py-2 first:pt-0 last:pb-0 md:grid-cols-[6rem_minmax(0,1fr)] md:items-center md:gap-3',
        top && 'md:items-start',
      )}
    >
      <Text
        component='span'
        variant='label'
        size='micro'
        className={cn(top && 'md:flex md:h-10 md:items-center')}
      >
        {label}
      </Text>
      {children}
    </div>
  );
}

/** word · quiet · control on one line; on a phone the quiet half drops under the word. */
export function PlainRow({
  word,
  quiet,
  control,
}: {
  word: ReactNode;
  quiet?: ReactNode;
  control?: ReactNode;
}) {
  return (
    <div className='grid min-h-10 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-hairline py-1 md:min-h-[2.125rem] [&+&]:border-t'>
      <span className='flex min-w-0 flex-col md:flex-row md:flex-wrap md:items-baseline md:gap-3'>
        <span className='whitespace-nowrap'>{word}</span>
        {quiet ? <span className='break-words text-labelColor'>{quiet}</span> : null}
      </span>
      {control ?? <span />}
    </div>
  );
}

export const PROFILE_FIELD = 'min-h-11 md:min-h-10';

export function SignInValue({ value, children }: { value: string; children?: ReactNode }) {
  return (
    <div
      className={cn(
        PROFILE_FIELD,
        'flex min-w-0 items-center gap-2 border border-borderColor bg-pageBg px-2 py-0.5',
      )}
    >
      <span className='min-w-0 flex-1 text-labelColor [overflow-wrap:anywhere]'>{value}</span>
      {children}
    </div>
  );
}

export const SIGN_IN_BUTTON = cn(
  PROFILE_FIELD,
  '!flex w-full cursor-pointer items-center justify-between border border-borderColor bg-bgColor px-2 hover:border-textColor focus-visible:border-textColor',
);

/** Size of the 26px block buttons (`log out`, `cancel`, `sign out others`, the block's action). */
export const BLOCK_BUTTON = 'h-[1.625rem] whitespace-nowrap px-3 max-md:h-10 max-md:flex-1';

/** Size of the 22px row buttons (`change`, `sign out`). */
export const ROW_BUTTON = 'h-[1.375rem] whitespace-nowrap px-2 text-micro tracking-label';

/** A refusal or a quiet state under a field or in a block foot. */
export function Note({ bad, children }: { bad?: boolean; children: ReactNode }) {
  return (
    <Text
      component='span'
      variant={bad ? 'errorLabel' : 'label'}
      size='micro'
      role={bad ? 'alert' : undefined}
    >
      {children}
    </Text>
  );
}

/**
 * label · value · actions on one line (the mockup's `ln`): the label is quiet, the value takes the
 * rest, small actions sit at the end. `device`: the label is the device in ink, wider; on a phone
 * the value goes under it. `top`: the label sits on the first line of a tall value.
 */
export function ActLine({
  label,
  value,
  actions,
  kind,
}: {
  label: ReactNode;
  value: ReactNode;
  actions?: ReactNode;
  kind?: 'device' | 'top';
}) {
  const device = kind === 'device';
  return (
    <div
      className={cn(
        'grid min-h-[2.375rem] min-w-0 items-center gap-x-2 py-1 md:gap-x-3 [&+&]:border-t [&+&]:border-hairline',
        device
          ? 'grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[8.75rem_minmax(0,1fr)_auto]'
          : 'grid-cols-[5rem_minmax(0,1fr)_auto] md:grid-cols-[6rem_minmax(0,1fr)_auto]',
        kind === 'top' && 'items-start',
      )}
    >
      {device ? (
        <span className='min-w-0 truncate'>{label}</span>
      ) : (
        <Text
          component='span'
          variant='label'
          size='micro'
          className={cn('min-w-0 truncate', kind === 'top' && 'pt-1.5')}
        >
          {label}
        </Text>
      )}
      <span
        className={cn(
          'flex min-w-0 flex-wrap items-center gap-2.5 break-words',
          device &&
            'col-start-1 row-start-2 text-micro md:col-start-auto md:row-start-auto md:text-textBaseSize',
        )}
      >
        {value}
      </span>
      <span
        className={cn(
          'flex items-center justify-end gap-3',
          device && 'col-start-2 row-span-2 row-start-1 md:col-start-auto md:row-span-1',
        )}
      >
        {actions}
      </span>
    </div>
  );
}

/** The quiet half of a value: grey, the same size. */
export function Quiet({ children }: { children: ReactNode }) {
  return <span className='text-labelColor'>{children}</span>;
}
