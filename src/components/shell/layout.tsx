import { useMediaQuery } from 'components/managers/tasks/hooks/useMediaQuery';
import { AvatarPreview } from 'components/people/avatar-preview';
import { WorkspaceMenu } from './workspace-menu';
import { useQueryClient } from '@tanstack/react-query';
import { signOutDevice } from 'api/api';
import { clearAuthToken } from 'api/auth-headers';
import { checkSession } from 'api/session';
import { accountsKeys } from 'components/managers/accounts/utils/hooks';
import { ADMIN_GROUP, ROUTES } from 'constants/routes';
import { currentHost, isLekaloHost } from 'lib/host';
import { cn } from 'lib/utility';
import { useWorkspace } from 'lib/workspace/use-workspace';
import { FC, ReactNode, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useMatch, useNavigate } from 'react-router-dom';
import { Button, HeaderNote, Pill } from 'ui';
import { CommandPalette, PALETTE_KEY_HINT, useCommandPaletteShortcut } from './command-palette';
import { LeftSideNavMenu } from './left-side-nav-menu';
import { InboxLink } from './inbox-link';
import { NAV_ACTION, NavDropdownMenu } from './nav-dropdown-menu';
import { SnackBar } from './snackbar';
import { TeamSwitch } from './team-switch';

interface LayoutProps {
  children: ReactNode;
}

