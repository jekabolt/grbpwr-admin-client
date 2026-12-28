import type { AdminRef, LibraryItem } from 'api/proto-http/admin';
import { useCurrentAccount } from 'components/managers/accounts/utils/hooks';
import { useAdmins } from 'components/managers/tech-card/components/useRoles';
import { PersonAvatar } from 'components/people/person';
import { isProjectTopic, useFileTopics } from 'components/managers/files/hooks/useFiles';
import { cn } from 'lib/utility';
import { type ChangeEvent, type ReactNode, useMemo, useRef, useState } from 'react';
import { Button, Input } from 'ui';
import {
  FILE_TYPES,
  fileTypeLabel,
  type LibraryFileTypeKey,
  type LibraryFilter,
  type LibrarySortKey,
} from '../api/types';
import type { LibraryFacets } from '../hooks/useLibraryFacets';
import { PERIODS, clearWindow, periodFrom, periodOf, toggleIn, windowCount } from './filters';
import { type UploaderCount, uploaderList, uploadersOfItems } from './uploaders';

/**
 * The filter window (owner OK 05.12, «caps · more»; tags and sort moved in, «a — поиск в ряду»).
 * Desktop: two columns — the sections KIND · UPLOADED BY · TAGS · SORT · MORE on the left, the open section's values on the right — at a fixed height so
 * it never jumps. Phone: the sections list, a tap opens that section's values under its name;
 * a tap on the name goes back. Everything applies at once.
 *
 * Use compact menu rows for options and retain full-sized search fields.
 */

type SectionKey = 'kind' | 'who' | 'tags' | 'sort' | 'more';

const SECTION_NAME: Record<SectionKey, string> = {
  kind: 'kind',
  who: 'uploaded by',
  tags: 'tags',
  sort: 'sort',
  more: 'more',
};

/** Row geometry per surface. `lead` puts a sub-heading's text where the value labels start. */
const GEO = {
  desk: {
    row: 'ui-menu-row min-h-8 px-3 [@media(pointer:coarse)]:min-h-11',
    lead: 'pl-6.5',
    grp: 'h-10 pt-3',
    search: 'min-h-8 pl-12.5 pr-3',
    av: 16,
  },
  phone: {
    row: 'ui-menu-row min-h-11 px-4',
    lead: 'pl-7.5',
    grp: 'pt-2',
    search: 'min-h-8 pl-14.5 pr-4',
    av: 20,
  },
};
type Geo = (typeof GEO)['desk'];

const CAPS = 'text-nano uppercase tracking-group';

const SORTS: { value: LibrarySortKey; label: string }[] = [
  { value: 'new', label: 'new' },
  { value: 'old', label: 'old' },
  { value: 'name', label: 'name a–z' },
  { value: 'size', label: 'size' },
  { value: 'color', label: 'colour' },
];

/** The trigger's number: the window's groups, plus one when any tag is chosen. */
export function filterCount(f: LibraryFilter): number {
  return windowCount(f) + (f.topicIds.length > 0 ? 1 : 0);
}

/** One value: a 6px square (ink when chosen), the label, the facet count at the right. */
function ValueRow({
  geo,
  on,
  label,
  count,
  avatar,
  onClick,
}: {
  geo: Geo;
  on: boolean;
  label: string;
  count?: number;
  avatar?: ReactNode;
  onClick: () => void;
}) {
  return (
    <Button
      variant='default'
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'flex w-full shrink-0 items-center gap-2 text-left',
        geo.row,
        on ? 'text-textColor' : 'text-labelColor',
      )}
    >
      <span aria-hidden className={cn('size-1.5 shrink-0', on && 'bg-textColor')} />
      {avatar}
      <span className='min-w-0 truncate'>{label}</span>
      {count !== undefined && (
        <span className='ml-auto text-micro tabular-nums text-labelColor'>{count}</span>
      )}
    </Button>
  );
}

/** A group's small grey capitals; after the first, a hairline across the column and 12 above. */
function SubHeading({ geo, first, children }: { geo: Geo; first: boolean; children: string }) {
  return (
    <div
      className={cn(
        'flex shrink-0 items-center text-labelColor',
        CAPS,
        geo.row,
        geo.lead,
        !first && cn('border-t border-hairline', geo.grp),
      )}
    >
      {children}
    </div>
  );
}

