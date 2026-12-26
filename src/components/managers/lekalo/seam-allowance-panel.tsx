import { useEffect, useRef, useState } from 'react';
import { CornerFoldReview } from './corner-fold-review';
import { Input, Select, Button, Close, Text } from 'ui';
import { CanvasBottomPanel, canvasPanelBodyClass, canvasPanelHeaderClass } from './canvas-bottom-panel';
import { FitPatternIcon } from './finishing-review';
import type { ShirtPoint } from './fixture';
import {
  allowanceCornerNames, allowanceCornerOptions, allowanceCornerSketch, edgeAllowanceWidth,
  type allowanceLayout, type AllowanceCorner, type AllowanceProfile,
} from './seam-allowance';

type Layout = ReturnType<typeof allowanceLayout>;
export type AllowanceScope = 'piece' | 'edge' | 'corner';
export type AllowancePick = { kind: 'edge'; key: number } | { kind: 'corner'; key: string };

export function AllowanceIcon() {
  return (
    <svg viewBox='0 0 20 20' width={18} height={18} fill='none' stroke='currentColor'
      strokeWidth={1.5} strokeLinecap='round' strokeLinejoin='round' aria-hidden>
      <path d='M3 17V5l3-2h11' />
      <path strokeDasharray='2 2.5' d='M7 17V9l2-2h8' />
    </svg>
  );
}

const controlClass = 'min-h-7 min-w-0 w-full border border-borderColor bg-bgColor px-1.5 text-textColor';

function WidthField({ label, mm, onWidth }: { label: string; mm: number; onWidth: (mm: number) => void }) {
  const [text, setText] = useState<string>();
  return (
    <label className='grid min-w-0 gap-1 text-micro'>
      {label} (mm)
      <Input className={controlClass + ' tabular-nums'} type='number' min={0} max={100} step='any' required
        value={text ?? mm}
        onBlur={(event) => {
          if (event.currentTarget.validity.valid) setText(undefined);
        }}
        onChange={(event) => {
          const field = event.currentTarget;
          setText(field.value);
          if (field.validity.valid) onWidth(field.valueAsNumber);
        }} />
    </label>
  );
}