export const Layout: FC<LayoutProps> = ({ children }) => {
  const navigate = useNavigate();
  const [preview, setPreview] = useState<number>();
  const compact = useMediaQuery('(width < 64rem)');
  const [isNavOpen, setIsNavOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  useCommandPaletteShortcut(useCallback(() => setPaletteOpen(true), []));

  const queryClient = useQueryClient();
  const { workspace, gate } = useWorkspace();
  const lekalo = isLekaloHost();
  const team = currentHost().kind === 'team';
  const { pathname } = useLocation();
  const patternEditor = Boolean(useMatch(ROUTES.lekalo));

  // Extend only the editor behind Safari's controls. Restore the original
  // viewport when navigating to a screen that expects automatic insets.
  useLayoutEffect(() => {
    if (!patternEditor) return;
    const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (!viewport || viewport.content.includes('viewport-fit')) return;
    const original = viewport.content;
    viewport.content = original + ', viewport-fit=cover';
    return () => {
      viewport.content = original;
    };
  }, [patternEditor]);

  const title = lekalo ? workspace?.name || '' : 'grbpwr';

  const leaving = useRef(false);
  const handleLogout = async () => {
    if (leaving.current) return;
    leaving.current = true;
    if (lekalo) {
      await signOutDevice();
      window.location.replace('/login');
      return;
    }
    clearAuthToken();
    leaving.current = false;
    queryClient.removeQueries({ queryKey: accountsKeys.all });
    // the guard reads the token only when told to; the calls after this carry none, so no 401 tells
    // it: without this it kept the page and `/` bounced back to /main with an empty shell
    checkSession();
    navigate(ROUTES.login, { replace: true });
  };

  return (
    <AvatarPreview.Provider value={setPreview}>
      {team && compact ? (
        <WorkspaceMenu
          onSearch={() => setPaletteOpen(true)}
          onLogOut={() => void handleLogout()}
          preview={preview}
        />
      ) : (
        <div
          data-workspace-header=''
          className={cn(
            'fixed inset-x-2.5 top-2 z-[var(--z-nav)] h-12 py-2 lg:gap-0 lg:px-5 lg:py-3 print:hidden',
            'flex items-center gap-1 max-[22.5rem]:gap-0 whitespace-nowrap',
            'border border-borderColor bg-bgColor text-textColor lg:border-transparent',
            // Keep scrolled content out of the eight-pixel gap above the fixed bar.
            !patternEditor &&
              'before:pointer-events-none before:absolute before:-inset-x-3 before:bottom-full before:mb-px before:h-2 before:bg-pageBg',
            'transform-gpu transition-transform duration-150 ease-[cubic-bezier(0.25,0.46,0.45,0.94)]',
            'lg:transform-none lg:transition-[top] lg:duration-150 lg:ease-[cubic-bezier(0.25,0.46,0.45,0.94)]',
            {
              '!border-b-transparent lg:border-borderColor lg:bg-bgColor lg:text-textColor lg:mix-blend-normal':
                isNavOpen,
            },
          )}
        >
          <LeftSideNavMenu onNavOpenChange={setIsNavOpen} />

          {/* the mockup's bar: the middle takes what its name needs, the sides share the rest */}
          <div className='flex min-w-0 flex-[0_1_auto] items-center justify-center gap-2'>
            {/* The project name goes home. Its chevron opens the workspace and profile menu. */}
            {team ? (
              <TeamSwitch preview={preview} onLogOut={() => void handleLogout()} />
            ) : (
              <Button
                asChild
                size='lg'
                className='ui-menu-row min-w-0 content-center truncate text-center max-md:px-1 max-md:py-1 transition-colors hover:opacity-70 active:opacity-50'
              >
                <Link to='/'>{title}</Link>
              </Button>
            )}
            {workspace?.readOnly && (
              <Pill tone='warn' lowercase>
                read only
              </Pill>
            )}
          </div>

          <div className='flex shrink-0 grow basis-0 items-center justify-end gap-1 max-[22.5rem]:gap-0 max-[22.5rem]:[&_.ui-menu-row]:px-1!'>
            <Button className={NAV_ACTION} onClick={() => setPaletteOpen(true)}>
              search
              <span className='hidden text-labelColor lg:inline'>{PALETTE_KEY_HINT}</span>
            </Button>
            <div className='hidden lg:block'>
              <NavDropdownMenu
                groups={[ADMIN_GROUP]}
                align='end'
                flatSingle={team}
                onOpenChange={setIsNavOpen}
              />
            </div>
            {/* «Мой профиль» стоит рядом с «logout», а не в выпадающем «admin», и это не
              вкусовщина: пункты «admin» гейтятся правами и у фотографа группа исчезает целиком,
              а профиль обязан быть виден каждому. Здесь же он оказывается в единственном месте
              шапки, которое и так про личность вошедшего — «выйти» и «это я» одна категория.
              Ниже lg шапка держит только menu / логотип / logout: там пункт живёт в ящике
              (MobileNavMenu), иначе три подписи не помещаются в 12 строк высоты.
              На хосте команды оба живут в списке под названием команды (TeamSwitch). */}
            {/* Скрытие — на обёртке, а не на самой кнопке: базовый класс `Button` — это `block`,
              cva собирает строку через clsx без tailwind-merge, и `hidden` на кнопке оставил бы
              в разметке оба display-класса, разводя их только порядком правил в таблице стилей.
              Тот же приём, что у соседнего выпадающего «admin». */}
            {team && (
              <div className='hidden lg:block'>
                <Button asChild className={cn(NAV_ACTION, pathname === ROUTES.shop && 'underline')}>
                  <Link to={ROUTES.shop}>shop</Link>
                </Button>
              </div>
            )}
            {team && (
              <div className='hidden lg:block'>
                <Button
                  asChild
                  className={cn(NAV_ACTION, pathname === ROUTES.workspace && 'underline')}
                >
                  <Link to={ROUTES.workspace}>workspace</Link>
                </Button>
              </div>
            )}
            {!team && (
              <div className='hidden lg:block'>
                <Button asChild className={NAV_ACTION}>
                  <Link to={ROUTES.me}>my profile</Link>
                </Button>
              </div>
            )}
            <InboxLink icon={team} />
            {!team && (
              <Button className={NAV_ACTION} onClick={() => void handleLogout()}>
                logout
              </Button>
            )}
          </div>
        </div>
      )}
      <div
        data-editor-layout={patternEditor ? '' : undefined}
        className={cn(
          'h-full px-2.5 print:pt-0 max-md:[--spacing-gutter:0.75rem]',
          team && pathname === ROUTES.me
            ? 'pt-18 lg:pt-20'
            : [
                '[--shell-offset:4rem] pt-(--shell-offset)',
                !patternEditor && 'lg:[@media(min-height:30rem)]:[--shell-offset:6.5rem]',
              ],
        )}
      >
        {gate === 'missing' ? (
          <div className='flex justify-center pt-block'>
            <HeaderNote tone='warn'>no workspace</HeaderNote>
          </div>
        ) : (
          children
        )}
      </div>
      <SnackBar />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </AvatarPreview.Provider>
  );
};
