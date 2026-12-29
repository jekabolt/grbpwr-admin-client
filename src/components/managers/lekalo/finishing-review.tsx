import { useEffect, useRef, useState } from 'react';
import { CheckboxCommon, Button } from 'ui';
import { FinishCategoryTabs } from './finish-category-tabs';
import { canvasLength, type CanvasUnits } from './canvas-display';
import { lacingRoutes } from './hardware';
import { fitsLabel } from './garment-label';
import { markPath } from './pattern-marks';
import { reinforcementShape } from './reinforcement';
import { shirtSeamDisplayLengths } from './sewing';
import { zipperCompatible } from './zipper';
import type { ShirtFixture } from './fixture';

export type FinishIssue = {
  id: string;
  title: string;
  action: string;
  pieceId?: string;
  seamId?: string;
  markId?: string;
};

export function finishingIssues(fixture: ShirtFixture, units: CanvasUnits = 'cm') {
  const issues: FinishIssue[] = [];
  for (const seam of fixture.seams) {
    if (seam.id.startsWith('layer:')) continue;
    const [a, b] = shirtSeamDisplayLengths(fixture, seam);
    const difference = Math.abs(b - a * (seam.plannedRatio ?? 1));
    if (!seam.finish && !seam.zipper)
      issues.push({
        id: 'finish:' + seam.id,
        title: seam.name,
        action: 'Choose a seam finish',
        seamId: seam.id,
      });
    if (difference >= 1)
      issues.push({
        id: 'length:' + seam.id,
        title: seam.name,
        action: canvasLength(difference, units, 2) + ' difference',
        seamId: seam.id,
      });
    if (seam.zipper && !zipperCompatible(seam))
      issues.push({
        id: 'zip:' + seam.id,
        title: seam.name,
        action: 'Choose a seam finish compatible with the zipper',
        seamId: seam.id,
      });
  }
  for (const mark of fixture.authoredPatternMarks ?? []) {
    const { id, pieceId, lacing, garmentLabel, reinforcement } = mark;
    const title = fixture.pieceDisplayNames.get(pieceId) ?? pieceId;
    try {
      if (lacing) lacingRoutes(fixture, lacing);
      if (reinforcement)
        reinforcementShape(fixture, pieceId, reinforcement, markPath(fixture, mark));
      if (garmentLabel) {
        const point = markPath(fixture, mark)[0];
        if (!point || !fitsLabel(fixture, pieceId, garmentLabel, point))
          throw new Error('Move the label inside the piece.');
      }
    } catch (reason) {
      issues.push({
        id: 'trim:' + id,
        title,
        action: reason instanceof Error ? reason.message : String(reason),
        pieceId,
        markId: id,
      });
    }
  }
  return issues;
}

export type MatchGroup = { label: string; seams: string[]; differenceMm: number };
export function matchingSeamGroups(fixture: ShirtFixture) {
  const names = [
    ['Shoulder seams', /shoulder/i],
    ['Side seams', /side seam|side join/i],
    ['Waist seams', /waist/i],
    ['Sleeve seams', /underarm|sleeve seam/i],
  ] as const;
  return names.flatMap(([label, match]): MatchGroup[] => {
    const seams = fixture.seams.filter(
      ({ id, name, plannedRatio, zipper }) =>
        !id.startsWith('layer:') &&
        !zipper &&
        (plannedRatio === undefined || plannedRatio === 1) &&
        match.test(name),
    );
    return seams.length
      ? [
          {
            label,
            seams: seams.filter(({ equalLength }) => !equalLength).map(({ id }) => id),
            differenceMm: Math.max(
              ...seams.map((seam) => {
                const [a, b] = shirtSeamDisplayLengths(fixture, seam);
                return Math.abs(a - b);
              }),
            ),
          },
        ]
      : [];
  });
}

const reviewTabs = ['Issues', 'Lock seams'] as const;

