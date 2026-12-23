import { useQuery } from '@tanstack/react-query';
import type { TeamRef } from 'api/proto-http/auth';
import { authService } from 'api/api';
import { invitePath } from 'components/auth/root-next';
import { newWorkspacePath } from 'components/auth/last-team';
import { TeamMark } from 'components/auth/logo-step';
import { ROUTES } from 'constants/routes';
import { goToUrl, rootUrl, teamUrl } from 'lib/host';
import { cn } from 'lib/utility';
import { useWorkspace } from 'lib/workspace/use-workspace';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { WorkspaceAvatar, WorkspaceTag } from './workspace-avatar';
import { AddDoor, Button, CheckIcon, ChevronDownIcon, GenericPopover, Loader } from 'ui';

const ROW = 'flex w-full min-w-0 items-center gap-2.5 px-2 py-1 text-left min-h-8 max-lg:min-h-11';
// a row reached from the keyboard looks like a row under the pointer: the quiet fill
const PRESS = 'cursor-pointer hover:bg-pageBg focus-visible:bg-pageBg';
// the kit's team square, at the 20px of a list row (TeamMark has no row size of its own)
// (a picture keeps 3px of air; the letter is the mockup's 10px: 5 of the mark's 10 units)
const MARK =
  'flex size-5 flex-none [&>span]:size-full [&>span:has(img)]:p-0.75 [&_text]:text-[5px]';
// the mockup's `+ new workspace`: a row of the list (its size and height), the `+` in the marks'
// column and the noun under the names (the door draws the `+` as text, about 7px at this size)
// (from the keyboard it inks like under the pointer)
const DOOR = cn(
  'mt-1 min-h-8 gap-4 py-1 pl-3.5 text-textBaseSize tracking-normal max-lg:min-h-11',
  'focus-visible:border-textColor focus-visible:text-textColor',
);
const FRESH_MS = 20 * 60_000;
const OWN_TEAMS_KEY = ['own-teams'] as const;

function Mark({ name, logo, on }: { name: string; logo?: string; on?: boolean }) {
  return (
    <span className={cn(MARK, on && '[&>span]:border-bgColor')}>
      <TeamMark src={logo || undefined} letter={name} />
    </span>
  );
}

