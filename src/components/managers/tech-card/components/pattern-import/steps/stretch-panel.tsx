// The stretch tool (C, owner 7 Dec 2026, pieces-draw-stretch-mockup.html): the panel a «left» card shows
// while the operator builds a size from its found strokes (lib/pattern-import/pieces/stretch). The
// program joins the blanks of the size's own dash itself (blue on the sheet); what is left are the
// gaps. For each gap the sources come in the owner's order: a printed line first (the program's one
// candidate, or a line the operator clicks), then a straight / hand-drawn line, and last the shape
// of another size — a quick way to recreate a size with no line of its own. Nothing is taken
// silently: every edit here is a press of the operator. Display only; the worker lays the edits.
import { Button, GroupLabel, Text } from 'ui';
import type { PieceEdit, PtMm } from 'lib/pattern-import/types';
import {
  handStretch,
  lineDefects,
  sizeShapeStretch,
  strokeOutEdit,
  type FoundLine,
  type StretchGap,
} from 'lib/pattern-import/pieces/stretch';
import { plural } from '../stages';

const m = (mm: number) => (mm >= 1000 ? `${(mm / 1000).toFixed(1)} m` : `${Math.round(mm)} mm`);
const len = (l: readonly PtMm[]) =>
  l.slice(1).reduce((a, p, i) => a + Math.hypot(p.x - l[i].x, p.y - l[i].y), 0);

/** Used here only to word the «outline of size M» measure (one constant: pieces/operator-cut). */
import { CUT_TOLERANCE_MM } from 'lib/pattern-import/pieces/operator-cut';
export { CUT_TOLERANCE_MM };

/** 'out': «remove a stroke from the line» — the next click on the sheet names the stroke. */
export type StretchMode = 'gap' | 'print' | 'hand' | 'shape' | 'out';
export type StretchPanel = {
  kind: 'stretch';
  key: string;
  /** The gap open in the panel (index in the found line), or null: the overview. */
  gap: number | null;
  mode: StretchMode;
  /** Hand mode: the operator's points between the two ends. */
  via: PtMm[];
  /** Print mode: the clicked line between the ends, or why it was refused. */
  clicked?: { pts?: PtMm[]; error?: string; chain?: number };
};

export function stretchEdit(
  line: FoundLine,
  gap: Pick<StretchGap, 'from' | 'to'>,
  pts: PtMm[],
  source: Extract<PieceEdit, { kind: 'stretch' }>['source'],
  by: 'operator' | 'program',
  extra: { chain?: number; ofRank?: number; of?: string[] } = {},
): PieceEdit {
  return {
    kind: 'stretch',
    seed: line.seed,
    rank: line.rank,
    key: line.key,
    from: gap.from,
    to: gap.to,
    pts,
    source,
    by,
    ...(extra.chain != null ? { chain: extra.chain } : {}),
    ...(extra.of?.length ? { of: extra.of } : {}),
    ...(extra.ofRank != null ? { ofRank: extra.ofRank } : {}),
  };
}

const SOURCE_WORD: Record<Extract<PieceEdit, { kind: 'stretch' }>['source'], string> = {
  print: 'along a printed line',
  straight: 'a straight line',
  hand: 'drawn by hand',
  size: 'in the shape of another size',
};

/**
 * Whose print a path of several chains runs along (6f, 7 Dec): «the print of sizes 80, 88 and the
 * common line». Undefined for one chain (the words stay «along a printed line»).
 */
export function printOf(of: readonly string[] | undefined): string | undefined {
  if (!of?.length) return undefined;
  const sizes = of.filter((w) => w !== 'common');
  const parts = [
    ...(sizes.length ? [`${sizes.length > 1 ? 'sizes' : 'size'} ${sizes.join(', ')}`] : []),
    ...(of.includes('common') ? ['the common line'] : []),
  ];
  return `the print of ${parts.join(' and ')}`;
}
const sourceWords = (e: { source: keyof typeof SOURCE_WORD; of?: string[] }) => {
  const of = printOf(e.of);
  return e.source === 'print' && of ? `along ${of}` : SOURCE_WORD[e.source];
};

