import { markPath } from './pattern-marks';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { chestPomId } from './chest-adjustment';
import { Command } from './contour-controls';
import { DraftShape } from './contour-draft';
import { mm, signed, type ContourPlan } from './contour-review';
import type { DeskCommand } from './contour-session';
import type { Consequence } from './contour-dependencies';
import type { ShirtFixture } from './fixture';

function action(step: DeskCommand) {
  if ('ease' in step) return 'Planned ease changed';
  if ('fitting' in step) return step.fitting;
  if ('internal' in step) {
    const patch = step.internal;
    if (patch.darts) return 'Dart changed';
    if (patch.remove.length && !patch.put.length) return 'Drawing removed';
    return '';
  }
  if ('landmark' in step)
    return step.landmark ? 'Reference points saved' : 'Reference points cleared';
  if ('rules' in step) return 'Constraints changed';
  if ('pair' in step)
    return step.pair[0].operation.kind === 'notch'
      ? 'Paired notches added'
      : 'Curves shaped together';
  if ('operation' in step)
    return {
      production:
        step.operation.kind === 'production' && step.operation.repair.action === 'pair'
          ? step.operation.repair.mode === 'zero'
            ? 'Cut on stitch line'
            : 'Allowance · ' + mm(step.operation.repair.mm)
          : step.operation.kind === 'production' && step.operation.repair.action === 'internal'
            ? 'Notch kept as internal line'
            : 'Notch placed on cut',
      extract: 'Piece extracted',
      dart: 'Dart transferred',
      reshape: 'Edge reshaped',
      split: 'Point added',
      smooth: 'Curve smoothed',
      delete: 'Point removed',
      notch: 'Notch added',
      'revise-notch': 'Notch moved',
      'edge-allowance': 'Seam allowance changed',
      'remove-notch': 'Notch removed',
      allowance: 'Allowance changed',
    }[step.operation.kind];
  if ('proposal' in step) return step.proposal.target ? 'Length adjusted' : 'Contour moved';
  return 'repair' in step ? 'Notch adjusted' : 'Seam length adjusted';
}

