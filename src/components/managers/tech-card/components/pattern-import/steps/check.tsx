import { useMemo, useState } from 'react';
import { readRawDxf, type RawDxf } from 'lib/pattern-import/gate/reader';
import type { BoxMm, DraftScope } from 'lib/pattern-import/types';
import { bboxOf, unionBox } from 'lib/pattern-import/write/geom';
import { Button, Text } from 'ui';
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
  return { scope, figures, labels, box, missing };
}

/** The writer places all sizes of an identity with one translation. Preserve that nest;
 * only separate independent fabric files, which each start in their own coordinate frame. */
function WrittenSheet({ scopes }: { scopes: DraftScope[] }) {
  const sheets = useMemo(() => scopes.map(readSheet), [scopes]);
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
      title='Cut layout'
      aside={
        <NativeSelect
          aria-label='Displayed size'
          value={selected}
          onChange={setSize}
          options={[
            { value: '', label: 'All sizes' },
            ...sizes.map((s) => ({ value: s, label: s })),
          ]}
        />
      }
    >
      {bounds && visible ? (
        <div className='h-[60vh] min-h-72' data-testid='written-sheet'>
          <SheetViewport bbox={bounds}>
            {({ unit }) =>
              layout.map((s) => (
                <g key={s.scope.target.scopeKey} transform={`translate(${s.dx} 0)`}>
                  {s.figures.map(
                    (f, index) =>
                      (!selected || f.block.sizeToken === selected) && (
                        <polygon
                          key={index}
                          role='img'
                          aria-label={f.block.block}
                          points={f.points}
                          fill={selected ? SHEET_INK.fill : 'none'}
                          stroke={SHEET_INK.ink}
                          strokeWidth={unit * (selected ? 1.6 : 1)}
                        >
                          <title>{f.block.block}</title>
                        </polygon>
                      ),
                  )}
                  {[...s.labels].map(([identity, box]) => {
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
        <Text size='micro'>
          {selected ? 'No pieces written in this size' : 'Outline unavailable'}
        </Text>
      )}
      {sheets.map(
        (s) =>
          s.missing.length > 0 && (
            <Text key={s.scope.target.scopeKey} size='micro'>
              Outline unavailable · {s.missing.join(', ')}
            </Text>
          ),
      )}
    </Panel>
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
      className='h-full overflow-auto'
      data-testid={automaticDraft ? 'automatic-check-summary' : 'check-summary'}
    >
      {!scopes.length && <Text size='micro'>No file written</Text>}
      {scopes.length > 0 && <WrittenSheet scopes={scopes} />}
      {scopes.map((scope) => {
        const report = api.session.gate[scope.target.scopeKey],
          issues = report?.checks.filter((c) => !c.ok) ?? [];
        const drafts =
          scope.manifest.autopilot?.assumptions.filter((a) => a.kind === 'automatic-draft') ?? [];
        return (
          <Panel key={scope.target.scopeKey} title={scope.filename}>
            <Text size='micro'>
              {report ? (report.passed ? 'Ready to download' : 'File blocked') : 'Checking file'}
            </Text>
            {issues.length > 0 && (
              <details>
                <summary>{issues.length} findings</summary>
                {issues.map((c, i) => (
                  <p key={i}>
                    {c.severity} · {c.id} · {c.note}
                  </p>
                ))}
              </details>
            )}
            {drafts.length > 0 && (
              <details>
                <summary>{drafts.length} automatic outlines</summary>
                {drafts.map((a, i) => (
                  <p key={i}>
                    {a.subject} · {a.answer}
                  </p>
                ))}
              </details>
            )}
          </Panel>
        );
      })}
      <Button variant='underline' size='xs' onClick={api.downloadReport}>
        download report
      </Button>
    </div>
  );
}
