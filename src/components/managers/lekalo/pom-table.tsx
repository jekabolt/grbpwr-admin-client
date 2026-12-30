import { RowOrder } from './row-order';
import { v4 as uuidv4 } from 'uuid';
import { HorizontalPaging } from 'components/managers/tech-card/components/horizontal-paging';
import { useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import {
  GenericPopover,
  BackLink,
  CheckboxCommon,
  Select,
  Button,
  DataTable,
  Input,
  Text,
  ViewSwitch,
} from 'ui';
import { downloadFile } from 'lib/pattern-export/download';
import {
  formatPatternImportDxfPhaseEMeasurementValueV1 as formatLength,
  patternImportDxfPhaseEMillimetresPerUnitV1 as mmPerUnit,
  type PatternImportDxfPhaseEMeasurementUnitV1 as MeasurementUnit,
} from 'components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/measurement-units-v1';
import {
  nextPomCode,
  pomSizeSchema,
  type PomGradeRule,
  type ShirtMeasurementSpec,
  type ShirtPom,
} from './points-of-measure';

import { chestPomId } from './chest-adjustment';
import { TechPackDeleteButton } from './tech-pack-delete-button';
import { exportPomCsv } from './pom-csv';
import { PomCsvReview, type CsvDraft } from './pom-csv-review';
import { readMeasurementRevision, type MeasurementRevision } from './pom-revision';
import { PomRevisionReview } from './pom-revision-review';
import { suggestPomBodyLinks, type ShirtBodyRow } from './pom-body-chart';
import { useScreenFileDrop } from 'lib/file-drop';

export type PomRow = { pom: ShirtPom; values: readonly (number | undefined)[] };
type TableProps = {
  rows: readonly PomRow[];
  sizes: readonly string[];
  labels: readonly string[];
  base: string;
  fitSize: string;
  unit: MeasurementUnit;
  grading: boolean;
  onGradingChange: (grading: boolean) => void;
  spec: ShirtMeasurementSpec;
  bodyRows: readonly ShirtBodyRow[];
  demoRows: readonly ShirtPom[];
  onOpenBodyChart: () => void;
  activeId?: string;
  measured3D: ReadonlyMap<string, number>;
  onShow: (id: string | undefined) => void;
  onAdjustChest?: () => void;
  onDraw: (acrossPieces?: boolean) => void;
  onMeasure3D: () => void;
  canMeasure3D: boolean;
  measuring3D: boolean;
  onChange: (rows: readonly ShirtPom[]) => void;
  onChangeSpec: (spec: ShirtMeasurementSpec) => void;
  onImport: (rows: readonly ShirtPom[], sizes: readonly string[]) => void;
};

const fieldClass =
  'grid min-w-0 gap-1 [overflow-wrap:anywhere] [@media(pointer:coarse)]:[&_input]:min-h-11';

const menuItem = 'min-h-8 [@media(pointer:coarse)]:min-h-11 w-full justify-start px-2 text-left';

export function ShirtPomTable({
  rows,
  sizes,
  labels,
  base,
  fitSize,
  unit,
  grading,
  onGradingChange,
  spec,
  bodyRows,
  demoRows,
  onOpenBodyChart,
  activeId,
  measured3D,
  onShow,
  onAdjustChest,
  onDraw,
  onMeasure3D,
  canMeasure3D,
  measuring3D,
  onChange,
  onChangeSpec,
  onImport,
}: TableProps) {
  const [creating, setCreating] = useState(false);
  const [hoverColumn, setHoverColumn] = useState<string>();
  const [focusColumn, setFocusColumn] = useState<string>();
  const [matrix, setMatrix] = useState<HTMLDivElement | null>(null);
  const [error, setError] = useState('');
  const [sizeError, setSizeError] = useState('');
  const [importStatus, setImportStatus] = useState('');
  const [csv, setCsv] = useState<CsvDraft>();
  const [revision, setRevision] = useState<MeasurementRevision>();
  const revisionFile = useRef<HTMLInputElement>(null);
  const reading = useRef(0);
  const [importError, setImportError] = useState('');
  const [showLinks, setShowLinks] = useState(false);
  const [addMenu, setAddMenu] = useState(false);
  const [tableMenu, setTableMenu] = useState<'actions' | 'sizes'>();
  const addTrigger = useRef<HTMLButtonElement>(null);
  const importFile = useRef<HTMLInputElement>(null);
  const dragged = useRef<string>(undefined);
  const section = useRef<HTMLElement>(null);
  const ratio = mmPerUnit(unit);
  const sampleIndex = sizes.indexOf(base);
  const links = showLinks ? suggestPomBodyLinks(rows, bodyRows, base, sampleIndex) : [];
  function acceptLinks(onlyId?: string) {
    const chosen = new Map(
      links.filter(({ id }) => !onlyId || id === onlyId).map((link) => [link.id, link.grade]),
    );
    try {
      onChange(
        rows.map(({ pom, values }) => {
          const grade = chosen.get(pom.id);
          const sample = values[sampleIndex];
          if (!grade || sample === undefined) return pom;
          return { ...pom, grade, specMm: { ...pom.specMm, [base]: sample } };
        }),
      );
      if (!onlyId || links.length === 1) setShowLinks(false);
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }
  const orderedSizes = [base, ...sizes.filter((size) => size !== base)];
  const number = (mm: number | undefined) =>
    mm === undefined ? '—' : formatLength(mm, unit).formatted.split(' ')[0];
  const absolute = (mm: number) => formatLength(mm, unit).formatted;

  function focusRow(id?: string) {
    requestAnimationFrame(() => {
      const row = Array.from(
        section.current?.querySelectorAll<HTMLButtonElement>('[data-pom-id]') ?? [],
      ).find((button) => button.dataset.pomId === id);
      (row ?? addTrigger.current)?.focus({ preventScroll: true });
    });
  }

  function cancelSpec() {
    setCreating(false);
    setError('');
    focusRow();
  }

  function changeRow(next: ShirtPom) {
    try {
      onChange(rows.map(({ pom }) => (pom.id === next.id ? next : pom)));
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function changeSpecValue(pom: ShirtPom, size: string, value: number | undefined) {
    const values = { ...pom.specMm };
    if (value === undefined) delete values[size];
    else values[size] = value;
    changeRow({ ...pom, specMm: Object.keys(values).length ? values : undefined });
  }

  function deleteRow(id: string) {
    const index = rows.findIndex(({ pom }) => pom.id === id);
    try {
      onChange(rows.filter(({ pom }) => pom.id !== id).map(({ pom }) => pom));
      if (activeId === id) onShow(undefined);
      setError('');
      focusRow((rows[index + 1] ?? rows[index - 1])?.pom.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function addSpec() {
    setAddMenu(false);
    setError('');
    setCreating(true);
  }

  function showFocusedCell(cell: HTMLElement) {
    requestAnimationFrame(() => {
      const active = document.activeElement;
      const scroll = cell.closest('table')?.parentElement;
      if (!scroll || !active || !cell.contains(active)) return;
      const frozen = cell.parentElement?.querySelector('th')?.getBoundingClientRect().width ?? 0;
      const area = scroll.getBoundingClientRect();
      const bounds = cell.getBoundingClientRect();
      const left = area.left + frozen + 2;
      const right = area.right - 2;
      if (bounds.left < left) scroll.scrollLeft -= left - bounds.left;
      else if (bounds.right > right) scroll.scrollLeft += bounds.right - right;
      const sheet = cell.closest('[data-cad-workspace-overlay]');
      const header = sheet?.querySelector('header');
      if (
        sheet &&
        header &&
        active.getBoundingClientRect().top < header.getBoundingClientRect().bottom + 2
      )
        sheet.scrollTop +=
          active.getBoundingClientRect().top - header.getBoundingClientRect().bottom - 2;
    });
  }

  function columnProps(column: string) {
    return {
      'data-measurement-column': column,
      'data-column-highlighted': (hoverColumn ?? focusColumn) === column || undefined,
    };
  }

  function previewBodyLink(id: string, key: string, scale: number) {
    const row = rows.find(({ pom }) => pom.id === id);
    const body = bodyRows.find((entry) => entry.key === key);
    const sample = row?.values[sampleIndex];
    const reference = body?.valuesMm[base];
    if (sample === undefined || reference === undefined) return;
    const size = sizes.find(
      (size) =>
        size !== base &&
        body?.valuesMm[size] !== undefined &&
        row?.pom.specMm?.[size] === undefined,
    );
    if (!size) return;
    const target = sample + (body!.valuesMm[size] - reference) * scale;
    const previous = row?.values[sizes.indexOf(size)];
    return `${size}: ${previous === undefined ? '' : absolute(previous) + ' → '}${absolute(target)}`;
  }

  function exportRows() {
    downloadFile(
      new Blob([exportPomCsv(rows, sizes)], { type: 'text/csv;charset=utf-8' }),
      'lekalo-points-of-measure.csv',
    );
  }

  // A csv dropped anywhere on the workbench lands here (lib/file-drop).
  useScreenFileDrop({
    enabled: true,
    label: 'measurements csv',
    accepts: (f) => /\.(csv|tsv)$/i.test(f.name) || /csv|tab-separated/.test(f.type),
    onFiles: (files) => void importRows(files[0]),
  });

  async function importRows(file: File, comparison = false) {
    const request = ++reading.current;
    setCsv(undefined);
    setRevision(undefined);
    setImportError('');
    setImportStatus('');
    try {
      if (comparison) {
        setImportStatus('Checking saved project…');
        const prior = await readMeasurementRevision(file);
        if (request === reading.current) {
          setImportStatus('');
          setRevision(prior);
        }
        return;
      }
      if (file.size > 1_000_000) throw new Error('Choose a CSV smaller than 1 MB.');
      const text = await file.text();
      if (request === reading.current)
        setCsv({
          text,
          filename: file.name,
          unit,
          rows: rows.map(({ pom }) => pom),
          sizes,
          labels,
        });
    } catch (reason) {
      if (request !== reading.current) return;
      setImportStatus('');
      setImportError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function moveRow(id: string, index: number) {
    const items = rows.map(({ pom }) => pom);
    const from = items.findIndex((pom) => pom.id === id);
    if (from < 0 || from === index || index < 0 || index >= items.length) return;
    const [item] = items.splice(from, 1);
    items.splice(index, 0, item);
    try {
      onChange(items);
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  return (
    <section ref={section} aria-label='Points of measure' className='space-y-2'>
      <div
        role='group'
        aria-label='Measurement sheet actions'
        className='[@media(pointer:coarse)]:[&_button]:min-h-11 flex flex-wrap items-center justify-between gap-2 border-b border-hairline py-1.5'
      >
        <GenericPopover
          title='Add measurement'
          contentProps={{ 'aria-label': 'Add measurement' }}
          noTail
          open={addMenu}
          onOpenChange={setAddMenu}
          triggerRef={addTrigger}
          triggerProps={{
            className:
              'min-h-8 border border-textColor bg-textColor px-2 text-control font-bold text-bgColor uppercase',
          }}
          openElement={
            <>
              Add measurement{' '}
              <span aria-hidden='true' className='ml-2'>
                ⌄
              </span>
            </>
          }
        >
          <div className='grid gap-1'>
            <Button
              type='button'
              size='xs'
              variant='underline'
              className={menuItem}
              onClick={() => {
                setAddMenu(false);
                onDraw();
              }}
            >
              Draw in 2D
            </Button>
            <Button
              type='button'
              size='xs'
              variant='underline'
              className={menuItem}
              onClick={() => {
                setAddMenu(false);
                onDraw(true);
              }}
            >
              Across pattern pieces
            </Button>
            <Button
              type='button'
              size='xs'
              variant='underline'
              className={menuItem}
              disabled={!canMeasure3D}
              onClick={() => {
                setAddMenu(false);
                onMeasure3D();
              }}
            >
              {measuring3D ? 'Cancel 3D measurement' : 'Measure in 3D'}
            </Button>
            {!canMeasure3D && (
              <p className='px-2 text-micro text-labelColor'>Run a fitting to measure in 3D.</p>
            )}
            <Button
              type='button'
              size='xs'
              variant='underline'
              className={menuItem}
              onClick={addSpec}
            >
              Enter spec
            </Button>
          </div>
        </GenericPopover>
        {onAdjustChest && !rows.some(({ pom }) => pom.id === chestPomId) && (
          <Button
            type='button'
            size='xs'
            variant='secondary'
            className='min-h-8 normal-case!'
            data-chest-adjustment-trigger=''
            onClick={onAdjustChest}
          >
            Adjust half chest
          </Button>
        )}
        <GenericPopover
          title={tableMenu === 'sizes' ? 'Sizes' : 'Table actions'}
          noTail
          contentProps={{ 'aria-label': tableMenu === 'sizes' ? 'Sizes' : 'Table actions' }}
          open={tableMenu !== undefined}
          onOpenChange={(open) => setTableMenu(open ? 'actions' : undefined)}
          triggerProps={{
            className: 'min-h-8 border border-borderColor bg-bgColor px-2 text-control uppercase',
            'aria-label': 'Measurement table actions',
          }}
          openElement={
            <>
              Table{' '}
              <span aria-hidden='true' className='ml-2'>
                ⌄
              </span>
            </>
          }
        >
          {tableMenu === 'sizes' ? (
            <div className='grid gap-3 p-1 text-micro'>
              <BackLink className='justify-self-start' onClick={() => setTableMenu('actions')}>
                Table actions
              </BackLink>
              <label className={fieldClass}>
                Sample size
                <Select
                  native
                  value={base}
                  onChange={(event) => {
                    try {
                      onChangeSpec({ ...spec, sampleSize: event.currentTarget.value });
                      setSizeError('');
                    } catch (reason) {
                      setSizeError(reason instanceof Error ? reason.message : String(reason));
                    }
                  }}
                >
                  {sizes.map((size) => (
                    <option key={size}>{size}</option>
                  ))}
                </Select>
              </label>
              <form
                className='grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2'
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = event.currentTarget;
                  const size = pomSizeSchema.safeParse(
                    String(new FormData(form).get('size') ?? '')
                      .trim()
                      .toUpperCase(),
                  );
                  if (
                    !size.success ||
                    sizes.some((entry) => entry.toUpperCase() === size.data) ||
                    spec.extraSizes.length >= 30
                  ) {
                    setSizeError(
                      'Enter a unique size label. Up to 30 additional sizes are supported.',
                    );
                    return;
                  }
                  try {
                    onChangeSpec({ ...spec, extraSizes: [...spec.extraSizes, size.data] });
                    form.reset();
                    setSizeError('');
                  } catch (reason) {
                    setSizeError(reason instanceof Error ? reason.message : String(reason));
                  }
                }}
              >
                <label className={fieldClass}>
                  New size
                  <Input name='size' required maxLength={24} className='min-w-0 w-full' />
                </label>
                <Button type='submit' size='xs' variant='secondary' className='min-h-7'>
                  Add size
                </Button>
              </form>
              {sizeError && (
                <p role='alert' className='w-full'>
                  {sizeError}
                </p>
              )}
            </div>
          ) : (
            <div className='grid gap-1'>
              <Button
                type='button'
                size='xs'
                variant='underline'
                className={menuItem}
                onClick={() => setTableMenu('sizes')}
              >
                Sizes <span aria-hidden='true'>›</span>
              </Button>
              <Button
                type='button'
                size='xs'
                variant='underline'
                className={menuItem}
                disabled={!rows.length || !bodyRows.length}
                onClick={() => {
                  setTableMenu(undefined);
                  setShowLinks(true);
                }}
              >
                Link to Body chart
              </Button>
              {demoRows.length > 0 && !rows.some(({ pom }) => pom.id.startsWith('shirt-pom-')) && (
                <Button
                  type='button'
                  size='xs'
                  variant='underline'
                  className={menuItem}
                  onClick={() => {
                    setTableMenu(undefined);
                    try {
                      onChange([...rows.map(({ pom }) => pom), ...demoRows]);
                    } catch (reason) {
                      setError(reason instanceof Error ? reason.message : String(reason));
                    }
                  }}
                >
                  Add shirt measurements
                </Button>
              )}
              <div className='grid gap-1 border-t border-hairline pt-1'>
                <Button
                  type='button'
                  size='xs'
                  variant='underline'
                  className={menuItem}
                  onClick={() => {
                    setTableMenu(undefined);
                    importFile.current?.click();
                  }}
                >
                  Import CSV
                </Button>
                <Button
                  type='button'
                  size='xs'
                  variant='underline'
                  className={menuItem}
                  onClick={() => {
                    setTableMenu(undefined);
                    revisionFile.current?.click();
                  }}
                >
                  Compare project ZIP
                </Button>
                <Button
                  type='button'
                  size='xs'
                  variant='underline'
                  className={menuItem}
                  disabled={!rows.some(({ pom }) => !pom.excluded)}
                  onClick={() => {
                    setTableMenu(undefined);
                    exportRows();
                  }}
                >
                  Export CSV
                </Button>
              </div>
            </div>
          )}
        </GenericPopover>
      </div>
      {creating && (
        <form
          aria-label='New measurement specification'
          className='[@media(pointer:coarse)]:[&_button]:min-h-11 grid gap-2 border-b border-hairline py-2'
          onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            const name = String(fields.get('name') ?? '').trim();
            const numeric = String(fields.get('sample') ?? '');
            if (!name) return;
            const row: ShirtPom = {
              id: 'pom-' + uuidv4(),
              code: nextPomCode(rows.map(({ pom }) => pom.code)),
              name,
              parts: [],
              manual: true,
              grade: { type: 'manual' },
              specMm: numeric ? { [base]: Number(numeric) * ratio } : undefined,
            };
            try {
              onChange([...rows.map(({ pom }) => pom), row]);
              setCreating(false);
              setError('');
              onShow(row.id);
              focusRow(row.id);
            } catch (reason) {
              setError(reason instanceof Error ? reason.message : String(reason));
            }
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              cancelSpec();
            }
          }}
        >
          <div className='grid grid-cols-[minmax(0,1fr)_6.5rem] gap-2'>
            <label className={fieldClass}>
              Name
              <Input name='name' className='w-full min-w-0' required maxLength={90} autoFocus />
            </label>
            <label className={fieldClass}>
              {base} ({unit})
              <Input
                name='sample'
                className='w-full min-w-0'
                type='number'
                inputMode='decimal'
                min={0}
                max={100_000 / ratio}
                step='any'
              />
            </label>
          </div>
          <div className='flex gap-2'>
            <Button type='submit' size='xs' variant='main'>
              Add spec
            </Button>
            <Button type='button' size='xs' variant='underline' onClick={cancelSpec}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      <input
        ref={importFile}
        type='file'
        accept='.csv,.tsv,text/csv,text/tab-separated-values'
        hidden
        aria-label='Measurements CSV file'
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void importRows(file);
        }}
      />
      <input
        type='file'
        hidden
        accept='.zip,application/zip'
        ref={revisionFile}
        aria-label='Project ZIP for comparison'
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void importRows(file, true);
        }}
      />
      {revision && (
        <PomRevisionReview
          revision={revision}
          rows={rows.map(({ pom }) => pom)}
          sizes={sizes}
          labels={labels}
          onClose={() => setRevision(undefined)}
        />
      )}
      {csv && (
        <PomCsvReview
          draft={csv}
          stale={
            JSON.stringify([csv.rows, csv.sizes, csv.labels]) !==
            JSON.stringify([rows.map(({ pom }) => pom), sizes, labels])
          }
          onCancel={() => setCsv(undefined)}
          onApply={(imported) => {
            onImport(imported.rows, imported.sizes);
            setCreating(false);
            setCsv(undefined);
            setImportStatus(`${imported.added} added · ${imported.updated} updated`);
          }}
        />
      )}
      {importStatus && (
        <Text component='p' role='status'>
          {importStatus}
        </Text>
      )}
      {importError && (
        <Text component='p' role='alert'>
          {importError}
        </Text>
      )}
      {error && (
        <Text component='p' role='alert'>
          {error}
        </Text>
      )}
      {showLinks && (
        <section
          aria-label='Body link suggestions'
          className='space-y-2 border-b border-hairline py-2'
        >
          <div className='flex flex-wrap items-center justify-between gap-1'>
            <Text component='h4' className='font-bold'>
              Link to Body chart
            </Text>
            <div className='flex flex-wrap gap-1'>
              <Button type='button' size='xs' variant='underline' onClick={onOpenBodyChart}>
                Edit body chart
              </Button>
              {links.length > 0 && (
                <Button type='button' size='xs' variant='main' onClick={() => acceptLinks()}>
                  Link all ({links.length})
                </Button>
              )}
              <Button
                type='button'
                size='xs'
                variant='secondary'
                onClick={() => setShowLinks(false)}
              >
                Done
              </Button>
            </div>
          </div>
          <p className='text-micro text-labelColor'>
            Suggested from measurement names. A link keeps the {base} spec and uses the change in
            the body measurement to grade other sizes.
          </p>
          {!links.length ? (
            <Text component='p' variant='label'>
              No matching measurements for the sample size.
            </Text>
          ) : (
            <ul className='divide-y divide-hairline'>
              {links.map(({ id, name, body, grade, code }) => (
                <li key={id} className='flex items-center justify-between gap-2 py-1 text-micro'>
                  <span>
                    {code} · {name}
                    <span className='block text-labelColor'>
                      Body chart · {body}
                      {grade.scale === 0.5 ? ' · Half the size change' : ''}
                    </span>
                    <span className='block text-labelColor'>
                      {previewBodyLink(id, grade.key, grade.scale) ??
                        'Add body values for other sizes to grade this row.'}
                    </span>
                  </span>
                  <Button
                    aria-label={`Link ${name} to ${body}`}
                    type='button'
                    size='xs'
                    variant='secondary'
                    onClick={() => acceptLinks(id)}
                  >
                    Link
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <div className='flex flex-wrap items-end justify-between gap-x-3 border-b border-hairline'>
        <ViewSwitch
          quiet
          label='Measurement table'
          value={grading ? 'grading' : 'values'}
          options={[
            { value: 'values', label: 'Values', hint: 'Measurement values by size' },
            { value: 'grading', label: 'Grade changes', hint: 'Differences from the sample size' },
          ]}
          onChange={(view) => onGradingChange(view === 'grading')}
          className='gap-3 [@media(pointer:fine)]:[&_[role=radio]]:min-h-8 [&_[role=radio]]:whitespace-nowrap [&_[role=radio]]:border-b-2 [&_[role=radio]]:border-transparent [&_[role=radio]]:px-1 [&_[role=radio]]:text-control [&_[role=radio]]:normal-case [&_[role=radio]]:tracking-normal [&_[role=radio]]:no-underline [&_[role=radio][aria-checked=true]]:border-highlightColor'
        />
        <HorizontalPaging viewport={matrix} label='measurement columns' frozenColumn />
      </div>
      {!rows.length ? (
        <Text component='p' variant='label' className='py-3'>
          Draw a point or path, or enter a spec.
        </Text>
      ) : (
        <div
          onPointerMove={(event) => {
            const cell =
              event.target instanceof Element && event.target.closest('[data-measurement-column]');
            setHoverColumn(
              cell ? cell.getAttribute('data-measurement-column') ?? undefined : undefined,
            );
          }}
          onPointerLeave={() => setHoverColumn(undefined)}
          onFocusCapture={(event) => {
            const cell = event.target.closest<HTMLElement>('[data-measurement-column]');
            setHoverColumn(undefined);
            setFocusColumn(cell?.getAttribute('data-measurement-column') ?? undefined);
            if (cell) showFocusedCell(cell);
          }}
          onBlurCapture={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null))
              setFocusColumn(undefined);
          }}
        >
          <DataTable
            scrollRef={setMatrix}
            className='[&_td]:align-middle [&_td]:py-1.5 [@media(pointer:coarse)]:[&_[data-measurement-column]]:px-0.5 [&_[data-column-highlighted]]:bg-highlightColor/8 [&_th[data-column-highlighted]]:text-highlightColor [&_tr:hover>td[data-column-highlighted]]:bg-highlightColor/18 [&_tr:focus-within>td[data-column-highlighted]]:bg-highlightColor/18'
          >
            <thead>
              <tr>
                <th scope='col' data-align='left' className='sticky left-0 z-10 bg-bgColor'>
                  {grading ? `Grade change from ${base} · ${unit}` : `Measurement · ${unit}`}
                </th>
                <th scope='col' className='whitespace-nowrap' {...columnProps(base)}>
                  {base} sample
                </th>
                {orderedSizes.slice(1).map((size) => (
                  <th key={size} scope='col' className='whitespace-nowrap' {...columnProps(size)}>
                    {size}
                  </th>
                ))}
                <th scope='col' className='whitespace-nowrap' {...columnProps('@minus')}>
                  Tol −
                </th>
                <th scope='col' className='whitespace-nowrap' {...columnProps('@plus')}>
                  Tol +
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ pom, values }, index) => {
                const fitted = measured3D.get(pom.id);
                const target = values[sizes.indexOf(fitSize)];
                const delta =
                  fitted !== undefined && target !== undefined ? fitted - target : undefined;
                const applies = pom.lowerMm !== undefined || pom.upperMm !== undefined;
                const out =
                  delta !== undefined &&
                  applies &&
                  (delta < -(pom.lowerMm ?? 0) - 0.00001 || delta > (pom.upperMm ?? 0) + 0.00001);
                const selected = activeId === pom.id;
                const hasAdjustment = pom.id === chestPomId && Boolean(onAdjustChest);
                return (
                  <tr
                    key={pom.id}
                    className={
                      selected
                        ? 'group bg-highlightColor/10 hover:bg-highlightColor/13'
                        : 'group hover:bg-pageBg focus-within:bg-pageBg'
                    }
                    onDragOver={(event) => {
                      if (dragged.current && dragged.current !== pom.id) event.preventDefault();
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      if (dragged.current) moveRow(dragged.current, index);
                      dragged.current = undefined;
                    }}
                  >
                    <th
                      scope='row'
                      data-align='left'
                      className={
                        'sticky left-0 z-10 min-w-[11.5rem] max-w-[13rem] normal-case! bg-bgColor @min-[21rem]:min-w-52 ' +
                        (selected
                          ? 'before:pointer-events-none before:absolute before:inset-0 before:bg-highlightColor/10'
                          : 'group-hover:bg-pageBg group-focus-within:bg-pageBg')
                      }
                    >
                      <div className='relative grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1'>
                        <Button
                          variant='surface'
                          data-pom-id={pom.id}
                          aria-pressed={selected}
                          aria-label={`Show ${pom.name} in workspace`}
                          onClick={() => onShow(pom.id)}
                          className={
                            'flex min-h-8 min-w-0 scroll-mt-24 items-start gap-1.5 py-1 text-left text-textColor hover:underline ' +
                            (hasAdjustment ? 'col-span-2' : 'col-span-full')
                          }
                        >
                          <span
                            className={
                              'grid min-h-5 min-w-5 shrink-0 place-items-center  border border-highlightColor px-1 font-bold ' +
                              (selected
                                ? 'bg-highlightColor text-bgColor'
                                : 'bg-bgColor text-highlightColor')
                            }
                          >
                            {pom.code}
                          </span>
                          <span className='min-w-0'>
                            <span
                              className={
                                'text-textBaseSize [overflow-wrap:anywhere] ' +
                                (selected ? 'font-bold' : '')
                              }
                            >
                              {pom.name}
                            </span>
                            {pom.excluded && (
                              <span className='block text-labelColor'>Excluded</span>
                            )}
                            {!grading &&
                              (fitted !== undefined ? (
                                <span className='mt-0.5 block text-labelColor'>
                                  <span className='whitespace-nowrap'>3D {absolute(fitted)}</span>
                                  {delta !== undefined &&
                                    applies &&
                                    (out ? ' · Out of tol' : ' · In tol')}
                                </span>
                              ) : pom.pin ? (
                                <span className='block text-labelColor'>Point</span>
                              ) : null)}
                          </span>
                        </Button>
                        {hasAdjustment && (
                          <Button
                            type='button'
                            size='xs'
                            variant='underline'
                            className='col-start-3 row-start-1 min-h-8 justify-self-end px-0 normal-case!'
                            aria-label='Adjust half chest'
                            data-chest-adjustment-trigger=''
                            onClick={onAdjustChest}
                          >
                            Adjust
                          </Button>
                        )}
                        <RowOrder
                          id={pom.id}
                          label={pom.name}
                          index={index}
                          count={rows.length}
                          dragged={dragged}
                          move={moveRow}
                        />
                        <div className='col-span-2 col-start-2 flex items-center justify-end gap-1'>
                          <MeasurementRowMenu
                            pom={pom}
                            sample={values[sampleIndex]}
                            base={base}
                            unit={unit}
                            ratio={ratio}
                            bodyRows={bodyRows}
                            onOpen={() => onShow(pom.id)}
                            change={changeRow}
                          />
                          <TechPackDeleteButton
                            label={`Delete measurement ${pom.name}`}
                            onClick={() => deleteRow(pom.id)}
                          />
                        </div>
                      </div>
                    </th>
                    {orderedSizes.map((size) => {
                      const value = values[sizes.indexOf(size)];
                      const ref = values[sampleIndex];
                      const shown = grading
                        ? value !== undefined && ref !== undefined
                          ? value - ref
                          : undefined
                        : value;
                      return (
                        <td
                          key={size}
                          className='whitespace-nowrap'
                          data-sample-size={size === base || undefined}
                          {...columnProps(size)}
                        >
                          {grading ? (
                            `${shown !== undefined && shown > 0 ? '+' : ''}${number(shown)}`
                          ) : (
                            <MeasurementNumberCell
                              label={`${pom.name} · ${size} (${unit})`}
                              display={number(shown)}
                              value={pom.specMm?.[size]}
                              ratio={ratio}
                              change={(next) => changeSpecValue(pom, size, next)}
                            />
                          )}
                        </td>
                      );
                    })}
                    <td className='whitespace-nowrap' {...columnProps('@minus')}>
                      <MeasurementNumberCell
                        label={`${pom.name} · Tol − (${unit})`}
                        display={number(pom.lowerMm)}
                        value={pom.lowerMm}
                        ratio={ratio}
                        change={(lowerMm) => changeRow({ ...pom, lowerMm })}
                      />
                    </td>
                    <td className='whitespace-nowrap' {...columnProps('@plus')}>
                      <MeasurementNumberCell
                        label={`${pom.name} · Tol + (${unit})`}
                        display={number(pom.upperMm)}
                        value={pom.upperMm}
                        ratio={ratio}
                        change={(upperMm) => changeRow({ ...pom, upperMm })}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </DataTable>
        </div>
      )}
    </section>
  );
}

function MeasurementNumberCell({
  label,
  display,
  value,
  ratio,
  change,
}: {
  label: string;
  display: string;
  value: number | undefined;
  ratio: number;
  change: (value: number | undefined) => void;
}) {
  const [editing, setEditing] = useState(false);
  // Keep the column stable when a compact value becomes an editable number.
  const metrics =
    'h-8 px-1 text-right tabular-nums ' +
    (display.length > 6 ? 'w-28' : display.length > 4 ? 'w-20' : 'w-14');
  const numberButton = useRef<HTMLButtonElement>(null);
  const abort = useRef(false);
  if (!editing) {
    return (
      <Button
        variant='surface'
        ref={numberButton}
        className={metrics + ' hover:underline'}
        aria-label={`Edit ${label}: ${display}`}
        title={`Edit ${label}`}
        onClick={() => {
          abort.current = false;
          setEditing(true);
        }}
      >
        {display}
      </Button>
    );
  }
  return (
    <Input
      type='number'
      inputMode='decimal'
      step='any'
      min={0}
      max={100_000 / ratio}
      defaultValue={value === undefined ? '' : Number((value / ratio).toFixed(8))}
      placeholder={display === '—' ? undefined : display}
      aria-label={label}
      autoFocus
      className={metrics + ' ml-auto'}
      onBlur={(event: FocusEvent<HTMLInputElement>) => {
        const input = event.currentTarget;
        const next = input.value ? input.valueAsNumber * ratio : undefined;
        if (
          !abort.current &&
          input.validity.valid &&
          input.value !== input.defaultValue &&
          next !== value
        )
          change(next);
        setEditing(false);
      }}
      onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key !== 'Enter' && event.key !== 'Escape') return;
        event.stopPropagation();
        event.preventDefault();
        if (event.key === 'Escape') abort.current = true;
        else if (!event.currentTarget.reportValidity()) return;
        event.currentTarget.blur();
        requestAnimationFrame(() => numberButton.current?.focus({ preventScroll: true }));
      }}
    />
  );
}

const ruleLabels = {
  grow: 'Grow',
  ungraded: 'Fixed',
  manual: 'By size',
  linear: 'Step',
  linked: 'Body chart',
} as const;
type RuleChoice = keyof typeof ruleLabels;
const ruleHelp: Record<RuleChoice, string> = {
  grow: 'Read each size from the graded pattern.',
  ungraded: 'Use the sample value for sizes without a table entry.',
  manual: 'Enter the values in the table.',
  linear: 'Apply the step for each size above or below the sample.',
  linked: 'Grade from the change in a body measurement.',
};

function MeasurementRowMenu({
  pom,
  sample,
  base,
  unit,
  ratio,
  bodyRows,
  onOpen,
  change,
}: {
  pom: ShirtPom;
  sample?: number;
  base: string;
  unit: MeasurementUnit;
  ratio: number;
  bodyRows: readonly ShirtBodyRow[];
  onOpen: () => void;
  change: (pom: ShirtPom) => void;
}) {
  const rule = pom.grade?.type ?? 'grow';
  const pivot = pom.grade && pom.grade.type !== 'manual' ? pom.grade.baseSize ?? base : base;
  const hasGradeGeometry = pom.parts.length > 0;
  const activeBody = pom.grade?.type === 'linked' ? pom.grade.key : undefined;
  const availableBodyRows = bodyRows.filter(
    ({ valuesMm, key }) => valuesMm[base] !== undefined || key === activeBody,
  );
  const ruleChoices: readonly RuleChoice[] = hasGradeGeometry
    ? ['ungraded', 'grow', 'manual']
    : ['ungraded', 'manual'];
  const modeName =
    rule === 'grow' && !hasGradeGeometry
      ? pom.torsoSection || pom.spatial
        ? '3D'
        : 'Point'
      : ruleLabels[rule];

  function setRule(value: RuleChoice) {
    if (rule === value) return;
    if (value === 'grow') {
      change({ ...pom, grade: undefined });
      return;
    }
    const body = availableBodyRows[0];
    const grade: PomGradeRule | undefined =
      value === 'linked'
        ? body && { type: value, key: body.key, scale: 1, baseSize: base }
        : value === 'linear'
          ? { type: value, stepMm: 0, baseSize: base }
          : value === 'manual'
            ? { type: value }
            : { type: value, baseSize: base };
    if (!grade) return;
    const values =
      value !== 'manual' && sample !== undefined && pom.specMm?.[base] === undefined
        ? { ...pom.specMm, [base]: sample }
        : pom.specMm;
    change({ ...pom, grade, specMm: values });
  }

  return (
    <GenericPopover
      title={`${pom.code} · ${pom.name}`}
      noTail
      contentProps={{ 'aria-label': `Options for ${pom.name}` }}
      onOpenChange={(open) => {
        if (open) onOpen();
      }}
      triggerProps={{
        'aria-label': `Options for ${pom.name}`,
        title: 'Size rule and measurement settings',
        className: 'min-h-7 shrink-0 gap-1 px-1 text-micro text-labelColor hover:text-textColor',
      }}
      openElement={
        <>
          {modeName}
          <span aria-hidden='true'>⌄</span>
        </>
      }
    >
      <div className='grid gap-2 p-1 text-micro'>
        <div role='group' aria-label='Size rule' className='flex flex-wrap gap-1'>
          {ruleChoices.map((choice) => (
            <Button
              key={choice}
              type='button'
              size='xs'
              variant={rule === choice ? 'main' : 'secondary'}
              aria-pressed={rule === choice}
              onClick={() => setRule(choice)}
            >
              {ruleLabels[choice]}
            </Button>
          ))}
        </div>
        {(rule !== 'grow' || hasGradeGeometry) && (
          <p className='text-labelColor'>{ruleHelp[rule]}</p>
        )}
        <details className='border-t border-hairline pt-1'>
          <summary className='cursor-pointer py-1'>More settings</summary>
          <div className='mt-1 grid gap-2'>
            <label className={fieldClass}>
              Name
              <Input
                key={pom.name}
                defaultValue={pom.name}
                maxLength={90}
                required
                onBlur={(event: FocusEvent<HTMLInputElement>) => {
                  const name = event.currentTarget.value.trim();
                  if (name && name !== pom.name) change({ ...pom, name });
                  else event.currentTarget.value = pom.name;
                }}
                onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                  if (event.key === 'Enter') event.currentTarget.blur();
                }}
              />
            </label>
            <label className={fieldClass}>
              Code
              <Input
                key={pom.code}
                defaultValue={pom.code}
                maxLength={24}
                required
                onBlur={(event: FocusEvent<HTMLInputElement>) => {
                  const code = event.currentTarget.value.trim();
                  if (code && code !== pom.code) change({ ...pom, code });
                  else event.currentTarget.value = pom.code;
                }}
                onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                  if (event.key === 'Enter') event.currentTarget.blur();
                }}
              />
            </label>
            <label className={fieldClass}>
              Size rule
              <Select
                native
                value={rule}
                onChange={(event) => setRule(event.currentTarget.value as RuleChoice)}
              >
                {!hasGradeGeometry && rule === 'grow' && <option value='grow'>{modeName}</option>}
                {ruleChoices.map((choice) => (
                  <option value={choice} key={choice}>
                    {ruleLabels[choice]}
                  </option>
                ))}
                <option value='linear'>Step per size</option>
                {(availableBodyRows.length > 0 || rule === 'linked') && (
                  <option value='linked'>Body chart</option>
                )}
              </Select>
            </label>
            {pom.grade?.type === 'linear' && (
              <label className={fieldClass}>
                Step ({unit})
                <Input
                  type='number'
                  step='any'
                  key={pom.grade.stepMm}
                  defaultValue={pom.grade.stepMm / ratio}
                  onBlur={(event: FocusEvent<HTMLInputElement>) => {
                    const stepMm = event.currentTarget.valueAsNumber * ratio;
                    if (
                      Number.isFinite(stepMm) &&
                      pom.grade?.type === 'linear' &&
                      stepMm !== pom.grade.stepMm
                    )
                      change({ ...pom, grade: { type: 'linear', stepMm, baseSize: pivot } });
                  }}
                  onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                    if (event.key === 'Enter') event.currentTarget.blur();
                  }}
                />
              </label>
            )}
            {pom.grade?.type === 'linked' && (
              <>
                <label className={fieldClass}>
                  Body measurement
                  <Select
                    native
                    value={pom.grade.key}
                    onChange={(event) => {
                      if (pom.grade?.type === 'linked')
                        change({ ...pom, grade: { ...pom.grade, key: event.currentTarget.value } });
                    }}
                  >
                    {!availableBodyRows.some(({ key }) => key === activeBody) && (
                      <option value={activeBody}>Unavailable link</option>
                    )}
                    {availableBodyRows.map(({ key, label }) => (
                      <option value={key} key={key}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </label>
                <label className={fieldClass}>
                  Scale ×
                  <Input
                    type='number'
                    step='any'
                    min={0}
                    max={10}
                    key={pom.grade.scale}
                    defaultValue={pom.grade.scale}
                    onBlur={(event: FocusEvent<HTMLInputElement>) => {
                      const scale = event.currentTarget.valueAsNumber;
                      if (
                        event.currentTarget.validity.valid &&
                        Number.isFinite(scale) &&
                        pom.grade?.type === 'linked' &&
                        scale !== pom.grade.scale
                      )
                        change({ ...pom, grade: { ...pom.grade, scale } });
                    }}
                    onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                      if (event.key === 'Enter') event.currentTarget.blur();
                    }}
                  />
                </label>
              </>
            )}
            <label className={fieldClass}>
              How to measure
              <Input
                key={pom.instructions}
                defaultValue={pom.instructions}
                maxLength={500}
                onBlur={(event: FocusEvent<HTMLInputElement>) => {
                  const instructions = event.currentTarget.value.trim() || undefined;
                  if (instructions !== pom.instructions) change({ ...pom, instructions });
                }}
                onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                  if (event.key === 'Enter') event.currentTarget.blur();
                }}
              />
            </label>
            <label className='flex min-h-7 items-center gap-1.5'>
              <CheckboxCommon
                checked={Boolean(pom.qc)}
                onChange={(nextChecked) => change({ ...pom, qc: nextChecked ? true : undefined })}
              />
              Checked by QC
            </label>
            <label className='flex min-h-7 items-center gap-1.5'>
              <CheckboxCommon
                checked={Boolean(pom.excluded)}
                onChange={(nextChecked) =>
                  change({ ...pom, excluded: nextChecked ? true : undefined })
                }
              />
              Exclude from Tech Pack
            </label>
          </div>
        </details>
      </div>
    </GenericPopover>
  );
}