export function TeamSwitch({
  onLogOut,
  inline,
  preview,
  onNavigate,
}: {
  onLogOut: () => void;
  inline?: boolean;
  preview?: number;
  onNavigate?: () => void;
}) {
  const { workspace, slug } = useWorkspace();
  const [open, setOpen] = useState(false);
  const home = useRef<HTMLAnchorElement>(null);
  const [menuOffset, setMenuOffset] = useState(0);
  const [wanted, setWanted] = useState(false);
  const [opening, setOpening] = useState('');
  const list = useQuery({
    queryKey: [...OWN_TEAMS_KEY, slug],
    queryFn: () => authService.ListMyTeams({}),
    enabled: (inline || wanted) && !!slug,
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
  const close = () => {
    setOpen(false);
    onNavigate?.();
  };

  const enter = (t: TeamRef) => {
    if (opening || !t.slug) return;
    setOpening(t.slug);
    goToUrl(teamUrl(t.slug));
  };

  const others = (list.data?.teams ?? []).filter((t) => t.slug && t.slug !== slug);
  const invites = (list.data?.invites ?? []).filter((t) => t.slug && t.slug !== slug);
  const join = (to: string) => {
    if (!to || opening) return;
    goToUrl(rootUrl(invitePath(to)));
  };

  const createWorkspace = () => goToUrl(rootUrl(newWorkspacePath()));
  const row = inline ? ROW : cn(ROW, 'min-h-9');
  const projectRow = inline ? row : cn(row, 'gap-4 pl-3.5');
  const projects = (
    <div className='flex min-w-0 flex-col' aria-busy={!!opening || undefined}>
      <Link
        to={ROUTES.main}
        aria-current='true'
        className={cn(projectRow, inline ? 'bg-textColor text-bgColor' : PRESS)}
        onClick={close}
      >
        <Mark name={name} logo={workspace?.logoUrl} on={inline} />
        <span className='min-w-0 flex-1 truncate'>{name}</span>
        {!inline && <CheckIcon aria-hidden className='size-4 shrink-0' />}
      </Link>
      {others.map((t) => {
        const label = t.name || t.slug || '';
        if (!t.ready || t.awaitingApproval)
          return (
            <div key={t.slug} className={cn(projectRow, 'text-labelColor')}>
              <Mark name={label} logo={t.logoUrl} />
              <span className='min-w-0 flex-1 truncate'>{label}</span>
            </div>
          );
        return (
          <Button
            key={t.slug}
            variant='simpleReverse'
            className={cn(projectRow, PRESS, opening && opening !== t.slug && 'opacity-50')}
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
          <div key={`invite-${t.slug}`} className={projectRow}>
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
      {list.isPending && (inline || wanted) && <Loader />}
      {list.isError && (
        <Button
          variant='simpleReverse'
          className={cn(row, PRESS)}
          onClick={() => goToUrl(rootUrl())}
        >
          workspaces
        </Button>
      )}
      {inline ? (
        <AddDoor lowercase className={DOOR} onClick={createWorkspace}>
          <span className='min-w-0 truncate'>new workspace</span>
        </AddDoor>
      ) : (
        <Button variant='simpleReverse' className={cn(row, PRESS)} onClick={createWorkspace}>
          <span aria-hidden className='w-8 shrink-0 text-center'>
            +
          </span>
          new workspace
        </Button>
      )}
      <Button
        variant='simpleReverse'
        className={cn(row, PRESS, !inline && 'mt-1.5 border-t border-hairline pt-2.5 pb-1.5')}
        onClick={() => {
          close();
          onLogOut();
        }}
      >
        {!inline && (
          <span aria-hidden className='w-8 shrink-0 text-center'>
            →
          </span>
        )}
        log out
      </Button>
    </div>
  );
  if (inline) return projects;
  return (
    <div className='flex min-w-0 max-w-52 items-center'>
      <Link
        ref={home}
        to={ROUTES.main}
        onClick={close}
        aria-label={`home, ${name || slug}`}
        className='group flex h-10 min-w-0 items-center gap-2 pl-2.5'
      >
        <WorkspaceAvatar size={24} preview={preview} />
        <span className='truncate font-bold group-hover:underline'>{name || slug}</span>
      </Link>
      <GenericPopover
        open={open}
        onOpenChange={(v) => {
          setOpen(v);
          if (!v) return;
          // Radix anchors to the chevron. Centre the panel under the entire project switch.
          setMenuOffset(-(home.current?.offsetWidth ?? 0) / 2);
          want();
          if (list.isStale && !list.isFetching && list.data) void list.refetch();
        }}
        noTail
        className='w-64 border-borderColor shadow-none [&>div]:max-h-[calc(var(--radix-popper-available-height)-1rem)]'
        triggerProps={{
          className: 'group grid size-9 shrink-0 cursor-pointer place-items-center',
          'aria-label': 'projects and profile',
          title: 'projects and profile',
          onPointerEnter: want,
          onFocus: want,
        }}
        contentProps={{
          align: 'center',
          style: { left: menuOffset },
          sideOffset: 10,
          'aria-label': 'projects and profile',
        }}
        openElement={() => (
          <ChevronDownIcon
            aria-hidden
            className='size-3 flex-none opacity-60 motion-safe:transition group-hover:opacity-100 group-focus-visible:opacity-100 group-data-[state=open]:rotate-180 group-data-[state=open]:opacity-100'
          />
        )}
      >
        <div className='workspace-projects'>
          <Link
            to={ROUTES.me}
            onClick={close}
            className={cn(row, PRESS, 'mb-1.5 border-b border-hairline pt-1.5 pb-3')}
          >
            <WorkspaceAvatar size={32} preview={preview} />
            <span className='flex min-w-0 flex-1 flex-col gap-0.5'>
              <span>my profile</span>
              <WorkspaceTag />
            </span>
            <span aria-hidden className='w-4 text-center'>
              ↗
            </span>
          </Link>
          {projects}
        </div>
      </GenericPopover>
    </div>
  );
}
