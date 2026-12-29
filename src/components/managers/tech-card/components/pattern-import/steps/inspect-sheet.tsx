import { Button } from 'ui';
import { useMemo, useRef, useState } from 'react';
import { compose, invert } from 'lib/pattern-import/adapters/raster/affine';
import { applyAffine, unionBox } from 'lib/pattern-import/write/geom';
import type { Affine, BoxMm, PtMm, GateCheckId } from 'lib/pattern-import/types';
import { SheetViewport, SHEET_INK as ink, ptsAttr, vy, type ViewBox } from '../sheet-viewport';
import type { ImportSessionApi } from '../use-import-session';
import { NativeSelect } from '../ui-bits';
import type { ReadSheet } from './check';
import { sheetInk, sourceTransform } from './outline-canvas';
import { useOutlinePage } from './outline-page';

const descriptions: Partial<Record<GateCheckId, string>> = {
  'G3-coverage': 'Missing printed outline',
  'G4-hausdorff': 'Cut away from print',
  'G5-features': 'Shape or mark mismatch',
  'G15-derived': 'Reconstructed line',
  'G16-glyphs': 'Possible lettering',
  'G18-grain-source': 'Grainline near text',
  'G19-chrome': 'Registration mark',
  'G22-identity': 'Possible change of size line',
  'G24-one-piece': 'Unexpected area change',
};
const modes = ['Overlay', 'Original', 'Result', 'Grading', 'Notches', 'Auto repairs'] as const;
type Mode = (typeof modes)[number];
function sourceMatrix(t: Affine) {
  return `matrix(${t.a} ${-t.b} ${-t.c} ${t.d} ${t.e} ${-t.f})`;
}

