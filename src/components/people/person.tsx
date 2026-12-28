import { useState, type ComponentProps } from 'react';
import { cn } from 'lib/utility';
import {
  Arrow,
  Avatar,
  AvatarPicker,
  Button,
  Close,
  GenericPopover,
  Input,
  PersonName,
  Text,
} from 'ui';
import { matchesPerson, personTag, swapMentions, usePeopleDirectory } from './directory';

// A person drawn from the directory by handle: a photo or generated pattern and the
// name with the quiet @username. Screens pass the handle the record holds and nothing else.

export function PersonAvatar({
  handle,
  size = 20,
  title,
  className,
}: {
  handle: string | undefined;
  size?: number;
  title?: string;
  className?: string;
}) {
  const { who } = usePeopleDirectory();
  const p = who(handle);
  if (!p.handle) return <Avatar name='' size={size} title={title} className={className} />;
  return (
    <Avatar
      name={p.label.replace(/^@/, '')}
      identity={p.handle}
      src={p.avatarUrl || undefined}
      size={size}
      title={title ?? personTag(p)}
      className={className}
    />
  );
}

type PeopleProps = ComponentProps<typeof AvatarPicker>;

function withPortraits(
  people: PeopleProps['people'],
  who: ReturnType<typeof usePeopleDirectory>['who'],
) {
  return people.map((p) => {
    const person = who(p.name);
    return { ...p, tag: personTag(person), avatarUrl: person.avatarUrl };
  });
}

export function PeoplePicker({ people, selected, onSelect, className }: PeopleProps) {
  const { who } = usePeopleDirectory();
  const [open, setOpen] = useState(false);
  // A short list fits in two phone rows. Longer lists share the task filter.
  if (people.length <= 4)
    return (
      <AvatarPicker
        className={cn('min-w-0 grow basis-full sm:basis-72', className)}
        people={withPortraits(people, who)}
        selected={selected}
        onSelect={onSelect}
      />
    );
  const label = selected === undefined ? 'all people' : personTag(who(selected)) || 'unassigned';
  return (
    <GenericPopover
      noTail
      open={open}
      onOpenChange={setOpen}
      triggerProps={{ asChild: true }}
      className='w-72 max-w-[calc(100vw-1rem)] [&_[data-popover-scroll]]:scroll-pt-11'
      openElement={
        <Button
          variant='secondary'
          size='sm'
          title={label}
          className={cn('flex min-w-0 max-w-full items-center gap-2 normal-case', className)}
        >
          <span className='min-w-0 truncate'>{label}</span>
          <Arrow className={cn('shrink-0', !open && 'rotate-180')} aria-hidden />
        </Button>
      }
    >
      <AssigneeFilter
        people={people}
        selected={selected}
        onSelect={(next) => {
          onSelect(next);
          setOpen(false);
        }}
      />
    </GenericPopover>
  );
}

export function AssigneeFilter({ people, selected, onSelect, className }: PeopleProps) {
  const { who } = usePeopleDirectory();
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const shown = people.filter(
    ({ name }) =>
      !needle || (name ? matchesPerson(who(name), needle) : 'unassigned'.includes(needle)),
  );
  const choose = (next: string | undefined) => {
    onSelect(next);
    setQuery('');
  };
  return (
    <div role='group' aria-label='assignees' className={cn('flex min-w-0 flex-col', className)}>
      <div className='sticky top-0 z-[1] mb-1 bg-bgColor'>
        <Input
          type='text'
          value={query}
          inputMode='search'
          placeholder='search assignees'
          aria-label='search assignees'
          autoComplete='off'
          autoCapitalize='none'
          spellCheck={false}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setQuery(e.target.value)}
          onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && needle && shown.length === 1) {
              e.preventDefault();
              choose(shown[0].name === selected ? undefined : shown[0].name);
            }
          }}
          className='pr-11 max-md:pr-8 sm:[@media(pointer:fine)]:pr-8'
        />
        {query && (
          <Close
            type='button'
            aria-label='clear assignee search'
            onClick={() => setQuery('')}
            className='absolute top-0 right-0'
          />
        )}
      </div>
      {!shown.length && (
        <Text component='span' variant='label' role='status' className='px-2 py-2'>
          no matching assignees
        </Text>
      )}

      <AvatarPicker
        className='grid-cols-1 gap-1'
        people={withPortraits(shown, who)}
        selected={selected}
        onSelect={choose}
      />
    </div>
  );
}

export function PersonLabel({
  handle,
  short,
  className,
}: {
  handle: string | undefined;
  short?: boolean;
  className?: string;
}) {
  const { who } = usePeopleDirectory();
  const p = who(handle);
  return (
    <PersonName
      name={p.name}
      username={personTag(p).replace(/^@/, '')}
      fallback={p.handle}
      short={short}
      className={className}
    />
  );
}

/** Text with `@handle` mentions shown as the person's current `@username`. */
export function MentionText({ text }: { text: string }) {
  const { byHandle } = usePeopleDirectory();
  return <>{swapMentions(text, byHandle)}</>;
}