/**
 * The edits «accept all found» makes: the line itself, then every open gap the program proposes —
 * not one on another size's print (`foreign`, 6f 7 Dec): that is the operator's own click only.
 */
export function acceptAllEdits(line: FoundLine): PieceEdit[] {
  const out: PieceEdit[] = line.accepted
    ? []
    : [{ kind: 'found-line', seed: line.seed, rank: line.rank, key: line.key }];
  for (const g of line.gaps)
    if (!g.closed && g.proposal && !g.proposal.foreign)
      out.push(
        stretchEdit(line, g, g.proposal.pts, g.proposal.source, 'program', {
          chain: g.proposal.chain,
          of: g.proposal.of,
        }),
      );
  return out;
}

export function StretchChoice({
  size,
  line,
  panel,
  labelOf,
  busy,
  onPanel,
  onEdit,
  onShowGap,
  onShowAt,
  onFollow,
  onCancel,
}: {
  size: string;
  line: FoundLine;
  panel: StretchPanel;
  labelOf: (rank: number) => string;
  busy: boolean;
  onPanel: (p: StretchPanel) => void;
  onEdit: (e: PieceEdit | PieceEdit[]) => void;
  /** Centre the sheet on a gap. */
  onShowGap: (g: StretchGap) => void;
  /** Centre the sheet on a point (a place the closed line is no ring). */
  onShowAt: (at: PtMm) => void;
  /** «Follow this line» for the size: the existing tool, a line clicked becomes the size's. */
  onFollow: () => void;
  onCancel: () => void;
}) {
  const open = line.gaps.filter((g) => !g.closed);
  const proposed = open.filter((g) => g.proposal && !g.proposal.foreign);
  const yours = yourGaps(line);
  const tmpl = line.template.rank != null ? labelOf(line.template.rank) : null;
  const gap = panel.gap != null ? line.gaps.find((g) => g.i === panel.gap) : undefined;
  // b9, 7 Dec (palto 22/72): every gap closed and still no outline — say where and why
  const defects = line.accepted && !open.length ? lineDefects(line) : [];
  const turns = defects.filter((d) => d.kind !== 'crosses').length;
  const crosses = defects.length - turns;
  const set = (p: Partial<StretchPanel>) => onPanel({ ...panel, ...p });
  const toGap = (g: StretchGap) => {
    onShowGap(g);
    onPanel({ ...panel, gap: g.i, mode: 'gap', via: [], clicked: undefined });
  };

  if (!gap)
    return (
      <span className='flex flex-col gap-1' data-testid='stretch-panel'>
        <GroupLabel>{`size ${size} from its found strokes`}</GroupLabel>
        <Text size='micro' component='p' data-testid='stretch-gaps'>
          {open.length
            ? [
                `${m(line.lineMm)} found`,
                proposed.length ? `${plural(proposed.length, 'gap')} the program can close` : '',
                yours.length ? `${yours.length} for you` : '',
              ]
                .filter(Boolean)
                .join(' · ')
            : defects.length
              ? `No gap left, and still no outline: the line ${[
                  turns ? `turns back on itself at ${plural(turns, 'place')}` : '',
                  crosses ? `crosses itself at ${plural(crosses, 'place')}` : '',
                ]
                  .filter(Boolean)
                  .join(' and ')}. Close each another way, or undo the stretch that made it.`
              : 'No gap left.'}
        </Text>
        {defects.length > 0 && (
          <span className='flex flex-col gap-0.5' data-testid='stretch-defects'>
            {defects.map((d, k) => (
              <span key={k} className='flex flex-wrap items-center gap-2'>
                <Text size='micro' component='span'>
                  {`${k + 1} · ${d.kind === 'crosses' ? 'crosses itself' : 'turns back'} · ${
                    d.part.gap != null
                      ? `on gap ${d.part.gap + 1} (${sourceWords(line.gaps[d.part.gap].closed!)})`
                      : 'on the found strokes'
                  }`}
                </Text>
                <Button
                  variant='underline'
                  size='xs'
                  data-testid={`stretch-defect-${k + 1}`}
                  onClick={() =>
                    d.part.gap != null ? toGap(line.gaps[d.part.gap]) : onShowAt(d.at)
                  }
                >
                  {d.part.gap != null ? 'open the gap' : 'show'}
                </Button>
                {d.part.gap == null && (
                  <Button
                    variant='underline'
                    size='xs'
                    disabled={busy}
                    data-testid={`stretch-defect-out-${k + 1}`}
                    onClick={() => {
                      onShowAt(d.at);
                      set({ mode: 'out', clicked: undefined });
                    }}
                  >
                    remove a stroke here
                  </Button>
                )}
              </span>
            ))}
          </span>
        )}
        {(!line.accepted || proposed.length > 0) && (
          <Button
            variant='main'
            size='sm'
            disabled={busy}
            data-testid='stretch-accept-all'
            onClick={() => onEdit(acceptAllEdits(line))}
          >
            {line.accepted
              ? `Accept all found for size ${size} (${proposed.length})`
              : `Accept the found line${proposed.length ? ` and ${plural(proposed.length, 'proposed stretch', 'proposed stretches')}` : ''}`}
          </Button>
        )}
        {panel.mode === 'out' ? (
          <span className='flex flex-col gap-1' data-testid='stretch-out-pick'>
            <Text size='micro' component='p'>
              Click the stroke to take out — a tick or a mark across the line.
            </Text>
            {panel.clicked?.error && (
              <Text size='micro' component='p' data-testid='stretch-out-refused'>
                {panel.clicked.error}
              </Text>
            )}
            <Button
              variant='underline'
              size='xs'
              data-testid='stretch-out-cancel'
              onClick={() => set({ mode: 'gap', clicked: undefined })}
            >
              Cancel
            </Button>
          </span>
        ) : (
          <Button
            variant='underline'
            size='xs'
            disabled={busy || line.strokes.length < 2}
            data-testid='stretch-out'
            onClick={() => set({ mode: 'out', clicked: undefined })}
          >
            Remove a stroke from the line
          </Button>
        )}
        {line.out.length > 0 && (
          <span className='flex flex-col gap-0.5' data-testid='stretch-out-list'>
            <Text size='micro' component='p'>
              {`${plural(line.out.length, 'stroke')} taken out`}
            </Text>
            {line.out.map((o, k) => (
              <span key={o.key} className='flex flex-wrap items-center gap-2'>
                <Text
                  size='micro'
                  component='span'
                >{`${k + 1} · ${m(len(o.pts))}${o.fromGrade ? ' · crosses inside both neighbouring sizes' : ''}`}</Text>
                <Button variant='underline' size='xs' onClick={() => onShowAt(o.pts[0])}>
                  show
                </Button>
                <Button
                  variant='underline'
                  size='xs'
                  disabled={busy}
                  data-testid={`stretch-out-undo-${k + 1}`}
                  onClick={() => onEdit(strokeOutEdit(line, o.key, true))}
                >
                  put it back
                </Button>
              </span>
            ))}
          </span>
        )}
        {yours.length > 0 && <GroupLabel>gaps left to you</GroupLabel>}
        <span className='flex flex-col gap-0.5' data-testid='stretch-gap-list'>
          {yours.map((g, k) => (
            <Button
              key={g.i}
              variant='underline'
              size='xs'
              className='justify-start !text-left normal-case'
              data-testid={`stretch-gap-${g.i + 1}`}
              onClick={() => toGap(g)}
            >
              {`gap ${k + 1} of ${yours.length} · ${m(g.mm)} · ${gapWhy(g)}`}
            </Button>
          ))}
          {line.gaps
            .filter((g) => g.closed)
            .map((g) => (
              <Button
                key={g.i}
                variant='underline'
                size='xs'
                className='justify-start !text-left normal-case text-labelColor'
                data-testid={`stretch-gap-${g.i + 1}`}
                onClick={() => toGap(g)}
              >
                {`closed · ${m(g.mm)} · ${sourceWords(g.closed!)}${g.closed!.by === 'system' ? ' (automatic)' : g.closed!.by === 'program' ? ' (proposed)' : ''} ✓`}
              </Button>
            ))}
        </span>
        <Button variant='underline' size='sm' data-testid='stretch-cancel' onClick={onCancel}>
          Close
        </Button>
      </span>
    );

  // the next gap left to the operator after this one, round the line
  const gradeSizes = gap.grade?.from.map(labelOf);
  const shapeSource = gradeSizes ? `sizes ${gradeSizes.join(' and ')}` : `size ${tmpl}`;
  const nextGap = yours.find((g) => g.i > gap.i) ?? yours.find((g) => g !== gap);
  const preview = (pts: PtMm[] | undefined) =>
    pts ? `length ${m(len(pts))}, ends ${m(gap.mm)} apart` : '';
  return (
    <span className='flex flex-col gap-1' data-testid='stretch-gap-panel'>
      <GroupLabel>
        {yours.includes(gap)
          ? `gap ${yours.indexOf(gap) + 1} of ${yours.length} · ${m(gap.mm)} · ${gapWhy(gap)}`
          : `gap · ${m(gap.mm)}`}
      </GroupLabel>
      {gap.closed ? (
        <>
          <Text size='micro' component='p' data-testid='stretch-gap-done'>
            {`Closed ${sourceWords(gap.closed)}${
              gap.closed.by === 'system'
                ? ', verified against its printed marks'
                : gap.closed.by === 'program'
                  ? ', proposed by the program, accepted by you'
                  : ', drawn by you'
            } — ${m(len(gap.closed.pts))}.`}
          </Text>
          <Button
            variant='secondary'
            size='sm'
            disabled={busy}
            data-testid='stretch-gap-undo'
            onClick={() => {
              const c = gap.closed!;
              onEdit({ ...c, by: c.by === 'system' ? 'operator' : c.by, undo: true });
            }}
          >
            Undo this stretch
          </Button>
        </>
      ) : panel.mode === 'print' ? (
        <>
          <Text size='micro' component='p'>
            Click the line between the two ends.
          </Text>
          {panel.clicked?.error && (
            <Text size='micro' component='p' data-testid='stretch-print-refused'>
              {panel.clicked.error}
            </Text>
          )}
          {panel.clicked?.pts && (
            <>
              <Text size='micro' component='p' data-testid='stretch-print-ok'>
                {preview(panel.clicked.pts)}
              </Text>
              <Button
                variant='main'
                size='sm'
                disabled={busy}
                data-testid='stretch-use-print'
                onClick={() =>
                  onEdit(
                    stretchEdit(line, gap, panel.clicked!.pts!, 'print', 'operator', {
                      chain: panel.clicked!.chain,
                    }),
                  )
                }
              >
                Use this line
              </Button>
            </>
          )}
        </>
      ) : panel.mode === 'hand' ? (
        <>
          <Text size='micro' component='p'>
            {`Click points between the ends · ${plural(panel.via.length, 'point')}`}
          </Text>
          <Button
            variant='main'
            size='sm'
            disabled={busy}
            data-testid='stretch-use-hand'
            onClick={() =>
              onEdit(stretchEdit(line, gap, handPts(gap, panel.via), 'hand', 'operator'))
            }
          >
            Use this line
          </Button>
          {panel.via.length > 0 && (
            <Button
              variant='underline'
              size='sm'
              onClick={() => set({ via: panel.via.slice(0, -1) })}
            >
              Remove the last point
            </Button>
          )}
        </>
      ) : panel.mode === 'shape' ? (
        <>
          <Text size='micro' component='p'>
            {`Shape from ${shapeSource} between the printed ends.`}
          </Text>
          <Button
            variant='main'
            size='sm'
            disabled={busy}
            data-testid='stretch-use-shape'
            onClick={() =>
              onEdit(
                stretchEdit(line, gap, shapePts(line, gap), 'size', 'operator', {
                  ...(gradeSizes
                    ? { of: gradeSizes }
                    : { ofRank: line.template.rank ?? undefined }),
                }),
              )
            }
          >
            {`Use the shape from ${shapeSource}`}
          </Button>
        </>
      ) : (
        <>
          {gap.proposal ? (
            <>
              <Text size='micro' component='p' data-testid='stretch-proposal'>
                {gap.proposal.foreign
                  ? foreignWords(gap.proposal.pts, gap.proposal.foreign)
                  : gap.proposal.source === 'print'
                    ? `A printed line runs between the ends (dashed blue)${
                        printOf(gap.proposal.of) ? `, along ${printOf(gap.proposal.of)}` : ''
                      }.`
                    : 'A straight line (dashed blue).'}
              </Text>
              <Button
                variant='main'
                size='sm'
                disabled={busy}
                data-testid='stretch-accept'
                onClick={() =>
                  onEdit([
                    ...(line.accepted
                      ? []
                      : [
                          {
                            kind: 'found-line' as const,
                            seed: line.seed,
                            rank: line.rank,
                            key: line.key,
                          },
                        ]),
                    stretchEdit(line, gap, gap.proposal!.pts, gap.proposal!.source, 'program', {
                      chain: gap.proposal!.chain,
                      of: gap.proposal!.of,
                    }),
                  ])
                }
              >
                Accept
              </Button>
            </>
          ) : (
            <Text size='micro' component='p' data-testid='stretch-yours'>
              {gap.bends
                ? 'A corner or a curve: draw it.'
                : gap.printed > 1
                  ? `${gap.printed} printed lines here: click the right one.`
                  : 'No stroke here: draw it.'}
            </Text>
          )}
          <Button
            variant='secondary'
            size='sm'
            disabled={busy}
            data-testid='stretch-mode-print'
            onClick={() => set({ mode: 'print', clicked: undefined })}
          >
            Follow a printed line I click
          </Button>
          <Button
            variant='secondary'
            size='sm'
            disabled={busy}
            data-testid='stretch-straight'
            onClick={() =>
              onEdit(stretchEdit(line, gap, [gap.from, gap.to], 'straight', 'operator'))
            }
          >
            A straight line
          </Button>
          <Button
            variant='secondary'
            size='sm'
            disabled={busy}
            data-testid='stretch-mode-hand'
            onClick={() => set({ mode: 'hand', via: [] })}
          >
            Draw it by hand, point by point
          </Button>
          {tmpl && (
            <Button
              variant='underline'
              size='sm'
              disabled={busy}
              data-testid='stretch-mode-shape'
              onClick={() => set({ mode: 'shape' })}
            >
              {`Recreate in the shape from ${shapeSource}`}
            </Button>
          )}
          <Button variant='underline' size='sm' disabled={busy} onClick={onFollow}>
            {`Follow this line: name a whole line size ${size}`}
          </Button>
        </>
      )}
      {panel.mode !== 'gap' && !gap.closed && (
        <Button
          variant='underline'
          size='sm'
          onClick={() => set({ mode: 'gap', via: [], clicked: undefined })}
        >
          Back to the gap
        </Button>
      )}
      {nextGap && (
        <Button
          variant='secondary'
          size='sm'
          data-testid='stretch-next-gap'
          onClick={() => toGap(nextGap)}
        >
          {`Next gap (${yours.indexOf(nextGap) + 1} of ${yours.length})`}
        </Button>
      )}
      <Button
        variant='underline'
        size='sm'
        data-testid='stretch-back'
        onClick={() => onPanel({ ...panel, gap: null, mode: 'gap', via: [], clicked: undefined })}
      >
        All gaps
      </Button>
    </span>
  );
}

