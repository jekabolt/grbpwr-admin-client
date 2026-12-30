import { v4 as uuidv4 } from 'uuid';
import { GradeInk } from './desk-sizes';
import { useContext } from 'react';
import { RulerContext, watchName } from './desk-ruler';
import { ruleValues } from './desk-rules';
import { Command } from './contour-controls';
import { coords, mm, type ContourPlan } from './contour-review';
import { ringAt, readWatch, stationAnchor } from './desk-measures';
import type { Rule } from './desk-rule-schema';
import type { ShirtPoint } from './fixture';
export function Constraints({
  id,
  plan,
  sewing,
  at,
  edge,
  seam,
  update,
  close,
}: {
  id: string;
  plan: ContourPlan;
  sewing: boolean;
  at?: string;
  edge?: { startId: string; endId: string };
  seam?: string;
  update: (rules: Rule[]) => void;
  close: () => void;
}) {
  const scope = useContext(RulerContext)!;
  const rules = plan.rules ?? [];
  const f = plan.candidate;
  function option(spec: Rule['spec'], title: string, format?: (v: number[]) => string) {
    const match = rules.find(
      (r) => r.pieceId === id && JSON.stringify(r.spec) === JSON.stringify(spec),
    );
    if (match) return null;
    let values: number[];
    try {
      values = ruleValues(f, id, spec, plan.poms);
    } catch (e) {
      return (
        <div className='p-2 text-labelColor'>
          {title} · {String((e as Error).message)}
        </div>
      );
    }
    const label = format ? format(values) : title;
    return (
      <Command
        label={title}
        onClick={() =>
          update([...rules, { id: uuidv4(), pieceId: id, spec, values, label }])
        }
      >
        Keep {label}
      </Command>
    );
  }
  const line = edge && { pieceId: id, sewing, at: edge.startId, end: edge.endId };
  const pin = scope.pins[0];
  const part = pin?.parts.length === 1 && pin.parts[0];
  const other = part &&
    part.a.from === part.a.to &&
    part.b.from === part.b.to &&
    part.mode !== 'width' && {
      pieceId: part.pieceId,
      sewing: part.sewing,
      at: part.a.from,
      end: part.b.from,
    };
  const joined = f.seams.find((v) => v.id === seam);
  return (
    <>
      <div className='flex items-center justify-between border-b border-borderColor pl-2'>
        Constraints · {f.projection.sizeToken}
        <Command label='Close constraints' onClick={close}>
          ×
        </Command>
      </div>
      {at && (
        <>
          {option({ kind: 'point', sewing, at }, 'Point fixed')}
          {option(
            { kind: 'corner', sewing, at },
            'Corner angle',
            (v) => 'Corner ' + Number((180 - Math.abs(v[0]!)).toFixed(1)) + '°',
          )}
          {option({ kind: 'tangent', sewing, at }, 'Tangent directions')}
        </>
      )}
      {line && (
        <>
          {option(
            {
              kind: 'length',
              watch: {
                id: 'edge',
                parts: [
                  {
                    pieceId: id,
                    sewing,
                    mode: 'along',
                    a: stationAnchor(line.at),
                    b: stationAnchor(line.end),
                  },
                ],
              },
            },
            'Edge length',
            (v) => 'Length ' + mm(v[0]!),
          )}
          {option({ kind: 'direction', line }, 'Direction')}
          {other &&
            !(other.pieceId === id && other.at === line.at && other.end === line.end) &&
            option({ kind: 'direction', line, relative: other }, 'Angle to pinned line', (v) => {
              const a = Math.abs(v[0]!);
              const d = Math.min(a, 180 - a);
              return (
                (d < 0.1 ? 'Parallel' : d > 89.9 ? 'Perpendicular' : Number(d.toFixed(1)) + '°') +
                ' to pin'
              );
            })}
        </>
      )}
      {pin &&
        option({ kind: 'length', watch: pin }, 'Pinned measurement', (v) => 'Measure ' + mm(v[0]!))}
      {pin && <div className='px-2 text-labelColor'>{watchName(pin, scope)}</div>}
      {joined && option({ kind: 'ease', seam: joined.id }, 'Ease between notches')}
      <div className='px-2 py-stack text-labelColor'>
        {line
          ? 'Pin another span in Live measurements to keep the angle between lines.'
          : at
            ? 'The point belongs to the ' + (sewing ? 'stitch line.' : 'cut line.')
            : 'Select a point or edge, pin a measure or open a linked seam.'}
      </div>
      {rules.map((r, i) => (
        <div
          key={r.id}
          className='flex items-center justify-between gap-1 border-t border-borderColor pl-2'
        >
          <span>
            {i + 1} · {scope.label(r.pieceId)}
            <br />
            {r.label}
            {r.spec.kind === 'ease'
              ? ' · ' + f.seams.find((s) => s.id === (r.spec as { seam: string }).seam)?.name
              : ''}
          </span>
          <Command
            label={'Release ' + r.label}
            onClick={() => update(rules.filter((v) => v.id !== r.id))}
          >
            Release
          </Command>
        </div>
      ))}
    </>
  );
}
export function ConstructionInk({
  id,
  unit,
  fixture,
}: {
  id: string;
  unit: number;
  fixture: ContourPlan['candidate'];
}) {
  const scope = useContext(RulerContext);
  if (!scope) return null;
  const shape = scope.overlay?.shapes.find((s) => s.id === id);
  return (
    <g
      pointerEvents='none'
      fill='none'
      stroke='var(--color-highlightColor)'
      strokeWidth={unit * 1.5}
    >
      {shape && <GradeInk shape={shape} size={scope.overlay!.size} unit={unit} />}
      {scope.rules?.map((rule, i) => {
        const s = rule.spec;
        let marks: ShirtPoint[] = [];
        if (s.kind === 'length') {
          marks =
            readWatch(fixture, s.watch, scope.poms)?.segments.find((v) => v.pieceId === id)
              ?.points ?? [];
        } else if (s.kind === 'direction') {
          const line = s.line.pieceId === id ? s.line : s.relative;
          if (line?.pieceId === id)
            marks =
              ringAt(fixture, id, line.sewing)
                ?.filter((v) => v.vertexId === line.at || v.vertexId === line.end)
                .map((v) => v.pointMm) ?? [];
        } else if (s.kind !== 'ease' && rule.pieceId === id) {
          const v = ringAt(fixture, id, s.sewing)?.find((v) => v.vertexId === s.at);
          if (v) marks = [v.pointMm];
        }
        const p = marks[Math.floor(marks.length / 2)];
        return (
          p && (
            <g data-rule-marker={i + 1} key={rule.id}>
              {marks.length > 1 && <polyline points={coords(marks)} />}
              <g transform={'translate(' + p.x + ' ' + -p.y + ') scale(' + unit + ')'}>
                <path d='M4 -4 L12 -12' />
                <rect x='10' y='-26' width='18' height='16' fill='var(--color-bgColor)' />
                <text
                  x='19'
                  y='-14'
                  fontSize='12'
                  textAnchor='middle'
                  fill='currentColor'
                  stroke='none'
                >
                  {i + 1}
                </text>
              </g>
            </g>
          )
        );
      })}
    </g>
  );
}
