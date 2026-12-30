import { samePieceEdges } from './edge-names';
import { useLayoutEffect, useRef, useState } from 'react';
import { Button, Input, Select, DataTable } from 'ui';
import { gradeNumber } from './rules';
import { minimumNotchSectionMm } from '../seam-span';
import { SeamBoard, ZoomSeam, pieceTitle, lengthResult, seamTitle } from './seam-board';
import {
  matchPreview,
  missingMarks,
  type MatchSide,
  type MatchStation,
  type RegistrationSource,
} from './seam-registration';
import { commitMatch, type MatchEdit } from './match-edit';
import type { WorkspacePatternGeometry } from '../workspace-pieces';

type Axis = keyof MatchStation;
type Pick = {
  mark?: number;
  fromEnd: boolean;
  text: string;
  reversed?: { station: number; text: string };
};
const empty: Pick = { fromEnd: false, text: '' };
const mm = (v: number) => Number(v.toFixed(2));
const axes = ['a', 'b'] as const;

function next(source: RegistrationSource, pairs: MatchStation[]) {
  const first = missingMarks(source.a, 'a', pairs)[0];
  const second = missingMarks(source.b, 'b', pairs)[0];
  return {
    a: { ...empty, mark: first?.arcMm },
    b: { ...empty, mark: first ? undefined : second?.arcMm },
  };
}
function distance(side: MatchSide, pick: Pick) {
  if (pick.mark !== undefined) return pick.mark;
  if (pick.reversed) return pick.reversed.station;
  const n = gradeNumber(pick.text);
  return n === undefined ? undefined : pick.fromEnd ? side.length - n : n;
}
function MatchPicker({
  side,
  axis,
  title,
  pairs,
  pick,
  onPick,
}: {
  side: MatchSide;
  axis: Axis;
  title: string;
  pairs: MatchStation[];
  pick: Pick;
  onPick: (next: Pick) => void;
}) {
  const marks = missingMarks(side, axis, pairs);

  return (
    <div
      className='flex w-full min-w-0 flex-wrap items-center justify-center gap-2'
      role='group'
      aria-label={title}
    >
      {!!marks.length && (
        <Select
          native
          className='max-w-full w-auto'
          aria-label={'Notch ' + title}
          value={pick.mark ?? ''}
          onChange={(e) =>
            onPick({ ...empty, mark: e.target.value ? Number(e.target.value) : undefined })
          }
        >
          <option value=''>Distance on seam</option>
          {marks.map((m) => (
            <option key={m.arcMm} value={m.arcMm}>
              Notch {side.interior.indexOf(m) + 1} · {mm(m.arcMm)} mm from start
            </option>
          ))}
        </Select>
      )}
      {pick.mark === undefined ? (
        <>
          <div className='flex max-w-full flex-wrap justify-center items-center gap-1'>
            <Select
              native
              aria-label={'Measure ' + title + ' from'}
              className='w-auto'
              value={pick.fromEnd ? 'end' : 'start'}
              onChange={(e) => {
                const station = distance(side, pick);
                const fromEnd = e.target.value === 'end';
                if (pick.reversed) return onPick({ fromEnd, text: pick.reversed.text });
                if (station === undefined || station < 0 || station > side.length)
                  return onPick({ ...empty, fromEnd });
                // Changing the origin is a view operation. Never save a rounded station.
                onPick({
                  fromEnd,
                  text: String(mm(fromEnd ? side.length - station : station)),
                  reversed: { station, text: pick.text },
                });
              }}
            >
              <option value='start'>From start</option>
              <option value='end'>From end</option>
            </Select>
            <Input
              aria-label={'Distance ' + title + ' in mm'}
              className='w-20 min-w-0 text-right'
              inputMode='decimal'
              autoComplete='off'
              value={pick.text}
              onChange={(e) => onPick({ fromEnd: pick.fromEnd, text: e.target.value })}
            />
            <span>mm</span>
          </div>
        </>
      ) : null}
    </div>
  );
}

