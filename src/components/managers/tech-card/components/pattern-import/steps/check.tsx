import { useMemo, useState } from 'react';
import { canDownloadUnresolvedDraft } from 'lib/pattern-import/gate/draft-download';
import { readRawDxf, type RawDxf } from 'lib/pattern-import/gate/reader';
import type { BoxMm, DraftScope } from 'lib/pattern-import/types';
import { bboxOf, unionBox } from 'lib/pattern-import/write/geom';
import { InspectSheet } from './inspect-sheet';
import { Button, Close, Text } from 'ui';
import type { ImportSessionApi } from '../use-import-session';
import { SheetViewport, SHEET_INK, ptsAttr, vy } from '../sheet-viewport';
import { NativeSelect, Panel } from '../ui-bits';

function readSheet(scope: DraftScope) {
  let blocks: RawDxf['blocks'];
  try {
    blocks = readRawDxf(scope.dxfText).blocks;
  } catch {
    blocks = new Map();
  }
  const missing: string[] = [];
  const figures = scope.manifest.blocks.flatMap((block) => {
    const rings = (blocks.get(block.block) ?? []).filter(
      (e) =>
        e.layer === scope.manifest.layers.cut &&
        e.closed &&
        e.pts.length >= 3 &&
        e.pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)),
    );
    if (!rings.length) missing.push(block.block);
    return rings.map((ring) => ({
      block,
      points: ptsAttr(ring.pts),
      box: bboxOf(ring.pts),
    }));
  });
  const box = figures.length ? figures.map((f) => f.box).reduce(unionBox) : undefined;
  const labels = new Map<string, BoxMm>();
  for (const f of figures) {
    const old = labels.get(f.block.identity);
    labels.set(f.block.identity, old ? unionBox(old, f.box) : f.box);
  }
  return { scope, blocks, figures, labels, box, missing };
}

/** The writer places all sizes of an identity with one translation. Preserve that nest;
 * only separate independent fabric files, which each start in their own coordinate frame. */
