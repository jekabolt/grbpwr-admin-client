import type { TeamMember } from 'api/proto-http/admin';
import { PHONE_QUERY, useMediaQuery } from 'components/managers/tasks/hooks/useMediaQuery';
import { cn } from 'lib/utility';
import { type ReactNode, useRef, useState } from 'react';
import { Avatar, Button, Drawer, GenericPopover, Glyph, PersonName, Text, ToggleSwitch } from 'ui';
import { avatarName } from './model';

// The parts of a people line (mockup v7.4): who (photo · name · `you`) and the three dots. The
// dots open the kit's popover at every width; on a phone the same lines sit in a bottom drawer.

/** The right column of every line of the block: the dots, the request cross, the link square. */
export const END_CELL =
  'flex w-[1.625rem] flex-none items-center justify-center max-md:w-11 [@media(pointer:coarse)]:w-11';

/** photo · name and quiet @username (the email when the server sends neither) · `you` · `creator`. */
export function PersonIdentity({ member }: { member: TeamMember }) {
  // a phone line holds the @username alone (mockup 375); the name joins it from tablet up
  const phone = useMediaQuery(PHONE_QUERY);
  const handleOnly = phone && !!member.publicUsername?.trim();
  return (
    <span className='flex min-w-0 items-center gap-2'>
      <Avatar
        name={member.name?.trim() || avatarName(member)}
        identity={member.username}
        src={member.avatarUrl || undefined}
        title={member.email}
        size={20}
      />
      <PersonName
        name={handleOnly ? undefined : member.name}
        username={member.publicUsername}
        fallback={member.email}
        className='min-w-0 truncate'
      />
      {member.you && (
        <Text component='span' variant='label' size='micro' className='flex-none'>
          you
        </Text>
      )}
      {member.creator && (
        <Text component='span' variant='label' size='micro' className='flex-none'>
          creator
        </Text>
      )}
    </span>
  );
}

/** One item of a dots menu; `disabled` greys it in place. */
export type PersonMenuItem = { label: string; onSelect: () => void; disabled?: boolean };

/** A switch line of a dots menu: it writes on the click, the menu stays open. */
export type MenuToggle = {
  label: string;
  on: boolean;
  /** `admin` holds the zones on: shown on and dimmed. */
  locked?: boolean;
  busy?: boolean;
  /** red `not saved` after a refused write, grey `read` for old rights */
  word?: { text: string; bad: boolean };
  onChange: (on: boolean) => void;
};

const RULE = <div className='my-1.5 border-t border-hairline' role='separator' />;

function MenuBody({
  head,
  toggles,
  items,
  close,
}: {
  head?: string;
  toggles?: MenuToggle[];
  items: PersonMenuItem[];
  close: () => void;
}) {
  // one 44px line at every width; text and switch 12px from the frame (the body pads 8px)
  const line = 'flex min-h-11 w-full items-center gap-3 px-1';
  return (
    <div className='flex w-full flex-col' role='menu'>
      {head && (
        <Text component='span' variant='label' className='block truncate px-1 pt-2 pb-1'>
          {head}
        </Text>
      )}
      {head && (!!toggles?.length || items.length > 0) && RULE}
      {toggles?.map((t) => (
        // a plain label: its words name the switch inside it for a screen reader
        <label key={t.label} className={cn(line, 'cursor-pointer')}>
          <Text component='span' className={cn('min-w-0 flex-1', t.locked && 'text-labelColor')}>
            {t.label}
          </Text>
          {t.word && (
            <Text
              component='span'
              size='micro'
              variant={t.word.bad ? 'errorLabel' : 'label'}
              role={t.word.bad ? 'alert' : undefined}
              className='whitespace-nowrap'
            >
              {t.word.text}
            </Text>
          )}
          <span className={cn('flex', t.locked && 'opacity-40')}>
            <ToggleSwitch
              checked={t.on}
              disabled={t.locked || t.busy}
              invalid={!!t.word?.bad}
              onCheckedChange={t.onChange}
            />
          </span>
        </label>
      ))}
      {!!toggles?.length && items.length > 0 && RULE}
      {items.map((it) => (
        <Button
          key={it.label}
          variant='simpleReverse'
          role='menuitem'
          className={cn(line, 'text-left disabled:text-borderColor')}
          disabled={it.disabled}
          onClick={() => {
            close();
            it.onSelect();
          }}
        >
          {it.label}
        </Button>
      ))}
    </div>
  );
}

/**
 * The three dots at the far right of a line: an optional grey head (the person's email), the
 * switches, then the actions. A phone gets the same lines in `Drawer side='bottom'`.
 */
export function DotsMenu({
  title,
  plainTitle,
  head,
  toggles,
  items,
}: {
  /** the drawer's head on a phone */
  title: string;
  /** the title is data (an @username, an email): shown as written */
  plainTitle?: boolean;
  head?: string;
  toggles?: MenuToggle[];
  items: PersonMenuItem[];
}) {
  const [open, setOpen] = useState(false);
  const byPointer = useRef(false);
  const phone = useMediaQuery(PHONE_QUERY);
  const dots: ReactNode = <Glyph name='more' width={16} height={16} />;
  // the drawer already heads with the title: a head that repeats it (`@sam` under `@SAM`) goes
  const sameAsTitle = phone && head?.trim().toLowerCase() === title.trim().toLowerCase();
  const body = (
    <MenuBody
      head={sameAsTitle ? undefined : head}
      toggles={toggles}
      items={items}
      close={() => setOpen(false)}
    />
  );

  if (phone)
    return (
      <span className={END_CELL}>
        <Button
          variant='simpleReverse'
          type='button'
          aria-label='more'
          aria-expanded={open}
          className='flex size-11 items-center justify-center'
          onClick={() => setOpen(true)}
        >
          {dots}
        </Button>
        <Drawer
          open={open}
          onOpenChange={setOpen}
          title={title}
          side='bottom'
          plainTitle={plainTitle}
        >
          {body}
        </Drawer>
      </span>
    );

  return (
    <span className={END_CELL}>
      <GenericPopover
        open={open}
        onOpenChange={setOpen}
        noTail
        triggerProps={{
          'aria-label': 'more',
          className:
            'flex size-[1.625rem] items-center justify-center [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11',
          onPointerDown: () => (byPointer.current = true),
          onKeyDown: () => (byPointer.current = false),
        }}
        contentProps={{
          align: 'end',
          className: 'w-60',
          // opened by a click: no focus ring on the first switch; from the keyboard it stays
          onOpenAutoFocus: (e) => byPointer.current && e.preventDefault(),
        }}
        openElement={dots}
      >
        {body}
      </GenericPopover>
    </span>
  );
}