export function FinishReview({
  issues,
  groups,
  units,
  onSelect,
  onOpenIssue,
  onLock,
  result,
}: {
  issues: readonly FinishIssue[];
  groups: readonly MatchGroup[];
  units: CanvasUnits;
  onSelect: (issue: FinishIssue) => void;
  onOpenIssue: (issue: FinishIssue) => void;
  onLock: (ids: readonly string[], groupLabels: readonly string[]) => void;
  result?: { message: string; error: boolean };
}) {
  const [tab, setTab] = useState<(typeof reviewTabs)[number]>('Issues');
  const [picked, setPicked] = useState<string>();
  const pickedRow = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    pickedRow.current?.scrollIntoView({ block: 'nearest' });
  }, [picked, tab]);
  const [checked, setChecked] = useState(() =>
    groups
      .filter(({ differenceMm, seams }) => differenceMm < 1 && seams.length > 0)
      .map(({ label }) => label),
  );
  const index = issues.findIndex(({ id }) => id === picked);
  const target = groups.filter(({ label, seams }) => seams.length > 0 && checked.includes(label));
  const seamIds = target.flatMap(({ seams }) => seams);
  function select(issue: FinishIssue | undefined) {
    if (!issue) return;
    setPicked(issue.id);
    onSelect(issue);
  }
  return (
    <section aria-label='Check finishing' className='grid gap-2'>
      <FinishCategoryTabs
        label='Finishing checks'
        categories={reviewTabs}
        value={tab}
        onChange={setTab}
      >
        {tab === 'Issues' ? (
          <div className='grid gap-2'>
            <p className='m-0 text-micro text-labelColor'>
              {issues.length === 0
                ? 'No finishing issues'
                : issues.length + (issues.length === 1 ? ' issue' : ' issues')}
            </p>
            {issues.length > 0 && (
              <>
                <div
                  className='max-h-[25dvh] divide-y divide-hairline overflow-y-auto overscroll-contain
                border border-hairline'
                  role='list'
                  aria-label='Finishing issues'
                  tabIndex={0}
                >
                  {issues.map((issue) => (
                    <div key={issue.id} role='listitem'>
                      <Button
                        variant='surface'
                        aria-pressed={issue.id === picked}
                        ref={issue.id === picked ? pickedRow : undefined}
                        className='flex min-h-8 w-full flex-wrap items-baseline gap-x-2 gap-y-0.5 px-2 py-1 text-left text-micro [overflow-wrap:anywhere]
                        hover:bg-pageBg aria-pressed:bg-pageBg'
                        onClick={() => {
                          setPicked(issue.id);
                          onOpenIssue(issue);
                        }}
                      >
                        <span className='font-bold'>{issue.title}</span>
                        <span className='min-w-0 flex-1 basis-32 text-labelColor'>
                          {issue.action}
                        </span>
                      </Button>
                    </div>
                  ))}
                </div>
                <div className='flex justify-between gap-1'>
                  <Button
                    type='button'
                    size='xs'
                    variant='secondary'
                    disabled={index <= 0}
                    onClick={() => select(issues[index - 1])}
                  >
                    Previous
                  </Button>
                  <Button
                    type='button'
                    size='xs'
                    variant='secondary'
                    disabled={index >= issues.length - 1}
                    onClick={() => select(issues[index + 1])}
                  >
                    Next
                  </Button>
                </div>
              </>
            )}
          </div>
        ) : (
          <div className='grid gap-2'>
            {groups.length === 0 ? (
              <p className='text-micro text-labelColor'>No seam groups to lock.</p>
            ) : (
              groups.map(({ label, differenceMm, seams }) => (
                <label key={label} className='flex min-h-8 items-center gap-2 text-micro'>
                  <CheckboxCommon
                    checked={!seams.length || checked.includes(label)}
                    disabled={!seams.length}
                    onChange={(nextChecked) => {
                      const next = nextChecked;
                      setChecked((previous) =>
                        next ? [...previous, label] : previous.filter((item) => item !== label),
                      );
                    }}
                  />
                  <span>{label}</span>
                  <span className='ml-auto text-right text-labelColor'>
                    {!seams.length
                      ? 'Locked'
                      : differenceMm < 1
                        ? 'Match'
                        : canvasLength(differenceMm, units, 2) + ' difference'}
                  </span>
                </label>
              ))
            )}
            {groups.length > 0 && (
              <Button
                type='button'
                size='xs'
                disabled={!seamIds.length}
                className='justify-self-end'
                onClick={() =>
                  onLock(
                    seamIds,
                    target.map(({ label }) => label),
                  )
                }
              >
                {seamIds.length
                  ? 'Lock ' + seamIds.length + (seamIds.length === 1 ? ' seam' : ' seams')
                  : 'Lock selected seams'}
              </Button>
            )}
            {result && (
              <p
                role={result.error ? 'alert' : 'status'}
                className={'text-micro ' + (result.error ? 'text-error' : 'text-labelColor')}
              >
                {result.message}
              </p>
            )}
          </div>
        )}
      </FinishCategoryTabs>
    </section>
  );
}

