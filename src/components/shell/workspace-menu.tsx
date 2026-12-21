import { refreshGaze } from 'components/people/pattern-gaze';
import { HOME_INBOX, isActiveRoute, ROUTES } from 'constants/routes';
import { useWorkspace } from 'lib/workspace/use-workspace';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from 'ui';
import { Link, useLocation } from 'react-router-dom';
import { InboxLink } from './inbox-link';
import { useMobileGroups } from './MobileNavMenu';
import { TeamSwitch } from './team-switch';
import { WorkspaceAvatar, WorkspaceTag } from './workspace-avatar';
import './workspace-menu.css';

// Keep the core destinations in a stable order even when another route is active.
const primary = [
  ROUTES.main,
  ROUTES.techCards,
  ROUTES.tasks,
  ROUTES.models,
  ROUTES.fittings,
  ROUTES.materials,
  ROUTES.productionRuns,
  ROUTES.files,
];
const rank = (route: string) => {
  const index = primary.findIndex((key) => key === route);
  return index < 0 ? primary.length : index;
};

export function WorkspaceMenu({
  onLogOut,
  onSearch,
  preview,
}: {
  onLogOut: () => void;
  onSearch: () => void;
  preview?: number;
}) {
  const { name, slug, readOnly } = useWorkspace();
  const { pathname, hash } = useLocation();
  // On team hosts /main is the workspace overview, independent of the analytics feature.
  const sections = useMobileGroups()
    .flatMap((group) => group.items)
    .filter((item) => item.route !== ROUTES.main)
    .concat({ route: ROUTES.main, label: 'home' })
    .map((item) => (item.route === ROUTES.files ? { ...item, label: 'files' } : item))
    .sort((a, b) => rank(a.route) - rank(b.route));
  const inbox = pathname === ROUTES.inbox || pathname + hash === HOME_INBOX;
  const current = inbox ? undefined : sections.find((item) => isActiveRoute(pathname, item.route));
  const title = pathname === ROUTES.me ? 'my profile' : inbox ? 'inbox' : current?.label || 'menu';
  const [open, setOpen] = useState(false);
  const [projects, setProjects] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => setOpen(false);
  useEffect(close, [pathname, hash]);
  // Reduced motion skips the transition events that normally update the gaze.
  useLayoutEffect(refreshGaze, [open]);
  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [open]);

  return (
    <>
      <div
        aria-hidden
        className='workspace-veil fixed inset-0 z-[var(--z-nav)] print:hidden'
        data-open={open}
        onClick={close}
      />
      <nav
        aria-label='workspace'
        style={
          {
            '--rows': Math.max(5, Math.min(sections.length, primary.length + 1)),
          } as React.CSSProperties
        }
        data-open={open}
        className='workspace-menu fixed inset-x-2.5 top-2 z-[var(--z-nav)] overflow-hidden border border-borderColor bg-bgColor text-textColor print:hidden'
        onBlur={(e) => {
          if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) close();
        }}
      >
        <Link
          to={ROUTES.me}
          inert={!open}
          className='workspace-portrait'
          aria-label='my profile'
          onClick={close}
        >
          <span className='workspace-face'>
            <WorkspaceAvatar size={120} preview={preview} />
          </span>
        </Link>
        <Link
          className='workspace-name group text-left leading-4.5'
          to={ROUTES.main}
          inert={!open}
          aria-label={`home, ${name || slug}`}
          onClick={close}
        >
          <span className='block truncate font-bold group-hover:underline'>{name || slug}</span>
          <span className='workspace-role block truncate text-labelColor'>
            {readOnly ? 'read only' : <WorkspaceTag />}
          </span>
        </Link>
        <div className='flex h-11.5 items-center pr-1.5'>
          <Button
            ref={trigger}
            type='button'
            aria-expanded={open}
            aria-controls='workspace-navigation'
            aria-label={open ? 'close menu' : `open menu, ${name || slug}, ${title}`}
            className='workspace-toggle !flex h-full min-w-0 flex-1 cursor-pointer items-center after:h-4 after:border-r after:border-hairline'
            onClick={() => {
              if (!open) setProjects(false);
              setOpen(!open);
            }}
          >
            <span className='workspace-page flex min-w-0 flex-1 items-center justify-center gap-2 border-l border-hairline px-2 leading-4'>
              <span className='truncate'>{open ? 'close' : title}</span>
              <span
                aria-hidden
                className='motion-safe:transition-transform motion-safe:duration-300'
              >
                ↓
              </span>
            </span>
          </Button>
          <div className='workspace-tools flex items-center'>
            <Button
              type='button'
              className='!grid size-11 cursor-pointer place-items-center hover:bg-pageBg'
              aria-label='search'
              onClick={() => {
                close();
                onSearch();
              }}
            >
              <svg
                width='16'
                height='16'
                viewBox='0 0 16 16'
                aria-hidden='true'
                stroke='currentColor'
                strokeWidth='1.5'
                strokeLinecap='square'
                fill='none'
              >
                <path d='M4.25 1.75h4.5l2.5 2.5v4.5l-2.5 2.5h-4.5l-2.5-2.5v-4.5zM10 10l4.25 4.25' />
              </svg>
            </Button>
            <InboxLink icon onClick={close} />
          </div>
        </div>
        <div id='workspace-navigation' inert={!open} className='workspace-navigation'>
          <div className='flex min-w-0 flex-col justify-end'>
            <Link
              to={ROUTES.me}
              className='workspace-row'
              aria-current={!projects && pathname === ROUTES.me ? 'page' : undefined}
              onClick={close}
            >
              my profile <span aria-hidden>↗</span>
            </Link>
            <Button
              type='button'
              className='workspace-row'
              aria-controls='workspace-sections'
              onClick={() => setProjects(!projects)}
            >
              {projects ? 'sections' : 'projects'} <span aria-hidden>⇄</span>
            </Button>
          </div>
          <MenuList key={String(projects)} open={open}>
            {projects ? (
              <TeamSwitch inline onLogOut={onLogOut} onNavigate={close} />
            ) : (
              sections.map((item, index) => (
                <Link
                  key={item.route}
                  className='workspace-row'
                  aria-current={item === current ? 'page' : undefined}
                  to={item.route}
                  onClick={close}
                  style={{
                    transitionDelay: open ? Math.min(index, 4) * 18 + 50 + 'ms' : undefined,
                  }}
                >
                  {item.label}
                  {item === current && <span aria-hidden>✓</span>}
                </Link>
              ))
            )}
          </MenuList>
        </div>
      </nav>
    </>
  );
}

