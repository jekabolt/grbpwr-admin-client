import type { TeamMember } from 'api/proto-http/admin';
import { cn } from 'lib/utility';
import { useIsMobile } from 'components/managers/media/utils/useIsMobile';
import { type ReactNode, type SyntheticEvent, useState } from 'react';
import { Avatar, Button, GenericPopover, Glyph, PersonName, Select, Text } from 'ui';
import { avatarName, ROLES, roleWord, specialtiesWord } from './model';

// The parts of a person line the owner re-drew in fix mockup v4 `inline`: the identity cell
// (name or email · `you` · grey specialties) and the in-line controls (the role select of the
// invite form, the three-dot menu). Kept apart, so the next pass (first / last name,
// @username) swaps them without touching the line or the rights grid.

/** member first, as in the invite form */
export const ROLE_ITEMS = ROLES.map((r) => ({ value: r, label: roleWord(r) })).reverse();

/** The kit's Select lists in uppercase; these keep the role words lowercase. */
export const ROLE_SELECT_CASE = {
  className: '[&_p]:normal-case',
  itemClassName: '[&_p]:normal-case',
};

/**
 * photo · name and quiet @username (the email when the server sends neither) · `you` · specialties. At 1440 the
 * specialties give way first and truncate; on a phone they wrap under the name.
 */
export function PersonIdentity({
  member,
  specialties,
}: {
  member: TeamMember;
  specialties?: string[];
}) {
  const sp = specialtiesWord(specialties);
  return (
    <span className='flex min-w-0 items-center gap-2'>
      <Avatar
        name={member.name?.trim() || avatarName(member)}
        src={member.avatarUrl || undefined}
        title={member.email}
        size={20}
      />
      <span className='flex min-w-0 flex-1 flex-col md:flex-row md:items-baseline md:gap-2'>
        <span className='flex min-w-0 items-baseline gap-2'>
          <PersonName
            name={member.name}
            username={member.publicUsername}
            fallback={member.email}
            className='break-words group-hover/line:underline group-hover/line:underline-offset-2 group-aria-expanded/line:underline group-aria-expanded/line:underline-offset-2 md:truncate'
          />
          {member.you && (
            <Text component='span' variant='label' size='micro' className='flex-none'>
              you
            </Text>
          )}
        </span>
        {sp && <span className='min-w-0 text-labelColor md:shrink-[1000] md:truncate'>{sp}</span>}
      </span>
    </span>
  );
}

const stop = (e: SyntheticEvent) => e.stopPropagation();

/** Keeps a control's clicks and keys from toggling the line it sits in. */
export function InLine({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <span className={cn('min-w-0', className)} onClick={stop} onKeyDown={stop} onPointerDown={stop}>
      {children}
    </span>
  );
}

/** The role cell: the invite form's select for an editor, the bare word otherwise. */
export function PersonRole({
  member,
  canRole,
  onRole,
  className,
}: {
  member: TeamMember;
  canRole: boolean;
  onRole: (role: string) => void;
  className?: string;
}) {
  if (!canRole)
    return (
      <Text component='span' variant='label' className={cn('truncate', className)}>
        {roleWord(member.role)}
      </Text>
    );
  return (
    <InLine className={className}>
      <Select
        name={`role-${member.username ?? member.email ?? ''}`}
        size='sm'
        aria-label='role'
        items={ROLE_ITEMS}
        value={member.role ?? 'member'}
        onValueChange={(r) => r !== member.role && onRole(r)}
        {...ROLE_SELECT_CASE}
      />
    </InLine>
  );
}

/** One item of a person's menu; `disabled` greys it in place. */
export type PersonMenuItem = { label: string; onSelect: () => void; disabled?: boolean };

/**
 * The three dots at the far right of a person line (mockup «пароль за тремя точками»): reset
 * password, set password and remove live here; the person has no cross of their own.
 */
export function PersonMenu({ items }: { items: PersonMenuItem[] }) {
  const [open, setOpen] = useState(false);
  const phone = useIsMobile();
  const row = cn(
    'flex w-full items-center px-2 text-left disabled:text-borderColor',
    phone ? 'min-h-11' : 'min-h-7',
  );
  return (
    <InLine className='flex justify-end'>
      <GenericPopover
        open={open}
        onOpenChange={setOpen}
        noTail
        triggerProps={{
          'aria-label': 'more',
          className: 'flex size-5 items-center justify-center',
        }}
        contentProps={{
          align: 'end',
          className: phone ? 'w-[min(20.5rem,calc(100vw-1rem))]' : 'w-44',
        }}
        openElement={<Glyph name='more' width={16} height={16} />}
      >
        <div className='-my-1.5 flex w-full flex-col' role='menu'>
          {items.map((it) => (
            <Button
              key={it.label}
              variant='simpleReverse'
              role='menuitem'
              className={row}
              disabled={it.disabled}
              onClick={() => {
                setOpen(false);
                it.onSelect();
              }}
            >
              {it.label}
            </Button>
          ))}
        </div>
      </GenericPopover>
    </InLine>
  );
}