export function FitPatternIcon() {
  return (
    <svg
      viewBox='0 0 20 20'
      width={18}
      height={18}
      fill='none'
      stroke='currentColor'
      strokeWidth='1.5'
      aria-hidden
    >
      <path d='M3 8V3h5m4 0h5v5m0 4v5h-5m-4 0H3v-5' />
    </svg>
  );
}
export function FinishCheckIcon({ count }: { count: number }) {
  return (
    <span className='relative block'>
      <svg
        viewBox='0 0 20 20'
        width={18}
        height={18}
        fill='none'
        stroke='currentColor'
        strokeWidth='1.5'
        aria-hidden
      >
        <circle cx={10} cy={10} r={8} />
        <path d='m6 10 3 3 5-6' />
      </svg>
      {count > 0 && (
        <span
          aria-hidden
          className='absolute -top-2 -right-2 grid min-w-3 place-items-center border border-borderColor bg-bgColor px-0.5 text-nano leading-none text-textColor'
        >
          {count}
        </span>
      )}
    </span>
  );
}
export function ColourKeyIcon() {
  return (
    <svg
      viewBox='0 0 20 20'
      width={18}
      height={18}
      fill='none'
      stroke='currentColor'
      strokeWidth='1.4'
      aria-hidden
    >
      <path d='M3 4h3v3H3zM3 12h3v3H3zM9 5h8M9 9h6M9 13h8M9 17h6' />
    </svg>
  );
}

export const operationColor = (operation: number) => {
  const palette = ['#7150a2', '#137195', '#926617', '#207663', '#a34028', '#496694', '#a33576'];
  return palette[(Math.max(1, Math.round(operation / 10)) - 1) % palette.length]!;
};

export function FinishColourKey() {
  return (
    <dl className='grid gap-2 p-2 text-micro' aria-label='Finishing colour key'>
      {(
        [
          ['Selected', 'Piece, edge or point', 'var(--color-highlightColor)', false],
          ['Sewn', 'Colour and operation number', operationColor(10), false],
          ['Preview', 'Pending action', 'var(--color-highlightColor)', true],
          ['Needs a look', 'See Check finishing', '#b37b24', false],
        ] as const
      ).map(([label, detail, color, dashed]) => (
        <div key={label} className='grid grid-cols-[1.5rem_minmax(0,1fr)] items-start gap-2'>
          <span
            className={dashed ? 'mt-2 border-t-2 border-dashed' : 'mt-2 border-t-2 border-solid'}
            style={{ borderColor: color }}
          />
          <div>
            <dt className='font-bold'>{label}</dt>
            <dd className='m-0'>{detail}</dd>
          </div>
        </div>
      ))}
    </dl>
  );
}