export function ShirtSeamAllowancePanel({
  pieces, pieceId, layout, profile, scope, pick, imported, preview, error, blocker, dirty, saved, onPiece, onFit, onScope,
  height, onHeight, cutOutline, evaluateCut, onChange, onApply, onRestore, onClose,
}: {
  pieces: readonly { id: string; label: string; outline: readonly ShirtPoint[] }[];
  pieceId?: string;
  layout?: Layout;
  profile?: AllowanceProfile;
  scope: AllowanceScope;
  pick?: AllowancePick;
  imported?: boolean;
  preview?: boolean;
  error?: string;
  blocker?: string;
  dirty?: boolean;
  saved?: boolean;
  height: number;
  cutOutline?: readonly ShirtPoint[];
  evaluateCut?: (profile: AllowanceProfile) => readonly ShirtPoint[];
  onHeight: (height: number) => void;
  onPiece: (id: string) => void;
  onFit: () => void;
  onScope: (scope: AllowanceScope) => void;
  onChange: (profile: AllowanceProfile) => void;
  onApply: () => void;
  onRestore: () => void;
  onClose: () => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  const foldEntry = useRef<HTMLButtonElement>(null);
  const [checkingFold, setCheckingFold] = useState(false);

  useEffect(() => title.current?.focus({ preventScroll: true }), []);
  const edge = pick?.kind === 'edge' ? layout?.edges.find(({ index }) => index === pick.key) : undefined;
  const corner = pick?.kind === 'corner' ? layout?.corners.find(({ at }) => at === pick.key) : undefined;
  const cornerKind = profile?.corners.find(({ at }) => at === corner?.at)?.kind;
  const override = edge && profile?.edges.find(({ from, to }) => from === edge.from && to === edge.to);
  const cornerOptions = profile && corner && allowanceCornerOptions(
    edgeAllowanceWidth(profile, corner.before), edgeAllowanceWidth(profile, corner.after),
  );
  const editableCorners = layout?.corners.filter(({ editable }) => editable) ?? [];
  const selectedCornerIndex = editableCorners.findIndex(({ at }) => at === corner?.at);
  const buttonSize = 'min-h-7 normal-case!';
  function cornerProfile(kind?: AllowanceCorner) {
    if (!profile || !corner || kind === cornerKind || (kind && !cornerOptions?.includes(kind))) return;
    const corners = profile.corners.filter(({ at }) => at !== corner.at);
    return { ...profile, corners: kind ? [...corners, { at: corner.at, kind }] : corners };
  }

  function setCorner(kind?: AllowanceCorner) {
    const next = cornerProfile(kind);
    if (next) onChange(next);
  }
  function backToCorner() {
    setCheckingFold(false);
    requestAnimationFrame(() => foldEntry.current?.focus({ preventScroll: true }));
  }

  if (checkingFold && scope === 'corner' && layout && corner && profile && !blocker)
    return <CornerFoldReview key={pieceId + ':' + corner.at} layout={layout} corner={corner}
      index={selectedCornerIndex + 1} profile={profile} cut={cutOutline} error={error} dirty={dirty}
      rebuildingImportedCut={Boolean(imported && !saved)}
      canApply={Boolean(dirty && preview)}
      evaluateMatch={evaluateCut && ((first) => {
        const proposed = cornerProfile(first === 'before' ? 'foldback-before' : 'foldback-after');
        return proposed && { profile: proposed, cut: evaluateCut(proposed) };
      })}
      onMatch={onChange} onApply={onApply} onBack={backToCorner} onClose={onClose} />;

  return (
    <CanvasBottomPanel id='lekalo-seam-allowance' label='Seam allowance' resizeLabel='Seam allowance panel height'
      height={height} onHeight={onHeight} onClose={onClose} className='@container/allowance'>
      <form aria-label='Seam allowance' className='flex min-h-0 flex-1 flex-col'
        onSubmit={(event) => { event.preventDefault(); if (dirty && preview && !blocker) onApply(); }}>
        <header className={canvasPanelHeaderClass}>
          <h2 tabIndex={-1} ref={title} className='text-small font-semibold focus:outline-none'>Seam allowance</h2>
          <div className='ml-auto flex items-center gap-2'>
            {corner && !blocker && <Button ref={foldEntry} type='button' size='xs' variant='secondary'
              className='min-h-8 normal-case!' onClick={() => setCheckingFold(true)}>Check fold</Button>}
            <Close type='button' aria-label='Close seam allowance' onClick={onClose} />
          </div>
        </header>
          {pieceId && (
            <div className='flex shrink-0 items-end gap-2 px-4 pt-2'>
              <label className='grid min-w-0 flex-1 gap-1 text-micro'>
                Pattern piece
                <Select native className={controlClass} value={pieceId} disabled={dirty}
                  title={dirty ? 'Apply or cancel changes before choosing another piece' : undefined}
                  onChange={(event) => onPiece(event.currentTarget.value)}>
                  <option value=''>Select a piece</option>
                  {pieces.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
                </Select>
              </label>
              <Button type='button' size='xs' variant='secondary' aria-label='Fit piece' title='Fit piece'
                className='grid! size-7 shrink-0 place-items-center p-0!' onClick={onFit}><FitPatternIcon /></Button>
            </div>
          )}
          {layout && profile && !blocker && (
            <div className='mx-4 mt-2 grid shrink-0 grid-cols-3 gap-px border border-borderColor bg-borderColor' role='group' aria-label='Apply allowance to'>
              {([
                ['piece', 'Whole piece'],
                ['edge', 'Edges'],
                ['corner', 'Corners'],
              ] as const).map(([key, name]) =>
                <Button key={key} type='button' size='xs' variant='simpleReverse'
                  aria-pressed={scope === key} className={buttonSize + ' px-1! aria-pressed:bg-textColor! aria-pressed:text-bgColor!'}
                  onClick={() => onScope(key)}>{name}</Button>)}
            </div>
          )}
        <div className={canvasPanelBodyClass + ' space-y-3'}>
          {!pieceId && (
            <section aria-label='Choose a pattern piece' className='grid gap-2'>
              <p className='text-micro text-labelColor'>Choose a piece here or click it on the pattern.</p>
              <ul className='grid gap-1.5 @min-[25rem]/allowance:grid-cols-2'>
                {pieces.map(({ id, label, outline }) => (
                  <li key={id}>
                    <Button type='button' size='xs' variant='secondary' onClick={() => onPiece(id)}
                      className='flex! min-h-9 w-full items-center gap-2 px-2 text-left normal-case!'>
                      <AllowancePieceOutline outline={outline} />
                      <span className='min-w-0 break-words'>{label}</span>
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {blocker && <Text component='p' role='status' size='micro'>{blocker}</Text>}
          {layout && profile && !blocker && <>
            {scope === 'piece' ? (
              <div className='grid gap-1.5'>
                <WidthField key={'default:' + (pieceId ?? '')} label='Default width' mm={profile.defaultMm}
                  onWidth={(defaultMm) => { if (defaultMm !== profile.defaultMm) onChange({ ...profile, defaultMm }); }} />
                <p className='text-micro text-labelColor'>Applies to edges that use the default width.</p>
              </div>
            ) : (
              <section aria-label={scope === 'edge' ? 'Edit edge allowance' : 'Edit allowance corner'}
                className='grid gap-3'>
                <div className='flex flex-wrap items-center justify-between gap-1'>
                  <p className='text-micro' role='status'>
                    {edge ? edge.closed ? 'Perimeter' : 'Edge ' + (edge.index + 1)
                      : corner ? 'Corner ' + (selectedCornerIndex + 1)
                        : scope === 'edge' ? 'Click a highlighted edge on the pattern.'
                          : editableCorners.length ? 'Click a corner marker on the pattern.' : 'This piece has no editable corners.'}
                  </p>
                </div>
                  {edge && (edge.onFold
                    ? <p className='text-micro text-labelColor'>Cut on fold · 0 mm</p>
                    : <div className='flex items-end gap-2'>
                        <div className='min-w-0 flex-1'>
                          <WidthField key={pieceId + ':' + edge.index} label='Edge width' mm={edgeAllowanceWidth(profile, edge)}
                            onWidth={(mm) => {
                              if (mm === edgeAllowanceWidth(profile, edge)) return;
                              const edges = profile.edges.filter((item) => item !== override);
                              onChange({ ...profile, edges: [...edges, { from: edge.from, to: edge.to, mm }] });
                            }} />
                        </div>
                        <Button type='button' size='xs' variant='secondary' className={buttonSize + ' shrink-0'}
                          disabled={!override} onClick={() => onChange({ ...profile, edges: profile.edges.filter((item) => item !== override) })}>
                          Use default
                        </Button>
                      </div>)}
                  {corner && <div className='grid gap-1.5 text-micro'>
                    <p className='text-labelColor'>Corner shape</p>
                    <div role='group' aria-label='Corner shape' className='grid grid-cols-2 gap-1.5 pb-2 @min-[28rem]/allowance:grid-cols-3 @min-[43rem]/allowance:grid-cols-4'>
                      {[
                        undefined,
                        ...(cornerKind && !cornerOptions?.includes(cornerKind) ? [cornerKind] : []),
                        ...(cornerOptions ?? []),
                      ].map((kind) => {
                        const sketch = allowanceCornerSketch(layout, corner, profile, kind);
                        const name = kind === 'foldback-before' ? 'Fold back edge ' + (corner.before.index + 1)
                          : kind === 'foldback-after' ? 'Fold back edge ' + (corner.after.index + 1)
                            : kind ? allowanceCornerNames[kind] : 'Automatic';
                        const active = cornerKind === kind;
                        return <Button key={kind ?? 'automatic'} type='button' size='xs'
                          variant='secondary' aria-pressed={active}
                          disabled={Boolean(kind && (!sketch || !cornerOptions?.includes(kind)))}
                          className='grid! min-h-15 min-w-0 content-center justify-items-center gap-1 px-1 py-1.5 text-center whitespace-normal normal-case! aria-pressed:border-textColor! aria-pressed:bg-textColor! aria-pressed:text-bgColor!'
                          onClick={() => setCorner(kind)}>
                          {sketch && <CornerShapeSketch {...sketch} />}
                          <span>{name}</span>
                        </Button>;
                      })}
                    </div>
                    {!cornerOptions?.length && <p className='text-labelColor'>Both edges need an allowance to change this corner.</p>}
                  </div>}
              </section>
            )}
            <div aria-label='Canvas legend' className='flex flex-wrap gap-x-3 gap-y-1 border-t border-hairline pt-2 text-micro text-labelColor'>
              <span className='flex items-center gap-1.5'><i className='w-4 border-t border-dashed border-current' aria-hidden />Stitch line</span>
              <span className='flex items-center gap-1.5'><i className='w-4 border-t border-textColor' aria-hidden />{preview ? 'Cut preview' : 'Cut line'}</span>
              {scope === 'edge' && layout.edges.some(({ onFold }) => onFold) && <span>Fold edges use 0 mm</span>}
            </div>
            {imported && scope === 'piece' && <Text component='p' size='micro' className='text-labelColor'>
              Widths estimated from the imported cut line.
            </Text>}
          </>}
          {error && <Text component='p' role='alert' size='micro' className='text-highlightColor'>{error}</Text>}
        </div>
        {pieceId && (!blocker || saved) && (
          <footer className='flex shrink-0 flex-wrap items-center gap-2 border-t border-hairline px-4 py-2'>
            {!blocker && <Button type='submit' size='xs' variant='main' disabled={!dirty || !preview}
              className='min-h-7 normal-case!'>Apply allowance</Button>}
            {dirty && <Button type='button' size='xs' variant='secondary' className='min-h-7 normal-case!' onClick={onClose}>Cancel</Button>}
            {saved && !dirty && <Button type='button' size='xs' variant='underline'
              className='min-h-7 normal-case!' onClick={onRestore}>Restore original</Button>}
          </footer>
        )}
      </form>
    </CanvasBottomPanel>
  );
}

function outlineBox(outline: readonly ShirtPoint[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const { x, y } of outline) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, -y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, -y);
  }
  return { minX, minY, width: maxX - minX, height: maxY - minY };
}

const patternPoints = (outline: readonly ShirtPoint[]) => outline.map(({ x, y }) => x + ',' + -y).join(' ');

function AllowancePieceOutline({ outline }: { outline: readonly ShirtPoint[] }) {
  if (!outline.length) return null;
  const { minX, minY, width, height } = outlineBox(outline);
  const pad = 0.1 * Math.max(width, height, 1);
  return (
    <svg viewBox={[minX - pad, minY - pad, width + 2 * pad, height + 2 * pad].join(' ')}
      className='h-6 w-8 shrink-0' aria-hidden>
      <polygon points={patternPoints(outline)} fill='none'
        stroke='currentColor' strokeWidth={1} vectorEffect='non-scaling-stroke' />
    </svg>
  );
}

function CornerShapeSketch({ stitch, cut }: { stitch: readonly ShirtPoint[]; cut: readonly ShirtPoint[] }) {
  const { minX, minY, width, height } = outlineBox([...stitch, ...cut]);
  const pad = 0.08 * Math.max(width, height, 1);
  return (
    <svg viewBox={[minX - pad, minY - pad, width + 2 * pad, height + 2 * pad].join(' ')}
      className='h-7 w-11' aria-hidden fill='none' stroke='currentColor' strokeLinejoin='round'>
      <polyline points={patternPoints(stitch)} strokeWidth={1} strokeDasharray='2 2' vectorEffect='non-scaling-stroke' />
      <polyline points={patternPoints(cut)} strokeWidth={1.4} vectorEffect='non-scaling-stroke' />
    </svg>
  );
}
