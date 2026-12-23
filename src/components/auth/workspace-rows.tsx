import type { InvitedTeam, TeamRef } from 'api/proto-http/auth';
import { cn } from 'lib/utility';
import { Button } from 'ui';
import { TeamMark } from './logo-step';

export const WORKSPACE_PRESS = 'cursor-pointer hover:bg-pageBg focus-visible:bg-pageBg';

// The header and the first workspace choice use the same list. Only the
// latter needs role and provisioning details alongside the names.
export function WorkspaceRows({
  teams,
  invites,
  className,
  opening,
  details,
  onOpen,
  onInvite,
}: {
  teams: TeamRef[];
  invites: InvitedTeam[];
  className: string;
  opening: string;
  details?: boolean;
  onOpen: (slug: string) => void;
  onInvite: (slug: string) => void;
}) {
  return (
    <>
      {teams.map(({ slug, name, logoUrl, role, ready, awaitingApproval }) => {
        if (!slug) return null;
        const label = name || slug;
        const waiting = awaitingApproval ? 'awaiting approval' : !ready ? 'preparing' : '';
        const content = (
          <>
            <TeamMark size='row' letter={label} src={logoUrl} />
            <span className='min-w-0 flex-1 truncate' title={label}>
              {label}
            </span>
            {details && <span className='text-micro text-labelColor'>{waiting || role}</span>}
          </>
        );
        return waiting ? (
          <div key={slug} className={cn(className, 'text-labelColor')}>
            {content}
          </div>
        ) : (
          <Button
            key={slug}
            variant='simpleReverse'
            className={cn(className, WORKSPACE_PRESS, opening && opening !== slug && 'opacity-50')}
            disabled={!!opening}
            onClick={() => onOpen(slug)}
          >
            {content}
          </Button>
        );
      })}
      {invites.map(({ slug, name, logoUrl }) => {
        if (!slug) return null;
        const label = name || slug;
        return (
          <div key={`invite-${slug}`} className={className}>
            <TeamMark size='row' letter={label} src={logoUrl} />
            <span className='min-w-0 flex-1 truncate' title={label}>
              {label}
            </span>
            <Button
              variant='main'
              size='xs'
              className='flex-none px-2 !normal-case !tracking-normal'
              disabled={!!opening}
              onClick={() => onInvite(slug)}
            >
              join
            </Button>
          </div>
        );
      })}
    </>
  );
}
