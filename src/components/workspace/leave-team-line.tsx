import { Avatar, Text } from 'ui';

/**
 * The body of the `leave` sheet, on the people screen and in my profile alike (profile mockup):
 * the team's mark · its name · what the caller gives up (`admin`, the zones, or `team`).
 */
export function LeaveTeamLine({ teamName, word }: { teamName: string; word: string }) {
  return (
    <span className='flex min-w-0 items-center gap-2 py-1'>
      <Avatar name={teamName} size={20} />
      <Text component='span' className='min-w-0 truncate'>
        {teamName}
      </Text>
      <Text component='span' variant='label'>
        {word}
      </Text>
    </span>
  );
}