// Only the tile at the view centre is rasterised. The sheet preview supplies the other tiles.
function Print({
  api,
  t,
  box,
  unit,
}: {
  api: ImportSessionApi;
  t: Affine;
  box: ViewBox;
  unit: number;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const sheet = api.session.sheet;
  const center = applyAffine(invert(t), { x: box.x + box.w / 2, y: vy(box.y + box.h / 2) });
  const { loaded, pose } = useOutlinePage(ref, sheet?.sheet.poses, center, api.outlinePage);
  const paths = sheetInk(sheet?.previewPaths);
  return (
    <svg
      ref={ref}
      x={box.x}
      y={box.y}
      width={box.w}
      height={box.h}
      viewBox={[box.x, box.y, box.w, box.h].join(' ')}
    >
      <path
        transform={sourceMatrix(t)}
        d={paths}
        fill='none'
        stroke={ink.source}
        strokeWidth={unit}
      />
      {loaded?.url && (
        <image
          href={loaded.url}
          transform={sourceTransform({ ...loaded.pose, toSheet: compose(t, loaded.pose.toSheet) })}
          width={loaded.pose.widthMm}
          height={loaded.pose.heightMm}
          preserveAspectRatio='none'
          style={{ filter: 'grayscale(1)' }}
        />
      )}
      <text
        x={box.x + 10 * unit}
        y={box.y + box.h - 12 * unit}
        fontSize={11 * unit}
        stroke='white'
        paintOrder='stroke'
        strokeWidth={4 * unit}
      >
        {loaded?.url
          ? `PDF p. ${loaded.pose.page + 1} · centre tile`
          : pose && !loaded
            ? 'Loading PDF…'
            : paths
              ? 'Sheet preview only'
              : 'Source unavailable'}
      </text>
    </svg>
  );
}

function around(p: PtMm): BoxMm {
  return { minX: p.x - 16, minY: p.y - 16, maxX: p.x + 16, maxY: p.y + 16 };
}
export function InspectSheet({
  api,
  sheets,
  initial,
  size,
}: {
  api: ImportSessionApi;
  sheets: ReadSheet[];
  initial: string;
  size: string;
}) {
  const { session } = api;
  const rows = useMemo(
    () =>
      sheets.flatMap((sheet) => {
        const scope = sheet.scope;
        const order = new Map(scope.manifest.sizes.map((s) => [s.token, s.rank]));
        return [...sheet.labels.keys()].flatMap((identity) => {
          const group = JSON.stringify([scope.target.scopeKey, identity]);
          const rings = sheet.figures.filter((f) => f.block.identity === identity);
          return [...new Set(rings.map((f) => f.block))]
            .map((block) => ({
              sheet,
              group,
              block,
              rings: rings.filter((f) => f.block === block),
              key: JSON.stringify([scope.target.scopeKey, block.block]),
              rank: order.get(block.sizeToken) ?? Infinity,
            }))
            .sort((a, b) => a.rank - b.rank);
        });
      }),
    [sheets],
  );
  const [key, pick] = useState(initial);
  const [mode, setMode] = useState<Mode>('Overlay');
  const [focus, setFocus] = useState<BoxMm | null>(null);
  const [reset, fit] = useState(0);
  const current =
    rows.find((r) => r.key === key) ?? rows.find((r) => r.block.sizeToken === size) ?? rows[0];
  const { block, sheet, group } = current;
  const family = rows.filter((r) => r.group === group);
  const index = family.indexOf(current);
  const neighbours = family.filter((_, i) => Math.abs(i - index) === 1);
  const { scope } = sheet;
  const report = session.gate?.[scope.target.scopeKey];
  const checks = report?.checks ?? [];
  const issues = checks.filter(
    (c) => !c.ok && c.blocks?.some((b) => b === block.block || b === block.identity),
  );
  const spots = checks.flatMap((c) =>
    [...(c.places ?? []), ...(c.noPrint ?? [])]
      .filter((p) => p.block === block.block)
      .map((p) => ({ ...p, id: c.id })),
  );
  const flagged = rows.filter((r) =>
    session.gate?.[r.sheet.scope.target.scopeKey]?.checks.some(
      (c) => !c.ok && c.blocks?.includes(r.block.block),
    ),
  );
  const t = scope.toWritten?.[block.block];
  const source = t && Math.abs(t.a * t.d - t.b * t.c) > 1e-15 && session.sheet ? t : null;
  const piece = session.semantics?.pieces.find((p) => p.identity === block.identity);
  const spec = piece?.sizes.find((s) => s.sizeToken === block.sizeToken);
  const candidate =
    spec &&
    session.pieces?.families
      .find((f) => f.seed === (spec.sourceSeed ?? piece?.seed))
      ?.candidates.find((c) => c.rank === spec.rank);
  const draft = candidate?.systemDraft;
  const repairs = source
    ? (candidate?.derived ?? [])
        .filter((e) => e.pts.length > 1)
        .map((e) => ({ label: e.kind, pts: e.pts.map((p) => applyAffine(source, p)) }))
    : [];
  const ring = candidate?.outer ?? [];
  const stretches =
    source && !candidate?.operatorCorner && !candidate?.adjacentGrade
      ? (draft?.stretches ?? []).flatMap((s) => {
          if (!ring[s.start] || !ring[s.end]) return [];
          const pts =
            s.end >= s.start
              ? ring.slice(s.start, s.end + 1)
              : ring.slice(s.start).concat(ring.slice(0, s.end + 1));
          return [{ label: s.method, pts: pts.map((p) => applyAffine(source, p)) }];
        })
      : [];
  const paths = [...repairs, ...stretches];
  const endpoints = report?.derived?.filter((e) => e.block === block.block) ?? [];
  const marks = (sheet.blocks.get(block.block) ?? []).filter(
    (e) =>
      e.layer === scope.manifest.layers.notch &&
      e.pts.length &&
      e.pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)),
  );
  const showPrint = mode !== 'Result' && mode !== 'Grading';
  const bounds = family.flatMap((r) => r.rings.map((f) => f.box)).reduce(unionBox);
  const choose = (value: string) => {
    pick(value);
    setFocus(null);
    fit((v) => v + 1);
  };
  return (
    <div
      className='import-check-body flex min-h-0 min-w-0 flex-1 flex-col md:flex-row'
      data-testid='inspect-sheet'
    >
      <div className='min-h-0 min-w-0 flex-1'>
        <SheetViewport bbox={bounds} focus={focus} fitRequest={reset}>
          {({ box, unit }) => (
            <>
              {showPrint && source && <Print api={api} t={source} box={box} unit={unit} />}
              {mode === 'Grading' &&
                neighbours.map((r) =>
                  r.rings.map((f, i) => (
                    <polygon
                      key={r.key + i}
                      points={f.points}
                      fill='none'
                      stroke={r.rank < current.rank ? ink.mut : ink.blue}
                      strokeDasharray={
                        r.rank < current.rank ? `${4 * unit} ${3 * unit}` : undefined
                      }
                      strokeWidth={unit * 1.3}
                    />
                  )),
                )}
              {mode !== 'Original' &&
                current.rings.map((f, i) => (
                  <polygon
                    key={i}
                    points={f.points}
                    fill='none'
                    stroke={ink.green}
                    strokeWidth={unit * 2}
                  />
                ))}
              {mode === 'Notches' &&
                marks.map((m, i) => (
                  <g key={i} fill='none' stroke={ink.blue} strokeWidth={2 * unit}>
                    <polyline points={ptsAttr(m.pts)} />
                    <circle cx={m.pts[0].x} cy={vy(m.pts[0].y)} r={5 * unit} />
                  </g>
                ))}
              {mode === 'Auto repairs' && (
                <>
                  {paths.map((p, i) => (
                    <polyline
                      key={i}
                      points={ptsAttr(p.pts)}
                      fill='none'
                      stroke={ink.blue}
                      strokeWidth={3 * unit}
                    />
                  ))}
                  {endpoints
                    .flatMap((e) => [e.a, e.b])
                    .map(([x, y], i) => (
                      <circle key={i} cx={x} cy={vy(y)} r={4 * unit} fill={ink.blue} />
                    ))}
                </>
              )}
              {mode !== 'Original' &&
                spots.map((p, i) => (
                  <circle
                    key={i}
                    cx={p.at[0]}
                    cy={vy(p.at[1])}
                    r={8 * unit}
                    fill='none'
                    stroke={ink.red}
                    strokeWidth={2 * unit}
                  />
                ))}
            </>
          )}
        </SheetViewport>
      </div>
      <aside
        className='max-h-[45%] shrink-0 overflow-y-auto border-hairline bg-bgColor text-textBaseSize md:max-h-none md:w-80 md:border-l'
        aria-label='Inspect cut'
      >
        <div className='grid gap-2 p-2'>
          <div className='flex items-center justify-between'>
            <strong>INSPECT</strong>
            <Button
              type='button'
              className='uppercase underline'
              onClick={() => choose(current.key)}
            >
              fit piece
            </Button>
          </div>
          <div
            className='grid gap-2'
            style={{ gridTemplateColumns: 'minmax(0, 1fr) min(35%, 7rem)' }}
          >
            <NativeSelect
              className='flex-1'
              aria-label='Piece'
              value={current.key}
              onChange={choose}
              options={[...new Set(rows.map((r) => r.group))].map((g) => {
                const list = rows.filter((r) => r.group === g);
                const row = list.find((r) => r.block.sizeToken === block.sizeToken) ?? list[0];
                return {
                  value: row.key,
                  label:
                    row.block.identity +
                    (sheets.length > 1 ? ' · ' + row.sheet.scope.filename : ''),
                };
              })}
            />
            <NativeSelect
              aria-label='Inspect size'
              value={current.key}
              onChange={choose}
              options={family.map((r) => ({ value: r.key, label: r.block.sizeToken }))}
            />
          </div>
          <div className='grid grid-cols-3 gap-1'>
            {modes.map((m) => (
              <Button
                type='button'
                key={m}
                aria-pressed={mode === m}
                className='min-h-8 border border-borderColor px-1 py-1 uppercase aria-pressed:border-textColor aria-pressed:bg-textColor aria-pressed:text-bgColor'
                onClick={() => setMode(m)}
              >
                {m === 'Auto repairs' ? 'repairs' : m}
              </Button>
            ))}
          </div>
          <p className='wrap-anywhere'>
            {block.block} · {Math.round(block.areaMm2 / 100)} cm²
          </p>
          {showPrint && !source && <p className='text-error'>No PDF match for this cut.</p>}
          {showPrint && source && (
            <p className='text-labelColor'>
              Grey · PDF source{piece?.unfoldedFold ? ' · printed half only' : ''}
            </p>
          )}
          {mode !== 'Original' && <p className='text-success'>Green · DXF cut {block.sizeToken}</p>}
          {mode === 'Grading' && (
            <>
              {neighbours.map((r) => (
                <p key={r.key}>
                  {r.rank < current.rank ? 'Dashed grey' : 'Blue'} · {r.block.sizeToken}
                </p>
              ))}
              {!neighbours.length && 'No adjacent cuts'}
            </>
          )}
          {mode === 'Notches' && (
            <>
              <p>Blue · {marks.length} DXF notch entities</p>
              {marks.map((m, i) => (
                <Button
                  type='button'
                  key={i}
                  className='text-left underline'
                  onClick={() => setFocus(around(m.pts[0]))}
                >
                  Notch {i + 1}
                </Button>
              ))}
            </>
          )}
          {mode === 'Auto repairs' && (
            <>
              <p>Draft method · {draft?.method ?? 'Not recorded'}</p>
              <p className='text-labelColor'>
                Blue lines show recorded repairs. Dots mark audited endpoints.
              </p>
              {paths.map((p, i) => (
                <Button
                  type='button'
                  key={i}
                  className='text-left underline'
                  onClick={() => setFocus(p.pts.map(around).reduce(unionBox))}
                >
                  {p.label} · {i + 1}
                </Button>
              ))}
              {endpoints.map((e, i) => (
                <Button
                  type='button'
                  key={i}
                  className='text-left underline'
                  onClick={() =>
                    setFocus(
                      unionBox(around({ x: e.a[0], y: e.a[1] }), around({ x: e.b[0], y: e.b[1] })),
                    )
                  }
                >
                  {e.kind} · {e.lengthMm} mm
                </Button>
              ))}
              {!paths.length && !endpoints.length && 'No repair locations recorded'}
            </>
          )}
        </div>
        <div className='border-t border-hairline p-2'>
          <strong>FINDINGS</strong>
          {!issues.length && !spots.length && (
            <p className='mt-2 text-labelColor'>
              {report ? 'No findings linked to this cut' : 'Check report unavailable'}
            </p>
          )}
          {spots.map((p, i) => (
            <Button
              type='button'
              key={i}
              className='block w-full border-b border-hairline py-2 text-left underline'
              onClick={() => {
                setMode('Overlay');
                setFocus(around({ x: p.at[0], y: p.at[1] }));
              }}
            >
              <span className='text-error'>{p.id}</span> · {p.what} {p.mm != null && `· ${p.mm} mm`}
            </Button>
          ))}
          {issues.map((c, i) => (
            <details key={c.id + i} className='mt-2 break-words'>
              <summary className='cursor-pointer'>
                {descriptions[c.id] ?? c.id} · {c.severity}
              </summary>
              {c.id === 'G24-one-piece' && (
                <Button
                  type='button'
                  className='block my-2 underline'
                  onClick={() => {
                    choose(current.key);
                    setMode('Grading');
                  }}
                >
                  Compare adjacent sizes
                </Button>
              )}
              {c.note}
            </details>
          ))}
        </div>
        {flagged.length > 0 && (
          <div className='border-t border-hairline p-2'>
            <label className='grid gap-2'>
              <strong>FLAGGED CUTS · {flagged.length}</strong>
              <NativeSelect
                aria-label='Flagged cuts'
                value={flagged.includes(current) ? current.key : ''}
                onChange={(v) => {
                  if (v) {
                    choose(v);
                    setMode('Overlay');
                  }
                }}
                options={[
                  { value: '', label: 'Jump to a cut', disabled: true },
                  ...flagged.map((r) => ({
                    value: r.key,
                    label: r.block.block + (sheets.length > 1 ? ' · ' + r.sheet.scope.name : ''),
                  })),
                ]}
              />
            </label>
          </div>
        )}
      </aside>
    </div>
  );
}