/**
 * The gaps left to the operator (owner, 7 Dec: «8 gaps left» and nothing on the sheet): open, and no
 * line the program proposes for them. Numbered in this order on the sheet and in the panel.
 */
export function yourGaps(line: FoundLine): StretchGap[] {
  return line.gaps.filter((g) => !g.closed && (!g.proposal || g.proposal.foreign));
}

/** The one line a proposal on another size's print carries (6f, 7 Dec). */
export function foreignWords(pts: readonly PtMm[], sizes: readonly string[]): string {
  const mm = Math.round(
    pts.slice(1).reduce((a, q, i) => a + Math.hypot(q.x - pts[i].x, q.y - pts[i].y), 0),
  );
  return `${mm} mm along the print of ${sizes.length > 1 ? 'sizes' : 'size'} ${sizes.join(', ')} — accept only if ${
    sizes.length > 1 ? 'these sizes share' : 'this size shares'
  } this line here.`;
}

/** Why the program left the gap to the operator, in a few words. */
export function gapWhy(g: StretchGap): string {
  return g.proposal?.foreign
    ? `on the print of ${g.proposal.foreign.length > 1 ? 'sizes' : 'size'} ${g.proposal.foreign.join(', ')}`
    : g.refused
      ? 'the printed line turns back or crosses'
      : g.bends
        ? 'a corner'
        : g.printed > 1
          ? `${g.printed} printed lines`
          : 'no stroke';
}