/** A section name on the left (or in the phone's list): grey capitals, the chosen value in grey. */
function SectionRow({
  geo,
  name,
  value,
  active,
  onClick,
}: {
  geo: Geo;
  name: string;
  value: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      variant='default'
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'flex w-full shrink-0 items-center gap-2 text-left',
        geo.row,
        active && 'bg-pageBg',
      )}
    >
      <span className={cn(CAPS, active ? 'text-textColor' : 'text-labelColor')}>{name}</span>
      {value && (
        <span className='ml-auto max-w-20 truncate text-micro text-labelColor'>{value}</span>
      )}
    </Button>
  );
}

function personWord(a: AdminRef | undefined): string {
  return (a?.name?.trim() || a?.username || '').toLowerCase();
}

/**
 * The people of «uploaded by»: everyone who uploaded at least one row, you first, then most rows
 * first. Server facet (filter minus the person), else the listed rows; the people list only adds
 * names and avatars, so the section stands when it is empty.
 */
function usePeople(items: LibraryItem[], facets: LibraryFacets | undefined, chosenId: number) {
  const admins = useAdmins().data?.admins;
  const myName = useCurrentAccount().data?.account?.username;
  const fromServer = facets?.uploaders;
  // Fallback only: while one person is chosen the rows are only theirs, so keep the list seen
  // before the choice. The facet ignores its own axis and needs no such memory.
  const kept = useRef<UploaderCount[]>([]);
  const counts = useMemo(() => {
    if (fromServer?.length) return fromServer;
    if (chosenId > 0 && kept.current.length) return kept.current;
    kept.current = uploadersOfItems(items);
    return kept.current;
  }, [fromServer, items, chosenId]);
  return useMemo(() => {
    const { list, me } = uploaderList(counts, admins ?? [], myName);
    const people = [...list.map((u) => u.ref), ...(admins ?? []).filter((a) => (a.id ?? 0) > 0)];
    return { list, me, people };
  }, [counts, admins, myName]);
}

