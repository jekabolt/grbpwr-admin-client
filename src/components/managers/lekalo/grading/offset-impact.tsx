import { useMemo, useState } from 'react';
import { Button, ChevronRightIcon } from 'ui';
import { checkShirtSize } from '../size-range';
import type { ShirtFixture } from '../fixture';
import { shirtSeamDisplaySides } from '../sewing';
import { samePieceEdges } from './edge-names';
import { easeReading, EaseReading } from './ease-reading';
import { signed } from './panels';
import { lengthResult, SeamBoard, seamTitle, sideTitle, ZoomSeam } from './seam-board';
import type { SizePreview } from './seam-offset';
import type { offsetImpact } from './seam-report';

type Changes = SizePreview['seams'];
type Row = Changes['rows'][number];

function description(row: Row, fixture: ShirtFixture) {
  if (!row.lengths) return 'Length unavailable';
  const sides = row.stitching ?? shirtSeamDisplaySides(fixture, row.seam);
  const names = samePieceEdges(fixture, row.seam) ?? sides.map((runs) => sideTitle(fixture, runs));
  return lengthResult(names, row.lengths[0], row.lengths[1]);
}
function target(row: Row, fixture: ShirtFixture) {
  if (row.report.deviation === undefined) return;
  const sides = row.stitching ?? shirtSeamDisplaySides(fixture, row.seam);
  const name = samePieceEdges(fixture, row.seam)?.[1] ?? sideTitle(fixture, sides[1]);
  return easeReading(
    name,
    row.lengths?.[1],
    row.report.deviation,
    row.report.unit,
    row.report.limit,
  );
}

function issues(row: Row) {
  if (row.notchIssue && row.lengthIssue) return 'Check length and notches';
  if (row.notchIssue) return 'Check notches';
  if (row.lengthIssue) return row.lengths ? 'Check length' : 'Not measured';
}

export function ImpactList({
  impact,
  fixture,
  states,
  chest,
  separate,
  inspect,
  highlight,
}: {
  impact: ReturnType<typeof offsetImpact<Row>>;
  fixture: ShirtFixture;
  states: Changes['state'];
  chest?: number;
  separate: boolean;
  inspect: (id: string) => void;
  highlight: (id?: string) => void;
}) {
  return (
    <section
      aria-label='Changes in this size'
      className='border-t border-hairline px-3 max-h-[28dvh] overflow-auto'
    >
      <div className='flex items-center flex-wrap gap-2 justify-between py-2'>
        {chest !== undefined && (
          <strong data-chest-delta=''>
            {Math.abs(chest) < 0.005
              ? 'Full chest unchanged'
              : 'Full chest ' + signed(chest) + ' mm'}
          </strong>
        )}
        {separate && (
          <span className='text-labelColor'>
            Separate cut · {fixture.projection.sizeToken} only
          </span>
        )}
      </div>
      {impact.rows.map((row) => {
        const state = states.get(row.seam.id);
        const plan = target(row, fixture);
        const note = issues(row) ?? (state === 'Changed' ? undefined : state);
        return (
          <Button
            type='button'
            key={row.seam.id}
            variant='surface'
            size='sm'
            className='grade-offset-row'
            data-review-seam={row.seam.id}
            onPointerEnter={(event) => {
              if (event.pointerType !== 'touch') highlight(row.seam.id);
            }}
            onPointerLeave={() => highlight()}
            onFocus={() => highlight(row.seam.id)}
            onBlur={() => highlight()}
            onClick={() => inspect(row.seam.id)}
          >
            <strong>{seamTitle(row.seam)}</strong>
            <span>
              {plan ? 'Whole seam · ' + plan.name + ' · ' + plan.result : description(row, fixture)}
            </span>
            {note && <span className='text-labelColor'>{note}</span>}
            <ChevronRightIcon aria-hidden width={15} height={15} />
          </Button>
        );
      })}
      {impact.lost.map((row) => (
        <p key={row.seam.id} className='py-2'>
          {seamTitle(row.seam)} · Seam no longer available
        </p>
      ))}
    </section>
  );
}

// Inspect the actual pair from the preview, even when the mate (e.g. the
// sleeve) is not one of the two pieces being edited. Never switch sessions.
export function OffsetPair({
  source,
  fixture,
  row,
  back,
}: {
  source: ShirtFixture;
  fixture: ShirtFixture;
  row: Row;
  back: () => void;
}) {
  const [zoom, setZoom] = useState(false);
  const before = useMemo(
    () => checkShirtSize(source).find((s) => s.seam.id === row.seam.id),
    [source, row.seam.id],
  );
  const chains = row.stitching ?? shirtSeamDisplaySides(fixture, row.seam);
  const title = seamTitle(row.seam);
  const issue = issues(row);
  return (
    <>
      <div className='seam-nav'>
        <Button type='button' size='sm' variant='surface' onClick={back}>
          ‹ CHANGES
        </Button>
        <strong>
          {title} · {fixture.projection.sizeToken}
        </strong>
        <ZoomSeam zoom={zoom} toggle={() => setZoom(!zoom)} />
      </div>
      <SeamBoard
        title={title}
        fixture={fixture}
        zoom={zoom}
        edgeNames={samePieceEdges(fixture, row.seam)}
        legend={row.stitching ? 'Whole seam' : 'Cut'}
        sides={chains.map((runs, i) => {
          const side = row.notchSides?.[i];
          const prior = before?.lengths?.[i];
          const mm = row.lengths?.[i];
          const delta = prior !== undefined && mm !== undefined ? mm - prior : undefined;
          const previous = before?.stitching?.[i];
          const original =
            row.stitching &&
            runs.length === 1 &&
            previous?.length === 1 &&
            previous[0].pieceId === runs[0].pieceId &&
            previous[0].samples.some((point, n) => {
              const next = runs[0].samples[n];
              return !next || Math.hypot(next.x - point.x, next.y - point.y) >= 0.005;
            })
              ? previous[0].samples
              : undefined;
          return {
            runs,
            original,
            length: mm,
            note:
              delta === undefined
                ? undefined
                : Math.abs(delta) < 0.005
                  ? 'Length unchanged'
                  : 'Length change ' + signed(delta) + ' mm',
            notches: side?.notches?.flatMap((mark) => {
              const pieceId = side.spans[mark.spanIndex]?.pieceId;
              return pieceId ? [{ pieceId, point: mark.point }] : [];
            }),
          };
        })}
      />
      <div className='seam-actions' role='status'>
        <div>
          <span>{description(row, fixture)}</span>
          <EaseReading reading={target(row, fixture)} />
        </div>
        {issue && <span>{issue}</span>}
      </div>
    </>
  );
}