const handPts = (g: StretchGap, via: PtMm[]) => handStretch(g.from, via, g.to);
const shapePts = (line: FoundLine, g: StretchGap) => g.grade?.points ?? sizeShapeStretch(line, g);

/** What the panel shows in blue on the sheet for the open gap (the overlay in pieces.tsx). */
export function stretchPreview(line: FoundLine, panel: StretchPanel): PtMm[] | undefined {
  const g = panel.gap != null ? line.gaps.find((x) => x.i === panel.gap) : undefined;
  if (!g) return undefined;
  if (g.closed) return g.closed.pts;
  if (panel.mode === 'print') return panel.clicked?.pts;
  if (panel.mode === 'hand') return handPts(g, panel.via);
  if (panel.mode === 'shape') return shapePts(line, g);
  return g.proposal?.pts;
}

/** «Use the outline of size M»: what the found strokes say about it, before the operator confirms. */
export function OutlineOfChoice({
  size,
  from,
  meanMm,
  busy,
  onUse,
  onStretch,
  onCancel,
}: {
  size: string;
  from: string;
  foundMm: number;
  meanMm: number | null;
  busy: boolean;
  onUse: () => void;
  onStretch?: () => void;
  onCancel: () => void;
}) {
  const own = meanMm != null && meanMm > CUT_TOLERANCE_MM;
  return (
    <span className='flex flex-col gap-1' data-testid='outline-of-panel'>
      <GroupLabel>{`outline of size ${from} for size ${size}`}</GroupLabel>
      <Text size='micro' component='p' data-testid='outline-of-measure'>
        {meanMm == null
          ? `No strokes found for size ${size}: nothing to compare with.`
          : `Its strokes lie ${meanMm.toFixed(1)} mm from size ${from} on average.`}
      </Text>
      {own && (
        <Text size='micro' component='p' data-testid='outline-of-own'>
          {`Over ${CUT_TOLERANCE_MM} mm: build it from its strokes instead.`}
        </Text>
      )}
      {own && onStretch && (
        <Button variant='main' size='sm' disabled={busy} onClick={onStretch}>
          {`Build size ${size} from its strokes`}
        </Button>
      )}
      <Button
        variant={own ? 'secondary' : 'main'}
        size='sm'
        disabled={busy}
        data-testid='outline-of-use'
        onClick={onUse}
      >
        {`Use the outline of size ${from} as it is`}
      </Button>
      <Text size='micro' component='p'>
        {`A copy: cut exactly as size ${from}.`}
      </Text>
      <Button variant='underline' size='sm' onClick={onCancel}>
        Cancel
      </Button>
    </span>
  );
}