export function FilterWindow({
  filter,
  onChange,
  facets,
  items,
  showAccess,
  showTags,
  sort,
  onSort,
  phone,
}: {
  filter: LibraryFilter;
  onChange: (next: LibraryFilter) => void;
  facets: LibraryFacets | undefined;
  showTags: boolean;
  sort: LibrarySortKey;
  onSort: (s: LibrarySortKey) => void;
  /** The listed rows: «uploaded by» falls back to them when the server sends no uploaders facet. */
  items: LibraryItem[];
  /** Private vs public needs both files and media in the list. */
  showAccess: boolean;
  phone: boolean;
}) {
  const geo = phone ? GEO.phone : GEO.desk;
  const [open, setOpen] = useState<SectionKey>('kind');
  const [phoneOpen, setPhoneOpen] = useState<SectionKey | null>(null);
  const [query, setQuery] = useState('');
  const set = (patch: Partial<LibraryFilter>) => onChange({ ...filter, ...patch });
  const { list: uploaders, me, people } = usePeople(items, facets, filter.uploadedById);
  const byId = (id: number) => people.find((p) => p.id === id);

  // ---- kind ----
  const typeCount = (t: LibraryFileTypeKey) => facets?.types[t] ?? 0;
  const kinds = FILE_TYPES.filter((t) => typeCount(t) > 0 || filter.types.includes(t));
  const kindOn = filter.types.length === 1 ? filter.types[0] : undefined;
  const pickKind = (t: LibraryFileTypeKey) =>
    set(
      kindOn === t
        ? { types: [], kinds: [], ratios: [] }
        : { types: [t], kinds: [], ratios: t === 'image' ? filter.ratios : [] },
    );
  const ratios = filter.types.includes('image') ? facets?.ratios ?? [] : [];
  const allCount = FILE_TYPES.reduce((sum, t) => sum + typeCount(t), 0);
  const kindValues = (
    <>
      <ValueRow
        geo={geo}
        label='all'
        count={allCount || undefined}
        on={!filter.types.length && !filter.kinds.length}
        onClick={() => set({ types: [], kinds: [], ratios: [] })}
      />
      {kinds.map((t) => (
        <ValueRow
          key={t}
          geo={geo}
          label={fileTypeLabel(t)}
          count={typeCount(t)}
          on={filter.types.includes(t)}
          onClick={() => pickKind(t)}
        />
      ))}
      {ratios.length > 0 && (
        <>
          <SubHeading geo={geo} first={false}>
            ratio
          </SubHeading>
          {ratios.map((r) => (
            <ValueRow
              key={r.ratio}
              geo={geo}
              label={r.ratio}
              count={r.count}
              on={filter.ratios.includes(r.ratio)}
              onClick={() => set({ ratios: toggleIn(filter.ratios, r.ratio) })}
            />
          ))}
        </>
      )}
    </>
  );

  // ---- uploaded by (one person on the wire) ----
  const pickPerson = (id: number) => {
    set({ uploadedById: filter.uploadedById === id ? 0 : id });
    setQuery('');
  };
  const personRow = (a: AdminRef, label = personWord(a)) => (
    <ValueRow
      key={a.id}
      geo={geo}
      label={label}
      avatar={<PersonAvatar handle={a.username} size={geo.av} />}
      on={filter.uploadedById === a.id}
      onClick={() => pickPerson(a.id ?? 0)}
    />
  );
  const q = query.trim().toLowerCase();
  const shown = q
    ? uploaders.filter(
        ({ ref }) =>
          personWord(ref).toLowerCase().includes(q) ||
          (ref.username ?? '').toLowerCase().includes(q),
      )
    : uploaders;
  const chosen = filter.uploadedById > 0 ? byId(filter.uploadedById) : undefined;
  const chip = chosen && !uploaders.some((u) => u.ref.id === chosen.id) ? chosen : undefined;
  const whoValues = (
    <>
      <Input
        type='text'
        value={query}
        inputMode='search'
        placeholder='search'
        aria-label='search people'
        onChange={(e: ChangeEvent<HTMLInputElement>) => setQuery(e.target.value)}
        className={cn('shrink-0 border-0 border-b border-hairline bg-transparent', geo.search)}
      />
      {shown.map(({ ref }) => personRow(ref, ref.id === me?.id ? 'you' : personWord(ref)))}
      {q && !shown.length && (
        <span role='status' className='px-3 py-2 text-labelColor [overflow-wrap:anywhere]'>
          no people found
        </span>
      )}
      {!q && chip && (
        <div className={cn('flex shrink-0 items-center', geo.row, geo.lead)}>
          <Button
            variant='secondary'
            onClick={() => pickPerson(chip.id ?? 0)}
            className='flex min-w-0 max-w-full items-center gap-1.5 py-px pl-px pr-1.5 text-textBaseSize'
          >
            <PersonAvatar handle={chip.username} size={geo.av} />
            <span className='truncate'>{personWord(chip)}</span>
          </Button>
        </div>
      )}
    </>
  );
  const whoValue = chosen ? (chosen.id === me?.id ? 'you' : personWord(chosen)) : '';

  // ---- more: period, usage, access (each single, a second click unsets) ----
  const period = periodOf(filter);
  const groups: { key: string; rows: ReactNode }[] = [
    {
      key: 'period',
      rows: PERIODS.map((p) => (
        <ValueRow
          key={p.key}
          geo={geo}
          label={p.label}
          on={period === p.key}
          onClick={() =>
            set(
              period === p.key
                ? { createdFrom: '', createdTo: '' }
                : { createdFrom: periodFrom(p.key), createdTo: '' },
            )
          }
        />
      )),
    },
    {
      key: 'usage',
      rows: (['used', 'free'] as const).map((u) => (
        <ValueRow
          key={u}
          geo={geo}
          label={u}
          count={facets?.[u]}
          on={filter.usage === u}
          onClick={() => set({ usage: filter.usage === u ? undefined : u })}
        />
      )),
    },
  ];
  if (showAccess) {
    groups.push({
      key: 'access',
      rows: (
        <>
          <ValueRow
            geo={geo}
            label='original files · include published copies'
            on={!!filter.originals}
            onClick={() => set({ originals: !filter.originals || undefined, access: undefined })}
          />
          {(['private', 'public'] as const).map((a) => (
            <ValueRow
              key={a}
              geo={geo}
              label={a}
              count={facets?.[a]}
              on={filter.access === a}
              onClick={() =>
                set({ originals: undefined, access: filter.access === a ? undefined : a })
              }
            />
          ))}
        </>
      ),
    });
  }
  // Shared is about library files and folders, so it stands where files are listed.
  if (showTags) {
    groups.push({
      key: 'sharing',
      rows: (
        <ValueRow
          geo={geo}
          label='shared'
          on={filter.shared}
          onClick={() => set({ shared: !filter.shared })}
        />
      ),
    });
  }
  const moreValues = groups.map((g, i) => (
    <div key={g.key} className='flex flex-col'>
      <SubHeading geo={geo} first={i === 0}>
        {g.key}
      </SubHeading>
      {g.rows}
    </div>
  ));
  const moreSet = [
    !!(filter.createdFrom || filter.createdTo),
    !!filter.usage,
    !!filter.access || !!filter.originals,
    filter.shared,
  ];
  const moreCount = moreSet.filter(Boolean).length;

  // ---- tags (topics, multi) ----
  const allTopics = useFileTopics(false).data?.topics;
  const topics = (allTopics ?? []).filter((t) => (t.id ?? 0) > 0 && !isProjectTopic(t));
  const tagsShown = showTags && (topics.length > 0 || filter.topicIds.length > 0);
  const tagValues = topics.map((t) => {
    const id = t.id ?? 0;
    return (
      <ValueRow
        key={id}
        geo={geo}
        label={t.name ?? ''}
        count={t.filesCount ?? undefined}
        on={filter.topicIds.includes(id)}
        onClick={() => set({ topicIds: toggleIn(filter.topicIds, id) })}
      />
    );
  });
  const chosenTags = topics.filter((t) => filter.topicIds.includes(t.id ?? 0));
  const nTags = filter.topicIds.length;
  const tagsValue = !nTags
    ? ''
    : chosenTags[0]?.name
      ? `${chosenTags[0].name}${nTags > 1 ? ` +${nTags - 1}` : ''}`
      : String(nTags);

  // ---- sort (single, always one) ----
  const sortValues = SORTS.map((s) => (
    <ValueRow
      key={s.value}
      geo={geo}
      label={s.label}
      on={s.value === sort}
      onClick={() => onSort(s.value)}
    />
  ));

  const values: Record<SectionKey, ReactNode> = {
    kind: kindValues,
    who: whoValues,
    tags: tagValues,
    sort: sortValues,
    more: moreValues,
  };
  const sectionValue: Record<SectionKey, string> = {
    kind:
      (kindOn && fileTypeLabel(kindOn)) ??
      (filter.types.length > 1 ? String(filter.types.length) : ''),
    who: whoValue,
    tags: tagsValue,
    sort: sort === 'new' ? '' : SORTS.find((s) => s.value === sort)?.label ?? sort,
    more: moreCount ? String(moreCount) : '',
  };
  const sections: SectionKey[] = tagsShown
    ? ['kind', 'who', 'tags', 'sort', 'more']
    : ['kind', 'who', 'sort', 'more'];
  const anySet = filterCount(filter) > 0;

  const footer = (
    <div className={cn('border-t border-hairline', phone ? 'px-4 py-1' : 'p-3')}>
      <Button
        variant='default'
        disabled={!anySet}
        onClick={() => onChange({ ...clearWindow(filter), topicIds: [] })}
        className='ui-hit min-h-8 text-control text-labelColor disabled:text-borderColor disabled:opacity-100'
      >
        clear
      </Button>
    </div>
  );

  if (phone) {
    return (
      <div className='-mx-2 -my-1.5 flex flex-col'>
        <div key={phoneOpen ?? 'sections'} className='flex flex-col py-1'>
          {phoneOpen ? (
            <>
              <SectionRow
                geo={geo}
                name={SECTION_NAME[phoneOpen]}
                value=''
                active
                onClick={() => setPhoneOpen(null)}
              />
              {values[phoneOpen]}
            </>
          ) : (
            sections.map((s) => (
              <SectionRow
                key={s}
                geo={geo}
                name={SECTION_NAME[s]}
                value={sectionValue[s]}
                active={false}
                onClick={() => setPhoneOpen(s)}
              />
            ))
          )}
        </div>
        {footer}
      </div>
    );
  }

  return (
    <div className='-mx-2 -my-1.5 flex flex-col'>
      <div className='flex h-78 max-h-[max(8rem,var(--popover-body-max))]'>
        <div className='flex w-35 shrink-0 flex-col overflow-y-auto border-r border-hairline py-1'>
          {sections.map((s) => (
            <SectionRow
              key={s}
              geo={geo}
              name={SECTION_NAME[s]}
              value={sectionValue[s]}
              active={open === s}
              onClick={() => setOpen(s)}
            />
          ))}
        </div>
        <div className='flex min-w-0 flex-1 flex-col overflow-y-auto py-1'>{values[open]}</div>
      </div>
      {footer}
    </div>
  );
}