function Registration({
  source,
  edit,
  close,
  initial,
  save,
}: {
  source: RegistrationSource;
  edit: MatchEdit;
  close: () => void;
  initial: MatchStation[];
  save: (pairs: MatchStation[]) => void;
}) {
  const [pairs, setPairs] = useState(initial);
  const [selected, select] = useState(() => next(source, initial));
  const preview = matchPreview(source, pairs);
  const edgeNames = samePieceEdges(edit.fixture, edit.seam);
  const names = edgeNames ?? axes.map((k) => pieceTitle(edit.fixture, source[k].piece));
  const a = distance(source.a, selected.a),
    b = distance(source.b, selected.b);
  const proposal = () => {
    if (!preview.remaining) return;
    for (const [i, n] of [a, b].entries()) {
      const length = source[axes[i]].length;
      if (n !== undefined && (n < minimumNotchSectionMm || length - n < minimumNotchSectionMm))
        return {
          error:
            names[i] +
            ' · Keep at least ' +
            minimumNotchSectionMm +
            ' mm from either end of the ' +
            mm(length) +
            ' mm seam.',
        };
    }
    if (a === undefined || b === undefined) return;
    try {
      return { data: matchPreview(source, [...pairs, { a, b }]) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Review these positions.' };
    }
  };
  const draft = proposal();
  const shown = draft?.data ?? preview;
  const update = (items: MatchStation[]) => {
    setPairs(items);
    select(next(source, items));
  };
  const [zoom, setZoom] = useState(true);
  const [details, setDetails] = useState(false);
  const drag = useRef<Pick | undefined>(undefined);
  const missing = a === undefined ? 0 : b === undefined ? 1 : undefined;
  const prompt = !preview.remaining
    ? pairs.length
      ? 'Review matched notches'
      : 'Align the seam ends'
    : missing !== undefined
      ? 'Select the matching point on ' + names[missing]
      : 'Check pair ' + (pairs.length + 1) + ' · Drag either point to adjust';
  const boundaries = axes.flatMap((axis, i) =>
    source[axis].ends.map(({ arcMm }) => {
      const len = source[axis].length;
      const start = arcMm < len / 2;
      const gap = mm(start ? arcMm : len - arcMm);
      return (
        names[i] +
        ' · notch ' +
        (gap
          ? gap + ' mm ' + (start ? 'after start' : 'before end')
          : start
            ? 'at start'
            : 'at end')
      );
    }),
  );
  const edges = axes.map((axis, i) => {
    const side = source[axis];
    const current = distance(side, selected[axis]);
    const markers = pairs.map((p, n) => ({
      pieceId: side.piece,
      point: side.at(p[axis]),
      label: String(n + 1),
    }));
    if (preview.remaining && current !== undefined && current >= 0 && current <= side.length)
      markers.push({
        pieceId: side.piece,
        point: side.at(current),
        label: String(pairs.length + 1),
      });
    return {
      runs: [{ pieceId: side.piece, samples: side.points }],
      length: side.length,
      note:
        preview.remaining && current !== undefined && current >= 0 && current <= side.length
          ? selected[axis].fromEnd
            ? mm(current) + ' mm from start'
            : mm(side.length - current) + ' mm to end'
          : preview.remaining
            ? 'Point on seam'
            : undefined,
      controls: preview.remaining > 0 && (
        <MatchPicker
          title={names[i]}
          side={side}
          axis={axis}
          pairs={pairs}
          pick={selected[axis]}
          onPick={(p) => select({ ...selected, [axis]: p })}
        />
      ),
      pins: markers.map((p) => ({ ...p, hollow: i === 1, match: true })),
    };
  });
  return (
    <>
      <div className='seam-bar'>
        <strong aria-live='polite'>{prompt}</strong>
        <ZoomSeam zoom={zoom} toggle={() => setZoom(!zoom)} />
      </div>
      <SeamBoard
        edgeNames={edgeNames}
        title={seamTitle(edit.seam)}
        sides={edges}
        fixture={edit.fixture}
        zoom={zoom}
        legend='Sewing direction · solid to open'
        onPoint={
          preview.remaining
            ? (i, _, fraction, radius, phase) => {
                const axis = axes[i],
                  side = source[axis];
                if (phase === 'start') drag.current = selected[axis];
                const before = drag.current ?? selected[axis];
                const station = fraction * side.length;
                const near = missingMarks(side, axis, pairs).filter(
                  (m) => Math.abs(m.arcMm - station) < radius,
                );
                const pick =
                  phase === 'cancel'
                    ? before
                    : near.length === 1
                      ? { ...empty, mark: near[0].arcMm }
                      : {
                          ...empty,
                          fromEnd: before.fromEnd,
                          text: String(mm(before.fromEnd ? side.length - station : station)),
                        };
                select((prev) => ({ ...prev, [axis]: pick }));
              }
            : undefined
        }
      />
      {draft?.error && (
        <p role='alert' className='text-error px-4'>
          {draft.error}
        </p>
      )}
      {pairs.map((p, i) => (
        <div key={p.a} className='seam-tools'>
          <span>
            {i + 1} · {names[0]} {mm(p.a)} mm ↔ {names[1]} {mm(p.b)} mm
          </span>
          <Button
            type='button'
            variant='underline'
            size='sm'
            aria-label={'Remove pair ' + (i + 1)}
            onClick={() => update(pairs.filter((q) => q !== p))}
          >
            REMOVE
          </Button>
        </div>
      ))}
      {details && (
        <div className='seam-table'>
          <DataTable>
            <thead>
              <tr>
                <th>Section</th>
                <th>{names[0]} · mm</th>
                <th>{names[1]} · mm</th>
                <th>Difference</th>
              </tr>
            </thead>
            <tbody>
              {shown.sections.map((s, i) => (
                <tr key={i}>
                  <td>
                    {i === 0 ? 'Start' : 'Mark ' + i} →{' '}
                    {i === shown.sections.length - 1 ? 'End' : 'Mark ' + (i + 1)}
                  </td>
                  <td>{mm(s.a)}</td>
                  <td>{mm(s.b)}</td>
                  <td>{lengthResult(names, s.a, s.b)}</td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </div>
      )}
      <div className='seam-actions'>
        <div>
          {!!boundaries.length && <p>{boundaries.join(' · ')}</p>}
          <p className='text-labelColor'>
            Walk and fit · {source.size} only. Cut marks stay in place.
          </p>
        </div>
        <div className='flex flex-wrap gap-2'>
          <Button
            type='button'
            size='sm'
            variant='underline'
            aria-expanded={details}
            onClick={() => setDetails(!details)}
          >
            SECTIONS
          </Button>
          <Button type='button' size='sm' variant='secondary' onClick={close}>
            CANCEL
          </Button>
          <Button
            type='button'
            size='sm'
            variant='main'
            disabled={!!preview.remaining && !draft?.data}
            onClick={() =>
              shown.remaining ? update(shown.record.pairs) : save(shown.record.pairs)
            }
          >
            {shown.remaining && preview.remaining > 1
              ? 'SET PAIR'
              : source.a.interior.length || source.b.interior.length
                ? 'APPLY MATCHES'
                : 'CONFIRM ENDS'}
          </Button>
        </div>
      </div>
    </>
  );
}

export function MatchDialog({
  edit,
  close,
  onSave,
}: {
  edit: MatchEdit;
  close: () => void;
  onSave: (state: WorkspacePatternGeometry) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState('');
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const { input, saved, seam, size } = edit;
  const initial = () => {
    if (!input || !saved || saved.witness !== input.witness) return;
    try {
      const data = matchPreview(input, saved.pairs);
      return data.remaining ? undefined : saved.pairs;
    } catch {
      return;
    }
  };
  const original = initial();
  const save = (pairs?: MatchStation[]) => {
    try {
      onSave(commitMatch(edit, pairs));
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Review the seam.');
    }
  };
  return (
    <dialog
      ref={dialog}
      aria-label='Match seam marks'
      onCancel={close}
      className='m-0 h-dvh w-full max-w-none max-h-none bg-bgColor text-textColor text-textBaseSize'
    >
      <div className='grade-review-page'>
        <div className='seam-nav'>
          <strong>
            {seamTitle(seam)} · {size}
          </strong>
          <Button
            type='button'
            variant='surface'
            size='sm'
            aria-label='Back to seam'
            onClick={close}
          >
            ‹ BACK TO SEAM
          </Button>
          {saved && (
            <Button type='button' variant='underline' size='sm' onClick={() => save()}>
              RESET TO SOURCE
            </Button>
          )}
        </div>
        {saved && !original && (
          <p role='alert'>The seam changed. The previous match is inactive.</p>
        )}
        {input && (
          <Registration
            edit={edit}
            close={close}
            source={input}
            initial={original ?? []}
            save={save}
          />
        )}

        {error && (
          <p role='alert' className='text-error'>
            {error}
          </p>
        )}
      </div>
    </dialog>
  );
}
