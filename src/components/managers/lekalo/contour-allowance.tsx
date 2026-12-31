import { useLayoutEffect, useMemo, useState } from 'react';
import { Command, Fields } from './contour-controls';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { shirtConstructionFeatures } from './sewing';
import { stitchStations } from './contour-stitch';
import { shownPrecisionCut } from './precision-pattern-preview';
import {
  allowanceLayout,
  initialAllowanceProfile,
  allowanceCornerOptions,
  allowanceCornerNames,
  allowanceCornerWidths,
  edgeAllowanceWidth,
  projectAllowance,
  type AllowanceProfile,
  type AllowanceCorner,
} from './seam-allowance';

type Props = {
  fixture: ShirtFixture;
  id: string;
  index: number;
  corner: boolean;
  touch: boolean;
  preview: (result?: {
    cut: readonly ShirtPoint[];
    section?: ShirtPoint[];
    caption: string;
  }) => void;
  keep: (profile?: AllowanceProfile) => void;
  close: () => void;
};
export function ContourAllowance({
  fixture,
  id,
  index,
  corner,
  touch,
  preview,
  keep,
  close,
}: Props) {
  const { layout, fold, initial, stations } = useMemo(() => {
    const piece = fixture.pieces.find((p) => p.pieceId === id)!;
    const features = shirtConstructionFeatures(fixture, id);
    const fold = features?.fold ?? undefined;
    const stitch = stitchStations(fixture, piece);
    const stations = stitch ?? piece.contours[0].vertices;
    const layout = allowanceLayout(stations, fold);
    const profile =
      fixture.allowanceProfiles?.get(id) ??
      initialAllowanceProfile(
        layout,
        fixture.authoredAllowances?.get(id),
        stitch ? shownPrecisionCut(fixture, piece) : undefined,
      );
    const foldEdges = [...layout.foldEdges];
    for (const e of profile.foldEdges ?? [])
      if (!foldEdges.some(({ from, to }) => from === e.from && to === e.to)) foldEdges.push(e);
    return { layout, fold, stations, initial: { ...profile, foldEdges } };
  }, [fixture, id]);
  const edge = layout.edges.find((e) => e.segmentIndices.includes(index));
  const joint = corner ? layout.corners.find((c) => c.index === index && c.editable) : undefined;
  const widths = joint && allowanceCornerWidths(layout, joint, initial);
  const options = widths ? allowanceCornerOptions(widths.before, widths.after) : [];
  const [scope, setScope] = useState<'piece' | 'edge' | 'corner'>(
    options.length ? 'corner' : edge && !edge.onFold ? 'edge' : 'piece',
  );
  const [kind, setKind] = useState<AllowanceCorner | undefined>(
    initial.corners.find((c) => c.at === joint?.at)?.kind,
  );
  const [preserve, setPreserve] = useState(true);
  const [values, setValues] = useState({
    piece: String(initial.defaultMm),
    edge: String(edge ? edgeAllowanceWidth(initial, edge) : 0),
  });
  const [pad, setPad] = useState<number>();
  const [right, setRight] = useState(false);
  const result = useMemo(() => {
    let profile: AllowanceProfile = initial;
    if (scope === 'corner' && joint) {
      const corners = initial.corners.filter((c) => c.at !== joint.at);
      if (kind) corners.push({ at: joint.at, kind });
      profile = { ...initial, corners };
    } else if (scope !== 'corner') {
      const mm = Number(values[scope].replace(',', '.'));
      if (!values[scope].trim() || !Number.isFinite(mm) || mm < 0 || mm > 100)
        return { error: 'Enter 0–100 mm.' };
      if (scope === 'edge' && edge) {
        const edges = initial.edges.filter((e) => e.from !== edge.from || e.to !== edge.to);
        if (mm !== initial.defaultMm) edges.push({ from: edge.from, to: edge.to, mm });
        profile = { ...initial, edges };
      } else profile = { ...initial, defaultMm: mm, edges: preserve ? initial.edges : [] };
    }
    try {
      return { profile, cut: projectAllowance(stations, profile, fold).cut };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }, [scope, kind, values, initial, joint, edge, stations, fold, preserve]);
  useLayoutEffect(() => {
    const indices = scope === 'edge' ? edge?.segmentIndices : undefined;
    const section = indices?.length
      ? [...indices, (indices.at(-1)! + 1) % stations.length].map((i) => stations[i]!.pointMm)
      : undefined;
    preview(
      result.cut
        ? {
            cut: result.cut,
            section,
            caption:
              scope === 'edge' ? Number(values.edge.replace(',', '.')) + ' mm allowance' : '',
          }
        : undefined,
    );
    return () => preview(undefined);
  }, [preview, result.cut, scope, edge, stations, values.edge]);
  return (
    <div data-contour-allowance='' className='w-80 max-w-full'>
      <div className='border-b border-borderColor px-1 py-stack'>Seam allowance · mm</div>
      <div className='flex border-b border-borderColor'>
        {(['piece', 'edge', 'corner'] as const).map((s) => (
          <Command
            key={s}
            pressed={s === scope}
            disabled={s === 'corner' ? !options.length : s === 'edge' && (!edge || edge.onFold)}
            onClick={() => {
              setPad(undefined);
              setScope(s);
            }}
          >
            {s}
          </Command>
        ))}
        <div className='ml-auto' />
        <Command onClick={close}>Cancel</Command>
      </div>
      {scope === 'corner' ? (
        <div className='grid grid-cols-2'>
          <Command pressed={!kind} onClick={() => setKind(undefined)}>
            Automatic
          </Command>
          {options.map((o) => (
            <Command key={o} pressed={kind === o} onClick={() => setKind(o)}>
              {allowanceCornerNames[o]}
            </Command>
          ))}
        </div>
      ) : (
        <div className='flex items-center justify-between gap-1 py-stack'>
          <span className='px-1 text-labelColor'>
            {scope === 'piece' ? 'Default except folds' : 'Selected edge'}
          </span>
          <Fields
            floating
            items={[
              {
                label: 'Width',
                value: values[scope],
                update: (t) => setValues({ ...values, [scope]: t }),
              },
            ]}
            pad={pad}
            onPad={setPad}
            touch={touch}
            right={right}
            flip={() => setRight(!right)}
          />
        </div>
      )}
      {scope === 'piece' && initial.edges.length > 0 && (
        <div className='pb-1'>
          <Command pressed={preserve} onClick={() => setPreserve(!preserve)}>
            {preserve ? 'Keep' : 'Replace'} custom widths · {initial.edges.length}
          </Command>
          <div className='px-1 text-labelColor'>
            {preserve
              ? 'Custom edges keep their widths.'
              : 'All non-fold edges will use this width.'}
          </div>
        </div>
      )}
      {result.error && (
        <div role='alert' className='p-2 text-error'>
          {result.error}
        </div>
      )}
      <div className='flex justify-between border-t border-borderColor pt-1'>
        {fixture.allowanceProfiles?.has(id) ? (
          <Command onClick={() => keep()}>Restore original</Command>
        ) : (
          <span className='self-center px-1 text-labelColor'>Rebuild cut outline</span>
        )}
        <Command main disabled={!result.profile} onClick={() => keep(result.profile)}>
          {scope === 'corner' ? 'Keep corner' : 'Keep width'}
        </Command>
      </div>
    </div>
  );
}