// A full last row looks like the end of the menu on iOS. Offer a visible way to
// page through long lists, including in landscape and after projects load.
function MenuList({ open, children }: { open: boolean; children: ReactNode }) {
  const list = useRef<HTMLDivElement>(null);
  const [direction, setDirection] = useState<'more' | 'top' | null>(null);
  useLayoutEffect(() => {
    const el = list.current;
    if (!open || !el) return;
    el.scrollTo({ top: 0, behavior: 'instant' });
    const measure = () => {
      const room = el.parentElement!.clientHeight;
      const end = el.scrollHeight - el.clientHeight;
      setDirection(el.scrollHeight <= room ? null : el.scrollTop >= end - 1 ? 'top' : 'more');
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    el.addEventListener('scroll', measure);
    measure();
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', measure);
    };
  }, [open]);

  return (
    <div className='flex min-h-0 flex-col'>
      <div
        ref={list}
        id='workspace-sections'
        className='workspace-sections min-h-0 flex-1 overflow-y-auto overscroll-contain motion-safe:scroll-smooth'
      >
        {children}
      </div>
      {direction && (
        <Button
          className='workspace-row shrink-0 text-labelColor'
          aria-controls='workspace-sections'
          onClick={() => {
            const el = list.current;
            if (el) el.scrollTo({ top: direction === 'top' ? 0 : el.scrollTop + el.clientHeight });
          }}
        >
          {direction} <span aria-hidden>{direction === 'top' ? '↑' : '↓'}</span>
        </Button>
      )}
    </div>
  );
}