export type ReadSheet = ReturnType<typeof readSheet>;
function WrittenSheet({
  scopes,
  api,
  automaticDraft,
}: {
  scopes: DraftScope[];
  api: ImportSessionApi;
  automaticDraft?: boolean;
}) {
  const sheets = useMemo(() => scopes.map(readSheet), [scopes]);
  const [inspect, setInspect] = useState<string | null>(null);
  const [showReport, setShowReport] = useState(false);
  const reports = sheets
    .map((sheet) => {
      const report = api.session.gate?.[sheet.scope.target.scopeKey];
      return {
        sheet,
        blocked: report?.passed === false,
        checks: report?.checks.filter((c) => !c.ok) ?? [],
      };
    })
    .filter((r) => r.blocked || r.checks.length || r.sheet.missing.length);
  const blocked = reports.some((r) => r.blocked);
  const status = blocked
    ? automaticDraft && canDownloadUnresolvedDraft(api.session)
      ? 'Draft only · Apply blocked'
      : 'File blocked'
    : `Warnings · ${reports.reduce((sum, r) => sum + r.checks.length + Number(r.sheet.missing.length > 0), 0)}`;
  function openCut(key: string) {
    setShowReport(false);
    setInspect(key);
  }
  const [size, setSize] = useState('');
  const sizes = [
    ...new Set(
      scopes.flatMap((s) => [
        ...s.manifest.sizes.map((z) => z.token),
        ...s.manifest.blocks.map((b) => b.sizeToken),
      ]),
    ),
  ];
  const selected = sizes.includes(size) ? size : '';
  let bounds: BoxMm | undefined;
  const layout = sheets.flatMap((sheet) => {
    if (!sheet.box) return [];
    const dx = bounds ? bounds.maxX + 30 - sheet.box.minX : 0;
    const box = { ...sheet.box, minX: sheet.box.minX + dx, maxX: sheet.box.maxX + dx };
    bounds = bounds ? unionBox(bounds, box) : box;
    return [{ ...sheet, dx }];
  });
  const visible = layout.some((s) =>
    s.figures.some((f) => !selected || f.block.sizeToken === selected),
  );
  return (
    <Panel
      title='layout'
      className='h-full dxf-check-panel'
      bodyClassName='import-check-body flex flex-col md:flex-row p-0'
      aside={
        <div className='flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-1'>
          {reports.length > 0 && (
            <Button
              type='button'
              className={`text-micro uppercase underline ${blocked ? 'text-error' : 'text-warning'}`}
              aria-expanded={showReport}
              onClick={() => {
                setInspect(null);
                setShowReport(!showReport);
              }}
            >
              {status}
            </Button>
          )}
          {layout.length > 0 && (
            <Button
              type='button'
              className='text-micro uppercase underline'
              aria-expanded={inspect !== null}
              onClick={() => (inspect === null ? openCut('') : setInspect(null))}
            >
              {inspect === null ? 'Inspect' : 'back'}
            </Button>
          )}
          {inspect === null && (
            <NativeSelect
              className='w-auto'
              aria-label='Displayed size'
              value={selected}
              onChange={setSize}
              options={[
                { value: '', label: 'All sizes' },
                ...sizes.map((s) => ({ value: s, label: s })),
              ]}
            />
          )}
        </div>
      }
    >
      {inspect !== null && layout.length ? (
        <InspectSheet api={api} sheets={sheets} initial={inspect} size={selected} />
      ) : bounds && visible ? (
        <div className='min-h-0 min-w-0 flex-1' data-testid='written-sheet'>
          <SheetViewport
            bbox={bounds}
            onPick={(key) => {
              if (key) openCut(key);
            }}
          >
            {({ unit }) =>
              layout.map((s) => (
                <g key={s.scope.target.scopeKey} transform={`translate(${s.dx} 0)`}>
                  {s.figures.map(
                    (f, index) =>
                      (!selected || f.block.sizeToken === selected) && (
                        <polygon
                          key={index}
                          data-key={JSON.stringify([s.scope.target.scopeKey, f.block.block])}
                          className='cursor-pointer hover:stroke-success'
                          role='img'
                          aria-label={f.block.block}
                          points={f.points}
                          fill={selected ? SHEET_INK.fill : 'transparent'}
                          stroke={SHEET_INK.ink}
                          strokeWidth={unit * (selected ? 1.6 : 1)}
                        >
                          <title>{f.block.block}</title>
                        </polygon>
                      ),
                  )}
                  {[...s.labels].map(([identity, box]) => {
                    // Hide labels that would run into the next outline until the user zooms in.
                    if (box.maxX - box.minX < (identity.length * 7 + 4) * unit) return null;
                    if (
                      selected &&
                      !s.figures.some(
                        (f) => f.block.identity === identity && f.block.sizeToken === selected,
                      )
                    )
                      return null;
                    return (
                      <text
                        key={identity}
                        x={(box.minX + box.maxX) / 2}
                        y={vy((box.minY + box.maxY) / 2)}
                        textAnchor='middle'
                        fontSize={unit * 11}
                        fill={SHEET_INK.ink}
                        stroke='white'
                        strokeWidth={unit * 3}
                        paintOrder='stroke'
                        pointerEvents='none'
                      >
                        {identity}
                      </text>
                    );
                  })}
                </g>
              ))
            }
          </SheetViewport>
        </div>
      ) : (
        <div className='flex-1 p-2'>
          <Text size='micro'>
            {selected ? 'No pieces written in this size' : 'Outline unavailable'}
          </Text>
        </div>
      )}
      {showReport && reports.length > 0 && (
        <aside
          aria-label='Inspect file issues'
          className='max-h-[45%] shrink-0 overflow-y-auto border-hairline bg-bgColor text-textBaseSize md:max-h-none md:w-80 md:border-l'
        >
          <div className='flex items-center justify-between px-2 py-1'>
            <strong>FILE ISSUES</strong>
            <Close aria-label='close file issues' onClick={() => setShowReport(false)} />
          </div>
          {reports.map(({ sheet, blocked, checks }) => (
            <section
              className='border-t border-hairline p-2 wrap-anywhere'
              key={sheet.scope.target.scopeKey}
            >
              <strong className={blocked ? 'text-error' : 'text-labelColor'}>
                {sheet.scope.filename}
              </strong>
              {blocked && !checks.some((c) => c.severity === 'block') && (
                <p>The export check did not report a reason.</p>
              )}
              {sheet.missing.length > 0 && <p>Outline unavailable · {sheet.missing.join(', ')}</p>}
              {checks.map((c, i) => {
                const names = c.blocks?.filter((name) => name !== '*') ?? [];
                const cuts = [
                  ...new Set(
                    sheet.figures
                      .filter(
                        (f) =>
                          names.includes(f.block.block) ||
                          names.includes(f.block.identity) ||
                          c.places?.some((p) => p.block === f.block.block),
                      )
                      .map((f) => f.block.block),
                  ),
                ];
                return (
                  <div key={c.id + i} className='mt-2 grid gap-1 border-t border-hairline pt-2'>
                    <span className={c.severity === 'block' ? 'text-error' : 'text-labelColor'}>
                      {c.id} · {c.severity === 'block' ? 'Blocked' : 'Warning'}
                    </span>
                    <BlockReason id={c.id} note={c.note} />
                    {names.length > 0 && <div className='text-labelColor'>{names.join(', ')}</div>}
                    {cuts.length > 0 && (
                      <NativeSelect
                        className='w-full'
                        aria-label={'Inspect affected cut · ' + c.id}
                        value=''
                        onChange={(name) =>
                          openCut(JSON.stringify([sheet.scope.target.scopeKey, name]))
                        }
                        options={[
                          { value: '', label: 'Inspect affected cut', disabled: true },
                          ...cuts.map((name) => ({ value: name, label: name })),
                        ]}
                      />
                    )}
                  </div>
                );
              })}
            </section>
          ))}
        </aside>
      )}
    </Panel>
  );
}

