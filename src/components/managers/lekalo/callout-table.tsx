import { useEffect, useRef, useState } from 'react';
import { Button, DataTable, Text } from 'ui';
import type { ShirtCallout } from './callouts';
import { TechPackDeleteButton } from './tech-pack-delete-button';

export type CalloutPlacement = { id: string; view: '2d' | '3d'; hint?: string };

type Props = {
  rows: readonly ShirtCallout[];
  active?: string;
  focusId?: string;
  placement?: CalloutPlacement;
  pieceName: (id: string) => string;
  canPick3D: boolean;
  onSelect: (id: string) => void;
  onChange: (rows: readonly ShirtCallout[]) => void;
  onPlace: (id: string, view: '2d' | '3d') => void;
  onCancelPlacement: () => void;
};

export function ShirtCalloutTable({
  rows,
  active,
  focusId,
  placement,
  pieceName,
  canPick3D,
  onSelect,
  onChange,
  onPlace,
  onCancelPlacement,
}: Props) {
  const section = useRef<HTMLElement>(null);
  const [editing, setEditing] = useState<ShirtCallout>();
  const [error, setError] = useState('');
  const dragId = useRef<string>(undefined);
  useEffect(() => {
    if (focusId) focusRow(focusId);
  }, [focusId]);

  function focusRow(id?: string) {
    requestAnimationFrame(() => {
      const control = id
        ? Array.from(section.current?.querySelectorAll<HTMLButtonElement>('[data-callout-row]') ?? [])
            .find((button) => button.dataset.calloutRow === id)
        : section.current?.querySelector<HTMLButtonElement>('[data-add-callout]');
      control?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      control?.focus({ preventScroll: true });
    });
  }

  function update(next: readonly ShirtCallout[], done?: () => void) {
    try {
      onChange(next);
      setError('');
      done?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }
  function move(id: string, to: number) {
    const from = rows.findIndex((row) => row.id === id);
    if (from < 0 || from === to || to < 0 || to >= rows.length) return;
    const next = [...rows];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    update(next);
  }
  function deleteRow(index: number) {
    const nextFocus = rows[index + 1] ?? rows[index - 1];
    update(rows.filter((_, rowIndex) => rowIndex !== index), () => {
      setEditing(undefined);
      focusRow(nextFocus?.id);
    });
  }
  const current = editing && rows.find(({ id }) => id === editing.id);
  const placing = placement && rows.find(({ id }) => id === placement.id);
  function openEditor(row: ShirtCallout) {
    setError('');
    if (rows.some(({ id }) => id === row.id)) onSelect(row.id);
    setEditing(row);
  }

  return (
    <section ref={section} aria-label='Construction callouts' className='space-y-2 [@media(pointer:coarse)]:[&_button]:min-h-11 [@media(pointer:coarse)]:[&_button]:min-w-11'>
      {!editing && <div className='flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2'>
        <Text component='h3' className='font-bold'>
          Construction callouts
        </Text>
        <Button
          type='button'
          size='xs'
          variant='main'
          disabled={Boolean(placement)}
          className='min-h-7'
          data-add-callout=''
          onClick={() => openEditor({ id: crypto.randomUUID(), text: '' })}
        >
          Add callout
        </Button>
      </div>}
      {placing && (
        <div
          role='status'
          className='flex flex-wrap items-center justify-between gap-2 border border-highlightColor bg-bgColor p-2 text-micro'
        >
          <span>
            {placement.hint ??
              (placement.view === '2d'
                ? 'Note saved. Choose a point on a pattern piece.'
                : 'Note saved. Choose a point on the fitted garment.')}
          </span>
          <Button type='button' size='xs' variant='secondary' onClick={onCancelPlacement}>
            Cancel placement
          </Button>
        </div>
      )}
      {!rows.length && !editing && (
        <Text component='p' variant='label' className='py-3'>
          Add a construction note, then pin it to the pattern or fitted garment.
        </Text>
      )}
      {!editing && rows.length > 0 && (
        <DataTable className='[&_td]:align-middle [&_td]:py-1.5'>
          <thead>
            <tr>
              <th scope='col' data-align='left'>
                Callout
              </th>
              <th scope='col'>
                <span className='sr-only'>Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((entry, index) => (
              <tr
                key={entry.id}
                className={entry.id === active ? 'bg-highlightColor/10' : undefined}
                onDragOver={(event) => {
                  if (dragId.current) event.preventDefault();
                }}
                onDrop={(event) => {
                  if (!dragId.current) return;
                  event.preventDefault();
                  move(dragId.current, index);
                  dragId.current = undefined;
                }}
              >
                <th scope='row' data-align='left' className='normal-case!'>
                  <div className='flex items-start gap-1'>
                    <button
                      type='button'
                      draggable={rows.length > 1}
                      aria-label={`Reorder callout ${index + 1} with Up or Down`}
                      title='Drag to reorder or press Up / Down'
                      className='min-h-7 min-w-6 shrink-0 cursor-grab text-labelColor'
                      onKeyDown={(event) => {
                        if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
                        event.stopPropagation();
                        event.preventDefault();
                        move(entry.id, index + (event.key === 'ArrowUp' ? -1 : 1));
                      }}
                      onDragStart={(event) => {
                        dragId.current = entry.id;
                        event.dataTransfer.setData('text/plain', String(index + 1));
                      }}
                      onDragEnd={() => {
                        dragId.current = undefined;
                      }}
                    >
                      ⠿
                    </button>
                    <button
                      type='button'
                      data-callout-row={entry.id}
                      aria-pressed={entry.id === active}
                      aria-label={`Show callout ${index + 1} in workspace`}
                      className='flex min-h-7 min-w-0 flex-1 scroll-mt-24 items-start gap-1.5 py-1 text-left text-textColor hover:underline'
                      onClick={() => onSelect(entry.id)}
                    >
                      <span className={`grid min-h-5 min-w-5 shrink-0 place-items-center border border-highlightColor px-1 font-bold ${entry.id === active ? 'bg-highlightColor text-white' : 'bg-bgColor text-highlightColor'}`}>
                        {index + 1}
                      </span>
                      <span className='min-w-0'>
                        <span
                          className={
                            'text-textBaseSize [overflow-wrap:anywhere] ' +
                            (entry.id === active ? 'font-bold' : '')
                          }
                        >
                          {entry.text}
                        </span>
                        <span className='block text-labelColor'>
                          {entry.anchor ? pieceName(entry.anchor.pieceId) : 'Unplaced'}
                          {entry.excluded && ' · Excluded'}
                        </span>
                      </span>
                    </button>
                  </div>
                  {!!entry.references?.length && (
                    <div className='flex flex-wrap gap-2 pl-5 text-micro'>
                      {entry.references.map((link, linkIndex) => (
                        <a
                          key={link}
                          href={link}
                          target='_blank'
                          rel='noreferrer'
                          className='underline'
                          title={link}
                          aria-label={`Callout ${index + 1} · Reference ${linkIndex + 1}`}
                        >
                          Reference {linkIndex + 1}
                        </a>
                      ))}
                    </div>
                  )}
                </th>
                <td>
                  <div className='flex items-center justify-end gap-1'>
                    <Button
                      type='button'
                      size='xs'
                      variant='secondary'
                      disabled={Boolean(placement)}
                      aria-label={`Edit callout ${index + 1}`}
                      onClick={() => openEditor(entry)}
                    >
                      Edit
                    </Button>
                    <TechPackDeleteButton
                      label={`Delete callout ${index + 1}`}
                      disabled={Boolean(placement)}
                      onClick={() => deleteRow(index)}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
      {editing && (
        <CalloutEditor
          key={editing.id}
          entry={editing}
          number={current && rows.indexOf(current) + 1}
          existing={Boolean(current)}
          canPick3D={canPick3D}
          onCancel={() => {
            setEditing(undefined);
            setError('');
            focusRow(current?.id);
          }}
          onSave={(payload, view) => {
            update(
              current
                ? rows.map((row) => (row.id === payload.id ? payload : row))
                : [...rows, payload],
              () => {
                onSelect(payload.id);
                setEditing(undefined);
                if (view) onPlace(payload.id, view);
              },
            );
          }}
          onDelete={() => {
            if (current) deleteRow(rows.indexOf(current));
          }}
        />
      )}
      {error && (
        <Text component='p' role='alert'>
          {error}
        </Text>
      )}
    </section>
  );
}

function CalloutEditor({
  entry,
  number,
  existing,
  canPick3D,
  onSave,
  onDelete,
  onCancel,
}: {
  entry: ShirtCallout;
  number?: number;
  existing: boolean;
  canPick3D: boolean;
  onSave: (entry: ShirtCallout, view?: '2d' | '3d') => void;
  onDelete: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'start' });
    ref.current?.querySelector<HTMLTextAreaElement>('textarea')?.focus({ preventScroll: true });
  }, []);
  return (
    <form
      ref={ref}
      data-workspace-overlay-editor=''
      aria-label={existing ? 'Edit callout' : 'New callout'}
      className='grid scroll-mt-24 gap-3 border-t border-borderColor pt-3 text-micro [&_button]:min-h-7'
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        }
      }}
      onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const mode = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value');
        const text = String(fields.get('text') ?? '').trim();
        const references = [
          ...new Set(
            String(fields.get('refs') ?? '')
              .split('\n')
              .map((line) => line.trim())
              .filter(Boolean),
          ),
        ];
        onSave(
          {
            ...entry,
            text,
            references: references.length ? references : undefined,
            excluded: fields.has('excluded') ? true : undefined,
          },
          mode === '2d' || mode === '3d' ? mode : undefined,
        );
      }}
    >
      <Text component='h4' size='small' className='font-bold'>
        {existing ? `Edit callout ${number}` : 'New callout'}
      </Text>
      <label className='grid gap-1'>
        Construction note
        <textarea
          name='text'
          maxLength={500}
          required
          rows={3}
          defaultValue={entry.text}
          className='w-full resize-y border border-borderColor bg-bgColor p-2 text-textBaseSize'
        />
      </label>
      <details open={entry.references?.length ? true : undefined}>
        <summary className='cursor-pointer px-1 py-1 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:content-center'>
          Reference links
        </summary>
        <label className='mt-1 grid gap-1'>
          Up to three links, one per line
          <textarea
            name='refs'
            maxLength={2402}
            rows={2}
            defaultValue={entry.references?.join('\n')}
            className='w-full resize-y border border-borderColor bg-bgColor p-2 text-textBaseSize'
          />
        </label>
      </details>
      <label className='flex items-center gap-1 [@media(pointer:coarse)]:min-h-11'>
        <input type='checkbox' name='excluded' defaultChecked={entry.excluded} />
        Exclude from Tech Pack
      </label>
      {!canPick3D && (
        <Text component='p' variant='label'>Fit the garment to place this callout in 3D.</Text>
      )}
      <div className='flex flex-wrap items-center gap-1'>
        <Button type='submit' size='xs' variant='main'>
          Save callout
        </Button>
        <Button type='submit' size='xs' variant='secondary' value='2d'>
          Save &amp; pin in 2D
        </Button>
        <Button
          type='submit'
          size='xs'
          variant='secondary'
          value='3d'
          disabled={!canPick3D}
          title={canPick3D ? undefined : 'Fit the garment to place this callout in 3D'}
        >
          Save &amp; pin in 3D
        </Button>
        <Button type='button' size='xs' variant='underline' onClick={onCancel}>
          Cancel
        </Button>
        {existing && (
          <TechPackDeleteButton label='Delete callout' onClick={onDelete} />
        )}
      </div>
    </form>
  );
}
