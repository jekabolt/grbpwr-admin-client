'use client';

import * as DialogPrimitives from '@radix-ui/react-dialog';

import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { ADMIN_GROUP, isActiveRoute, NAV_GROUPS, ROUTES } from 'constants/routes';
import { currentHost } from 'lib/host';
import { cn } from 'lib/utility';
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button, Close, Text } from 'ui';

export function useMobileGroups() {
  const { canSee } = usePermissions();
  // Same grouped source and same filter as desktop: drop unreadable items and, for a non-super
  // account, super-only ones; then drop empty groups.
  const team = currentHost().kind === 'team';
  // A team host: `workspace` closes the admin group (wave «teams»), words as written.
  return [...NAV_GROUPS, ADMIN_GROUP]
    .map((group) => ({
      ...group,
      items: [
        ...group.items.filter((item) => canSee(item)),
        ...(team && group === ADMIN_GROUP
          ? [
              { label: 'shop', route: ROUTES.shop },
              { label: 'workspace', route: ROUTES.workspace },
            ]
          : []),
      ],
    }))
    .filter((group) => group.items.length > 0);
}

export function MobileNavMenu() {
  const [open, setOpen] = useState(false);
  const { account } = usePermissions();
  const { pathname } = useLocation();

  const team = currentHost().kind === 'team';
  const groups = useMobileGroups();
  const tile = (active: boolean) =>
    cn(
      'flex min-h-11 ui-menu-row min-w-0 items-center justify-center border border-borderColor px-2 py-1 text-center leading-tight [overflow-wrap:anywhere] transition-colors active:opacity-80',
      !team && 'uppercase',
      active ? 'bg-textColor text-bgColor' : 'hover:bg-textColor hover:text-bgColor',
    );
  const caps = team ? undefined : 'uppercase';

  // «Мой профиль» — вне гейтов и вне `groups`: он не привязан ни к какой секции, и человек
  // без единого выданного раздела (у которого весь список выше пуст) обязан видеть в ящике
  // хотя бы его. На десктопе тот же пункт живёт в шапке рядом с «logout»; здесь шапка занята
  // тремя элементами, поэтому он приходит последней плиткой.
  const profileActive = isActiveRoute(pathname, ROUTES.me);

  return (
    <DialogPrimitives.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitives.Trigger asChild>
        <Button className='ui-hit ui-menu-row w-full pl-2 text-left transition-colors hover:opacity-70 active:opacity-50'>
          menu
        </Button>
      </DialogPrimitives.Trigger>
      <DialogPrimitives.Portal>
        <DialogPrimitives.Overlay className='fixed inset-0 z-[var(--z-nav)] h-screen bg-overlay' />
        <DialogPrimitives.Content className='fixed inset-x-2 bottom-2 top-2 z-[var(--z-nav)] flex flex-col border border-borderColor bg-bgColor'>
          <div className='flex items-center justify-between border-b border-borderColor px-2.5 py-1'>
            <DialogPrimitives.Title asChild>
              <Text variant={caps}>menu</Text>
            </DialogPrimitives.Title>
            <DialogPrimitives.Close asChild>
              <Close />
            </DialogPrimitives.Close>
          </div>
          <div className='min-h-0 flex-1 overflow-y-auto p-2.5'>
            <div className='flex flex-col gap-3'>
              {groups.map((group) => (
                <section key={group.label}>
                  {/* Заголовок группы — 10px серый (система: «group titles» = Label), а плитки
                      под ним 12px ink. Пока тело наследовало браузерные 16px, разницу держал
                      размер плиток; теперь её держит размер ЗАГОЛОВКА, как и задумано. */}
                  <Text variant={caps} size='micro' className='text-labelColor'>
                    {group.label}
                  </Text>
                  <div className='mt-1 grid grid-cols-2 gap-1'>
                    {group.items.map((item) => {
                      const active = isActiveRoute(pathname, item.route);
                      return (
                        <DialogPrimitives.Close asChild key={item.route}>
                          <Link
                            to={item.route}
                            aria-current={active ? 'page' : undefined}
                            className={tile(active)}
                          >
                            {item.label}
                          </Link>
                        </DialogPrimitives.Close>
                      );
                    })}
                  </div>
                </section>
              ))}

              {/* a team host keeps `my profile` and `log out` in the list under its name */}
              {!team && (
                <section>
                  <Text variant={caps} size='micro' className='text-labelColor'>
                    {account?.username ? `account · ${account.username}` : 'account'}
                  </Text>
                  <div className='mt-1 grid grid-cols-2 gap-1'>
                    <DialogPrimitives.Close asChild>
                      <Link
                        to={ROUTES.me}
                        aria-current={profileActive ? 'page' : undefined}
                        className={tile(profileActive)}
                      >
                        my profile
                      </Link>
                    </DialogPrimitives.Close>
                  </div>
                </section>
              )}
            </div>
          </div>
        </DialogPrimitives.Content>
      </DialogPrimitives.Portal>
    </DialogPrimitives.Root>
  );
}