export function DraftImpact({
  source,
  plan,
  steps,
  ids,
  name,
  onPiece,
  onDrawing,
  highlight,
  seamCount,
  children,
}: {
  source: ShirtFixture;
  plan: ContourPlan;
  steps: DeskCommand[];
  ids: string[];
  name: (id: string) => string;
  onPiece: (id: string) => void;
  onDrawing: (id: string, key: string) => void;
  highlight: (value?: Consequence['measurement']) => void;
  seamCount: number;
  children: ReactNode;
}) {
  const effects = plan.effects ?? [];
  const measures = effects
    .flatMap((e) => (e.measurement ? [e.measurement] : []))
    .sort((a, b) => Math.abs(b.after - b.before) - Math.abs(a.after - a.before));
  const [focusRow, setFocusRow] = useState<{ id: string; label: string }>();
  const tabsRef = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<string>();
  const [tab, setTab] = useState('Seams');
  const tabs = [
    ['Seams', seamCount],
    ['Measures', measures.length],
    ['Edits', ids.length],
  ] as const;
  const visibleTabs = tabs.filter(([, count]) => count > 0);
  const current = visibleTabs.find(([key]) => key === tab)?.[0] ?? visibleTabs[0]?.[0];
  const measure = measures.find((m) => m.id === selected) ?? measures[0];
  useLayoutEffect(() => {
    highlight(current === 'Measures' ? measure : undefined);
    // Keep the result and the tabs visible when selecting a row below the fold.
    const tabsNode = tabsRef.current;
    const dock = tabsNode?.closest<HTMLElement>('[data-draft-body]');
    if (current === 'Measures' && tabsNode && dock) {
      dock.scrollTop += tabsNode.getBoundingClientRect().top - dock.getBoundingClientRect().top;
    }
    return () => highlight(undefined);
  }, [current, measure, highlight]);
  function piece(id: string, focus?: Consequence['paths'], width?: number) {
    if (!source.pieces.some((p) => p.pieceId === id))
      return (
        <div key={id} className='flex flex-col items-center'>
          <DraftShape
            original={plan.candidate}
            fixture={plan.candidate}
            id={id}
            edits={[]}
            focus={focus}
          />
          <span>{name(id)} · new</span>
        </div>
      );
    return (
      <Command key={id} label={'Edit ' + name(id) + ' on the desk'} onClick={() => onPiece(id)}>
        <span className='flex w-full min-w-0 flex-col items-center whitespace-normal normal-case'>
          <DraftShape original={source} fixture={plan.candidate} id={id} edits={[]} focus={focus} />
          <span className='max-w-full break-words text-highlightColor underline underline-offset-2'>
            {name(id)}
          </span>
          {width !== undefined && <span className='tabular-nums'>{mm(width)}</span>}
        </span>
      </Command>
    );
  }
  if (!current)
    return steps.some((step) => 'rules' in step || 'landmark' in step) ? null : (
      <div className='py-stack'>No changes in this draft</div>
    );
  return (
    <>
      {visibleTabs.length > 1 && (
        <div
          ref={tabsRef}
          data-impact-tabs=''
          className='grid grid-flow-col auto-cols-fr border-y border-borderColor'
        >
          {visibleTabs.map(([key, count]) => (
            <Command key={key} pressed={key === current} onClick={() => setTab(key)}>
              {key === 'Edits' ? 'By piece' : key + ' ' + count}
            </Command>
          ))}
        </div>
      )}
      {current === 'Seams' && (
        <>
          <div data-impact-paper=''>{ids.map((id) => piece(id))}</div>
          <div className='py-stack text-labelColor'>Select a seam to compare both sides</div>
          <div data-impact-links=''>{children}</div>
        </>
      )}
      {current === 'Measures' && measure && (
        <div data-impact-measure={measure.id}>
          <div className='py-1 text-center'>{measure.name}</div>
          {measure.id === chestPomId &&
            Math.abs(measure.segments.reduce((sum, s) => sum + s.mm, 0) / 2 - measure.after) <
              0.005 && <div className='pb-2 text-center text-labelColor'>Sum of widths ÷ 2</div>}
          <div className='grid grid-cols-3 bg-pageBg py-stack text-center'>
            {['Before', 'Now', 'Change'].map((key, i) => (
              <div key={key}>
                <div className='text-labelColor'>{key}</div>
                <span className='whitespace-nowrap'>
                  {
                    [mm(measure.before), mm(measure.after), signed(measure.after - measure.before)][
                      i
                    ]
                  }
                </span>
              </div>
            ))}
          </div>
          <div
            className='grid py-1'
            style={{
              gridTemplateColumns:
                'repeat(' +
                Math.min(3, new Set(measure.segments.map((s) => s.pieceId)).size) +
                ', minmax(0, 1fr))',
            }}
          >
            {[...new Set(measure.segments.map((s) => s.pieceId))].map((id) =>
              piece(
                id,
                measure.segments.filter((s) => s.pieceId === id).map((s) => s.points),
                measure.segments.length > 1
                  ? measure.segments
                      .filter((s) => s.pieceId === id)
                      .reduce((sum, s) => sum + s.mm, 0)
                  : undefined,
              ),
            )}
          </div>
          {measures.map((m) => (
            <Command key={m.id} pressed={m === measure} onClick={() => setSelected(m.id)}>
              <span className='mr-auto whitespace-normal break-words text-left normal-case'>
                {m.name}
              </span>
              {signed(m.after - m.before)}
            </Command>
          ))}
        </div>
      )}
      {current === 'Edits' && (
        <div data-impact-paper=''>
          {ids.map((id) => {
            const updated = new Set(
              steps.flatMap((s) => ('internal' in s ? s.internal.put.map((m) => m.id) : [])),
            );
            const drawings =
              plan.internal?.marks.filter((m) => m.pieceId === id && updated.has(m.id)) ?? [];
            // Describe the final drawing once, even if it was resized several times.
            const details = new Map<string, string>();
            for (const m of drawings) {
              const r = m.internalRecipe;
              if (r?.kind === 'pocket')
                details.set(m.id, 'Pocket · ' + r.width + ' × ' + mm(r.height));
              else if (r?.kind === 'topstitch') {
                const count = drawings.filter(
                  (d) =>
                    d.internalRecipe?.kind === 'topstitch' && d.internalRecipe.group === r.group,
                ).length;
                details.set(r.group, 'Topstitch · ' + count + (count === 1 ? ' row' : ' rows'));
              } else if (r?.kind === 'pleat') details.set(r.group, 'Pleat · ' + mm(r.depth));
              else if (m.stationPair) details.set(m.stationPair.group, 'Matched marks changed');
            }
            const notes = effects.filter((e) => e.pieceId === id && !e.measurement);
            const actions = steps
              .filter(
                (step) =>
                  step.pieceId === id ||
                  ('fitting' in step && step.steps.some((p) => p.pieceId === id)) ||
                  ('operation' in step &&
                    step.operation.kind === 'extract' &&
                    step.operation.id === id) ||
                  ('internal' in step && step.internal.put.some((m) => m.pieceId === id)) ||
                  ('pair' in step && step.pair[1].pieceId === id),
              )
              .filter((step) => {
                if (!('operation' in step)) return true;
                if (step.operation.kind === 'allowance')
                  return !notes.some((e) => /allowance/i.test(e.label));
                if (step.operation.kind === 'notch' || step.operation.kind === 'remove-notch')
                  return !notes.some((e) => /notch/i.test(e.label));
                return true;
              })
              .map(action);
            const highlighted =
              focusRow?.id === id
                ? notes.filter((n) => n.label === focusRow.label && n.paths?.length)
                : [];
            const paths = (highlighted.length ? highlighted : notes).flatMap((e) => e.paths ?? []);
            if (!highlighted.length)
              for (const m of drawings) paths.push(markPath(plan.candidate, m));
            const rows = [
              ...new Set([
                ...details.values(),
                ...actions.filter(Boolean),
                ...notes.map((e) => e.label),
              ]),
            ];
            return (
              <div
                key={id}
                data-draft-effects={id}
                className='grid grid-cols-[36%_1fr] items-center gap-2 border-b border-borderColor py-stack'
              >
                {piece(id, paths.length ? paths : undefined)}
                <div>
                  {!!drawings.length && (
                    <Command onClick={() => onDrawing(id, drawings.at(-1)!.id)}>
                      Edit lines · {drawings.length}
                    </Command>
                  )}
                  {rows.length
                    ? rows.map((label) =>
                        notes.some((n) => n.label === label && n.paths?.length) ? (
                          <Command
                            key={label}
                            pressed={highlighted.some((n) => n.label === label)}
                            onClick={() =>
                              setFocusRow(
                                highlighted.some((n) => n.label === label)
                                  ? undefined
                                  : { id, label },
                              )
                            }
                          >
                            <span className='whitespace-normal text-left normal-case underline underline-offset-2'>
                              {label}
                            </span>
                          </Command>
                        ) : (
                          <div key={label} className='py-1'>
                            {label}
                          </div>
                        ),
                      )
                    : drawings.length
                      ? null
                      : 'Contour changed'}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
