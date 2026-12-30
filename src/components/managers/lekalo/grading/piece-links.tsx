import { useMemo, useState, useRef, useLayoutEffect } from 'react';
import { Button, EmptyCell, Select, ViewSwitch } from 'ui';
import { type Dependency } from './dependency-graph';
import { previewLink, type LinkAction } from './inheritance';
import { previewLayerGrades } from './linked-layer';
import { FacingEditor } from './facing-editor';
import { readPieceGrading, type PieceGrading, type GradeEditPreview } from './operations';
import { strip } from './panels';
import { pieceTitle } from './seam-board';

function tree(model: PieceGrading, display: PieceGrading['fixture']) {
  const { fixture, workspace } = model;
  const ids = fixture.pieces.map((p) => p.pieceId);
  const edges = workspace.grading?.dependencies ?? [];
  const rows = new Map(
    ids.map((id) => [id, { id, parents: new Set<string>(), notes: [] as string[] }]),
  );
  for (const p of workspace.pieces) {
    if (p.facing) {
      const owner = rows.get(p.id);
      owner?.parents.add(p.facing.pieceId);
      const records =
        workspace.grading?.sheets.find((s) => s.pieceId === p.id)?.rows.filter((r) => r.facing) ??
        [];
      owner?.notes.push(
        'FACING · ' + records.filter((r) => r.facing?.state === 'follow').length + ' LINKED',
      );
      if (records.some((r) => r.facing?.state === 'frozen'))
        owner?.notes.push(records.filter((r) => r.facing?.state === 'frozen').length + ' FROZEN');
    } else if (p.facingOf) {
      const owner = rows.get(p.id);
      owner?.parents.add(p.facingOf);
    }
    if (!p.layer) continue;
    const node = rows.get(p.id);
    node?.parents.add(p.layer.sourceId);
    node?.notes.push(p.layer.side.toUpperCase());
  }
  for (const mirror of workspace.symmetryLinks ?? []) {
    rows.get(mirror.b)?.parents.add(mirror.a);
    rows.get(mirror.b)?.notes.push('MIRROR');
  }
  for (const d of edges) rows.get(d.follow.pieceId)?.parents.add(d.lead.pieceId);
  const order: { id: string; depth: number; description: string }[] = [];
  const seen = new Set<string>();
  const name = (id: string) => pieceTitle(display, id);
  function add(id: string, depth: number) {
    const item = rows.get(id);
    if (!item || seen.has(id)) return;
    seen.add(id);
    const inbound = edges.filter((d) => d.follow.pieceId === id);
    const notes = [...item.notes];
    if (inbound.length) notes.push(inbound.length + ' LINKED');
    if (inbound.some((d) => d.local)) notes.push(inbound.filter((d) => d.local).length + ' LOCAL');
    const manual = workspace.pieces.find((piece) => piece.id === id)?.facingOf;
    if (manual) notes.push('Manual facing for ' + name(manual));
    const parents = [...item.parents].filter((parent) => parent !== manual);
    if (parents.length) notes.push('← ' + parents.map(name).join(' + '));
    order.push({ id, depth, description: notes.join(' · ') });
    for (const child of rows.values()) if (child.parents.has(id)) add(child.id, depth + 1);
  }
  for (const r of rows.values()) if (!r.parents.size) add(r.id, 0);
  ids.forEach((id) => add(id, 0));
  return order;
}

