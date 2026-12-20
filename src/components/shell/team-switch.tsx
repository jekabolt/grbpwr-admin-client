import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { TeamRef } from 'api/proto-http/auth';
import {
  invitePath,
  listOwnInvites,
  listOwnTeams,
  openOwnTeam,
  openTeams,
} from 'components/auth/bridge';
import { TeamMark } from 'components/auth/logo-step';
import { ROUTES } from 'constants/routes';
import { goToUrl, rootUrl } from 'lib/host';
import { cn } from 'lib/utility';
import { useWorkspace } from 'lib/workspace/use-workspace';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AddDoor, Button, ChevronDownIcon, GenericPopover, Loader } from 'ui';

// The team host's name in the header opens the list (mockup «аккаунт в том же списке», path home
// «команда первой строкой»): this team first, filled, back to its home; the person's other teams,
// a hand-off away without a password; the teams they are invited to, each with `join` (on the site:
// a full sign-in there, then in); `new workspace`; then `my profile` and `log out`, which live
// only here. The list comes over the bridge (components/auth/bridge.ts, listOwnTeams), asked when
// the pointer or focus reaches the name, so it is usually there by the click.

const ROW =
  'flex w-full min-w-0 items-center gap-2.5 px-2 py-1 text-left min-h-8 max-lg:min-h-11 outline-none';
// a row reached from the keyboard looks like a row under the pointer: the quiet fill, no ring
const PRESS = 'cursor-pointer hover:bg-pageBg focus-visible:bg-pageBg';
// the kit's team square, at the 20px of a list row (TeamMark has no row size of its own)
// (a picture keeps 3px of air; the letter is the mockup's 10px: 5 of the mark's 10 units)
const MARK =
  'flex size-5 flex-none [&>span]:size-full [&>span:has(img)]:p-0.75 [&_text]:text-[5px]';
// the mockup's `+ new workspace`: a row of the list (its size and height), the `+` in the marks'
// column and the noun under the names (the door draws the `+` as text, about 7px at this size)
// (from the keyboard it inks like under the pointer; the kit's ring stays out of this list)
const DOOR = cn(
  'mt-1 min-h-8 gap-4 py-1 pl-3.5 text-textBaseSize tracking-normal max-lg:min-h-11',
  'outline-none focus-visible:border-textColor focus-visible:text-textColor',
);
const RULE = <div className='my-1 border-t border-hairline' role='separator' />;
// the bridged root lasts at most an hour: ask again well before it ends
const FRESH_MS = 20 * 60_000;
const OWN_TEAMS_KEY = ['own-teams'] as const;

function Mark({ name, logo, on }: { name: string; logo?: string; on?: boolean }) {
  return (
    <span className={cn(MARK, on && '[&>span]:border-bgColor')}>
      <TeamMark src={logo || undefined} letter={name} />
    </span>
  );
}

