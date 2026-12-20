import type { TeamJoinRequest } from 'api/proto-http/admin';
import { Button, Close, Text } from 'ui';
import { PEOPLE_LINE } from './person-line';
import { END_CELL } from './person-parts';

// One request by the join link (mockup v7.4): address · `approve` · the cross in the block's
// right column. No role here: an approved person joins as `team`, changed later in their dots.

export function JoinRequestRow({
  request,
  error,
  approving,
  onApprove,
  onDecline,
}: {
  request: TeamJoinRequest;
  error?: string;
  approving: boolean;
  onApprove: () => void;
  onDecline: () => void;
}) {
  return (
    <div className={PEOPLE_LINE}>
      <span className='min-w-0 truncate'>{request.email}</span>
      <span className='flex items-center gap-2'>
        {error && (
          <Text
            component='span'
            size='micro'
            variant='errorLabel'
            className='whitespace-nowrap'
            role='alert'
          >
            {error}
          </Text>
        )}
        <Button
          variant='main'
          type='button'
          className='h-[1.625rem] whitespace-nowrap px-3'
          disabled={approving}
          onClick={onApprove}
        >
          approve
        </Button>
      </span>
      <span className={END_CELL}>
        <Close aria-label='decline' disabled={approving} onClick={onDecline} />
      </span>
    </div>
  );
}