export function PieceLinks({
  model,
  display,
  point,
  size,
  enabled,
  onPiece,
  onPair,
  onBack,
  onPreview,
}: {
  model: PieceGrading;
  display: PieceGrading['fixture'];
  point: string;
  size: string;
  enabled: boolean;
  onPiece: (id: string) => void;
  onPair: (id: string, closeMenu?: boolean) => void;
  onBack: () => void;
  onPreview: (p: GradeEditPreview) => void;
}) {
  const { sheet, fixture, workspace } = model;
  const target = sheet.pieceId;
  const treeRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = treeRef.current;
    const active = root?.querySelector('[aria-pressed="true"]');
    if (root && active && root.scrollHeight > root.clientHeight) {
      const box = active.getBoundingClientRect();
      const frame = root.getBoundingClientRect();
      if (box.bottom > frame.bottom || box.top < frame.top)
        root.scrollTop += box.top - frame.top - (frame.height - box.height) / 2;
    }
  }, [target]);
  const rules = workspace.grading?.dependencies ?? [];
  const existing = rules.find(
    (d) => d.follow.pieceId === target && d.follow.point === point && d.follow.size === size,
  );
  const options = useMemo(() => tree(model, display), [model, display]);
  const sources = options.filter((p) => p.id !== target);
  const piece = workspace.pieces.find((p) => p.id === target);
  const layer = piece?.layer;
  const facing = piece?.facing;
  const manual = !!piece?.facingOf && !facing && model.rings.size === 1 && !existing;
  const name = (id: string) => pieceTitle(display, id);
  const [choice, choose] = useState(layer?.sourceId ?? piece?.facingOf ?? '');
  const source =
    existing?.lead.pieceId ?? sources.find((p) => p.id === choice)?.id ?? sources[0]?.id;
  const [anchor, setAnchor] = useState('');
  const [mapped, setMapped] = useState('');
  const [transform, setTransform] = useState<Dependency['transform']>('xy');
  const [scope, setScope] = useState<'size' | 'matched'>('size');
  const [mode, setMode] = useState<'follow' | 'keep'>('follow');
  const [error, setError] = useState('');
  const parent = useMemo(() => {
    try {
      return source ? readPieceGrading(fixture, workspace, source) : undefined;
    } catch {
      return undefined;
    }
  }, [source, workspace, fixture]);
  const physical = sheet.projectSize ?? sheet.base;
  const keys =
    parent?.sheet.anchors
      .filter((a) =>
        a.links.some((l) => l.size === (parent.sheet.projectSize ?? parent.sheet.base)),
      )
      .map((a) => a.id) ?? [];
  const lead =
    existing?.lead.point ??
    (keys.includes(anchor) ? anchor : keys.includes(point) ? point : keys[0]);
  const sizes = sheet.sizes.filter((s) => s !== physical && s !== sheet.base);
  const matched = sizes.filter(
    (s) =>
      s !== (parent?.sheet.projectSize ?? parent?.sheet.base) &&
      parent?.rings.get(s)?.bindings.has(lead) &&
      model.rings.get(s)?.bindings.has(point),
  );
  const rows = scope === 'size' ? [size] : matched;
  const sourceSizes =
    parent?.sheet.sizes.filter(
      (s) =>
        s !== (parent.sheet.projectSize ?? parent.sheet.base) &&
        parent.rings.get(s)?.bindings.has(lead),
    ) ?? [];
  const leadingSize = scope === 'size' && sourceSizes.includes(mapped) ? mapped : size;
  const ready =
    scope === 'size'
      ? sourceSizes.includes(leadingSize) && model.rings.get(size)?.bindings.has(point)
      : matched.includes(size);
  const fromSource = rules.filter((r) => r.lead.pieceId === source && r.follow.pieceId === target);
  const missing = sizes.filter((s) => !matched.includes(s));
  const protectedRows = rows.filter((s) => sheet.locked.includes(s));
  const valid =
    enabled && !!point && !sheet.constant && sizes.includes(size) && !sheet.locked.includes(size);
  const submit = (action: LinkAction, all = false) => {
    try {
      const assignments = all
        ? fromSource
        : existing
          ? [existing]
          : rows.map((s) => ({
              lead: { pieceId: source, point: lead, size: scope === 'size' ? leadingSize : s },
              follow: { pieceId: target, point, size: s },
              transform,
            }));
      onPreview(previewLink(model, action, assignments));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div
      className='grade-link-layout'
      data-manual-facing={manual || undefined}
      onChange={() => setError('')}
    >
      <div className='min-w-0'>
        {manual ? (
          <div className='flex flex-wrap items-center gap-2 p-2'>
            <Button type='button' variant='underline' size='xs' onClick={onBack}>
              ‹ LAYERS
            </Button>
            <strong>{name(target)}</strong>
            {source && (
              <div className='flex items-center gap-2 w-full'>
                <Select
                  native
                  className='min-w-0 flex-1'
                  aria-label='Show with'
                  value={source}
                  onChange={(e) => choose(e.target.value)}
                >
                  {sources.map((p) => (
                    <option key={p.id} value={p.id}>
                      {name(p.id)}
                    </option>
                  ))}
                </Select>
                <Button
                  type='button'
                  size='xs'
                  variant='secondary'
                  onClick={() => onPair(source, true)}
                >
                  SHOW PAIR
                </Button>
              </div>
            )}
          </div>
        ) : facing ? (
          <FacingEditor
            key={size}
            recipe={facing}
            model={model}
            size={size}
            enabled={enabled}
            onBack={onBack}
            onPair={onPair}
            onPreview={onPreview}
          />
        ) : (
          <>
            {layer && model.rings.size === 1 && (
              <div className={strip}>
                <Button
                  type='button'
                  size='xs'
                  variant='secondary'
                  disabled={!enabled}
                  onClick={() => {
                    try {
                      onPreview(previewLayerGrades(model));
                    } catch (e) {
                      setError(e instanceof Error ? e.message : String(e));
                    }
                  }}
                >
                  PREVIEW LAYER GRADES
                </Button>
                <span>
                  Copy cuts and link points from {name(layer.sourceId)} · no marks or seams
                </span>
              </div>
            )}
            <div className={strip}>
              <Button type='button' variant='underline' size='xs' onClick={onBack}>
                ‹ LAYERS
              </Button>
              <span>
                {name(target)} / {point || <EmptyCell />} / {size}
              </span>
              {existing ? (
                <span>
                  {existing.local ? 'LOCAL' : 'FOLLOWS'} {name(source)} / {lead} /{' '}
                  {existing.lead.size} · {existing.transform.toUpperCase()}
                  {existing.offset
                    ? ' · OFFSET ' +
                      existing.offset.x.toFixed(2) +
                      ', ' +
                      existing.offset.y.toFixed(2) +
                      ' mm'
                    : ''}
                </span>
              ) : (
                source && (
                  <>
                    <span>←</span>
                    <Select
                      native
                      className='w-auto max-w-36'
                      aria-label='Leading piece'
                      value={source}
                      onChange={(e) => {
                        choose(e.target.value);
                        setAnchor('');
                        setMapped('');
                      }}
                    >
                      {sources.map((p) => (
                        <option key={p.id} value={p.id}>
                          {name(p.id)}
                        </option>
                      ))}
                    </Select>
                    {lead ? (
                      <Select
                        native
                        className='w-auto max-w-36'
                        aria-label='Leading point'
                        value={lead}
                        onChange={(e) => {
                          setAnchor(e.target.value);
                          setMapped('');
                        }}
                      >
                        {keys.map((k) => (
                          <option key={k} value={k}>
                            {k}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <span>Match source points first</span>
                    )}
                    {scope === 'size' && sourceSizes.length > 0 && (
                      <Select
                        native
                        className='w-auto max-w-36'
                        aria-label='Leading size'
                        value={sourceSizes.includes(leadingSize) ? leadingSize : ''}
                        onChange={(e) => setMapped(e.target.value)}
                      >
                        {!sourceSizes.includes(size) && (
                          <option value='' disabled>
                            Choose size
                          </option>
                        )}
                        {sourceSizes.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </Select>
                    )}
                  </>
                )
              )}
              {source ? (
                <Button type='button' size='xs' variant='secondary' onClick={() => onPair(source)}>
                  ISOLATE PAIR
                </Button>
              ) : (
                <span>Add another piece to link grades</span>
              )}
            </div>
            {existing ? (
              <div className={strip}>
                <Button
                  type='button'
                  size='xs'
                  variant='secondary'
                  disabled={!valid}
                  onClick={() => submit(existing.local ? 'resume' : 'local')}
                >
                  {existing.local ? 'RESUME' : 'MAKE LOCAL'}
                </Button>
                <Button
                  type='button'
                  size='xs'
                  variant='underline'
                  disabled={!valid}
                  onClick={() => submit('unlink')}
                >
                  UNLINK
                </Button>
                {fromSource.length > 1 && (
                  <Button
                    type='button'
                    size='xs'
                    variant='underline'
                    disabled={!valid}
                    onClick={() => submit('unlink', true)}
                  >
                    UNLINK FROM SOURCE · {fromSource.length}
                  </Button>
                )}
              </div>
            ) : (
              lead && (
                <div className={strip}>
                  <Select
                    native
                    className='w-auto max-w-36'
                    aria-label='Inherit axes'
                    value={transform}
                    onChange={(e) => setTransform(e.target.value as Dependency['transform'])}
                  >
                    {(['xy', 'x', 'y', 'flip x', 'flip y'] as const).map((t) => (
                      <option key={t} value={t}>
                        {t.toUpperCase()}
                      </option>
                    ))}
                  </Select>
                  <ViewSwitch<'follow' | 'keep'>
                    label='Link behavior'
                    value={mode}
                    onChange={setMode}
                    options={[
                      { value: 'follow', label: 'MATCH' },
                      { value: 'keep', label: 'KEEP OFFSET' },
                    ]}
                  />
                  <ViewSwitch<'size' | 'matched'>
                    label='Link sizes'
                    value={scope}
                    onChange={setScope}
                    options={[
                      { value: 'size', label: 'ONLY ' + size },
                      { value: 'matched', label: 'MATCHED · ' + matched.length },
                    ]}
                  />
                  <Button
                    type='button'
                    size='xs'
                    disabled={!valid || !ready || protectedRows.length > 0}
                    onClick={() => submit(mode)}
                  >
                    PREVIEW LINK
                  </Button>
                </div>
              )
            )}
            {error ? (
              <div className='px-2 text-error' role='alert'>
                {error}
              </div>
            ) : !valid ? (
              <div className='px-2 text-labelColor'>
                {!enabled
                  ? 'Edit with points pickable and Stack reset to change links.'
                  : 'Select a matched point on an unlocked, non-base grade.'}
              </div>
            ) : !existing && lead ? (
              <div className='px-2 text-labelColor'>
                {!ready
                  ? 'Match the target on ' + size + ' and choose a source size.'
                  : (mode === 'keep' ? 'Keep current differences' : 'Match source increments') +
                    ' from working sizes · ' +
                    rows.join(', ')}
                {scope === 'matched' && missing.length > 0 && ' · Unmatched ' + missing.join(', ')}
                {protectedRows.length > 0 && ' · Locked ' + protectedRows.join(', ')}
              </div>
            ) : null}
          </>
        )}
      </div>
      <div
        ref={treeRef}
        className='grade-link-tree grid content-start px-2 py-1 min-w-0'
        aria-label='Piece tree'
      >
        {options.map((p) => (
          <div
            key={p.id}
            className='flex flex-wrap items-center gap-x-2 gap-y-1 py-1 border-t border-hairline'
            style={{ paddingInlineStart: Math.min(5, p.depth) + 'rem' }}
          >
            <Button
              size='xs'
              type='button'
              variant={p.id === target ? 'main' : 'secondary'}
              className='max-w-40 shrink-0 truncate whitespace-nowrap'
              title={name(p.id)}
              aria-pressed={p.id === target}
              onClick={() => onPiece(p.id)}
            >
              {p.depth ? '↳ ' : ''}
              {name(p.id).toUpperCase()}
            </Button>
            {p.description && (
              <span className='min-w-0 break-words text-labelColor'>{p.description}</span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