export function TeamSwitch({ onLogOut }: { onLogOut: () => void }) {
  const { workspace, slug } = useWorkspace();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [wanted, setWanted] = useState(false);
  const [opening, setOpening] = useState('');
  const list = useQuery({
    queryKey: [...OWN_TEAMS_KEY, slug],
    queryFn: () => listOwnTeams(),
    enabled: wanted && !!slug,
    staleTime: FRESH_MS,
    gcTime: FRESH_MS,
    retry: false,
    refetchOnWindowFocus: false,
  });
  // the invites after the teams: the teams' rows do not wait for them
  const root = list.data?.root;
  const invited = useQuery({
    queryKey: [...OWN_TEAMS_KEY, slug, 'invites', root],
    queryFn: () => listOwnInvites(root ?? ''),
    enabled: !!root,
    staleTime: FRESH_MS,
    gcTime: FRESH_MS,
    retry: false,
    refetchOnWindowFocus: false,
  });
  // a page the browser kept (Back from a team) comes back as it left: nothing is opening any more
  useEffect(() => {
    const back = (e: PageTransitionEvent) => {
      if (e.persisted) setOpening('');
    };
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, []);
  const want = () => setWanted(true);
  const name = workspace?.name ?? '';
  const close = () => setOpen(false);

  const enter = async (t: TeamRef) => {
    if (opening || !list.data || !t.slug) return;
    setOpening(t.slug);
    try {
      goToUrl(await openOwnTeam(list.data.root, t.slug));
    } catch {
      // the root session ended or the server refused: the site's list, through the bridge
      setOpening('');
      void openTeams();
    }
  };

  const others = (list.data?.teams ?? []).filter((t) => t.slug && t.slug !== slug);
  const invites = (invited.data ?? []).filter((t) => t.slug && t.slug !== slug);
  // the join is the site's (a full sign-in there): the header's root is the bridge's, list-only
  // (the site's card: nothing is opening here, the tab just leaves)
  const join = (to: string) => {
    if (!to || opening) return;
    goToUrl(rootUrl(invitePath(to)));
  };

  return (
    <GenericPopover
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) return;
        want();
        if (list.isStale && !list.isFetching && list.data) void list.refetch();
      }}
      noTail
      triggerProps={{
        className: cn(
          'flex min-w-0 cursor-pointer items-center gap-1 border border-transparent px-2.5 py-1 text-textBaseSize',
          'hover:border-borderColor data-[state=open]:border-textColor',
          'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-textColor',
        ),
        onPointerEnter: want,
        onFocus: want,
      }}
      contentProps={{
        align: 'center',
        sideOffset: 10,
        className: 'w-[calc(100vw-1.25rem)] lg:w-auto lg:min-w-62',
      }}
      openElement={() => (
        <>
          <span className='min-w-0 truncate'>{name}</span>
          {/* the mockup's caret stays down; the frame says it is open */}
          <ChevronDownIcon aria-hidden className='size-3 flex-none opacity-50' />
        </>
      )}
    >
      <div className='-mx-1 -my-0.5 flex flex-col' aria-busy={!!opening || undefined}>
        <Link
          to='/'
          aria-current='true'
          className={cn(ROW, 'bg-textColor text-bgColor')}
          onClick={close}
        >
          <Mark name={name} logo={workspace?.logoUrl} on />
          <span className='min-w-0 flex-1 truncate'>{name}</span>
        </Link>
        {others.map((t) => {
          const label = t.name || t.slug || '';
          if (!t.ready || t.awaitingApproval)
            return (
              <div key={t.slug} className={cn(ROW, 'text-labelColor')}>
                <Mark name={label} logo={t.logoUrl} />
                <span className='min-w-0 flex-1 truncate'>{label}</span>
              </div>
            );
          return (
            <Button
              key={t.slug}
              variant='simpleReverse'
              className={cn(ROW, PRESS, opening && opening !== t.slug && 'opacity-50')}
              disabled={!!opening}
              onClick={() => void enter(t)}
            >
              <Mark name={label} logo={t.logoUrl} />
              <span className='min-w-0 flex-1 truncate'>{label}</span>
            </Button>
          );
        })}
        {invites.map((t) => {
          const label = t.name || t.slug || '';
          return (
            <div key={`invite-${t.slug}`} className={ROW}>
              <Mark name={label} logo={t.logoUrl} />
              <span className='min-w-0 flex-1 truncate'>{label}</span>
              <Button
                variant='main'
                size='xs'
                className='flex-none px-2 !normal-case !tracking-normal'
                disabled={!!opening}
                onClick={() => join(t.slug ?? '')}
              >
                join
              </Button>
            </div>
          );
        })}
        {list.isPending && wanted && <Loader />}
        {list.isError && (
          <Button
            variant='simpleReverse'
            className={cn(ROW, PRESS)}
            onClick={() => void openTeams()}
          >
            workspaces
          </Button>
        )}
        <AddDoor lowercase className={DOOR} onClick={() => goToUrl(rootUrl('/new'))}>
          <span className='min-w-0 truncate'>new workspace</span>
        </AddDoor>
        {RULE}
        <Link to={ROUTES.me} className={cn(ROW, PRESS)} onClick={close}>
          my profile
        </Link>
        <Button
          variant='simpleReverse'
          className={cn(ROW, PRESS)}
          onClick={() => {
            close();
            // the root session it holds goes with this one
            queryClient.removeQueries({ queryKey: OWN_TEAMS_KEY });
            onLogOut();
          }}
        >
          log out
        </Button>
      </div>
    </GenericPopover>
  );
}