function BlockReason({ id, note }: { id: string; note?: string }) {
  const message = note || id;
  const summary =
    id === 'G15-derived' && message.includes('an end does not land')
      ? 'A reconstructed line ends away from the printed outline.'
      : id === 'G16-glyphs' && message.includes('short strokes')
        ? 'Short lines inside the pieces may be lettering or a watermark.'
        : id === 'G18-grain-source' && message.includes('read from lettering')
          ? 'The grainline may have been picked up from text.'
          : id === 'G19-chrome' && message.includes('registration mark')
            ? 'The cut line follows a page registration mark.'
            : null;
  if (!summary) return <>{message}</>;
  const reasons = [...new Set(message.split(/; (?=[^;: ]+: )/))];
  return (
    <details>
      <summary className='cursor-pointer'>{summary}</summary>
      {reasons.map((reason) => (
        <div key={reason}>{reason}</div>
      ))}
    </details>
  );
}

/** Check is a readback of the per-size file. It has no answer controls in either mode. */
export function CheckStep({
  api,
  automaticDraft,
}: {
  api: ImportSessionApi;
  automaticDraft?: boolean;
}) {
  const scopes = api.session.draft?.scopes ?? [];
  return (
    <div
      className='flex h-full min-h-0 flex-col'
      data-testid={automaticDraft ? 'automatic-check-summary' : 'check-summary'}
    >
      {!scopes.length && <Text size='micro'>No file written</Text>}
      {scopes.length > 0 && (
        <WrittenSheet api={api} scopes={scopes} automaticDraft={automaticDraft} />
      )}
    </div>
  );
}
