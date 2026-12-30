import type { AllowancePick } from './allowance-pick';
import { useLayoutEffect, useCallback, useMemo, useState } from 'react';
import { Button, Input, Select, ViewSwitch } from 'ui';
import {
  allowanceCornerNames,
  allowanceCornerOptions,
  allowanceCornerWidths,
  initialAllowanceProfile,
  type AllowanceCorner,
  type AllowanceProfile,
} from '../seam-allowance';
import { gradeNumber } from './rules';
import { gridLabel } from './height-grid';
import { strip } from './panels';
import { allowanceRuns } from './allowance-runs';
import { type AllowanceRule } from './allowance-rule';
import { AllowanceMatchRequired, type AllowanceConfirmation } from './allowance-match';
import { UnmatchedAllowanceNotch } from './allowance-stations';
import { AllowanceChoices, AllowanceNotchReview, NotchDecision } from './allowance-choices';
import { previewAllowance, AllowanceNotchDecision, type NotchApproval } from './allowance';
import type { GradeEditPreview, PieceGrading } from './operations';
import { GradeInterval } from './facing-editor';

type Props = {
  model: PieceGrading;
  artwork: ReadonlyMap<string, import('../fixture').GradeArtwork>;
  physicalArtwork?: import('../fixture').GradeArtwork;
  active: string;
  enabled: boolean;
  onBack: () => void;
  onSize: (size: string) => void;
  onPick: (pick?: AllowancePick) => void;
  onPreview: (preview: GradeEditPreview) => void;
};
export function AllowanceEditor(props: Props) {
  const { model, active } = props;
  const { sheet } = model;
  const sizes = sheet.sizes.filter(
    (s) => s !== (sheet.projectSize ?? sheet.base) && model.rings.has(s),
  );
  const size = sizes.includes(active) ? active : '';
  const header = (
    <>
      <Button size='xs' type='button' variant='underline' onClick={props.onBack}>
        ‹ LAYERS
      </Button>
      <span>Size</span>
      {sizes.length ? (
        <Select
          native
          className='w-auto max-w-36'
          aria-label='Allowance size'
          value={size}
          onChange={(e) => props.onSize(e.target.value)}
        >
          {!size && (
            <option value='' disabled>
              Choose size
            </option>
          )}
          {sizes.map((s) => (
            <option key={s} value={s}>
              {gridLabel(sheet, s)}
            </option>
          ))}
        </Select>
      ) : (
        <span>Grade the piece first.</span>
      )}
    </>
  );
  return size ? (
    <AllowanceFields key={size} {...props} active={size} header={header} />
  ) : (
    <div className={strip}>{header}</div>
  );
}

function AllowanceFields({
  model,
  physicalArtwork,
  artwork,
  active: size,
  enabled,
  onPreview,
  onPick,
  header,
}: Props & { header: React.ReactNode }) {
  const { sheet, fixture } = model;
  const prior = sheet.rows.find((r) => r.size === size)?.allowance;
  const cut = model.rings.get(size)!.outline;
  const seam = fixture.gradeArtwork?.get(sheet.pieceId)?.get(size)?.sewing;
  const layout = useMemo(
    () =>
      seam?.length
        ? allowanceRuns(seam, prior?.master === 'sewing' ? prior.profile : undefined)
        : undefined,
    [seam, prior],
  );
  const [master, setMaster] = useState<AllowanceRule['master']>(
    prior?.master ?? (layout ? 'independent' : 'cut'),
  );
  const [initial] = useState<AllowanceProfile>(() =>
    prior?.master === 'sewing'
      ? prior.profile
      : prior?.master === 'cut'
        ? { defaultMm: prior.mm, edges: [], corners: [] }
        : layout
          ? initialAllowanceProfile(layout, undefined, cut)
          : { defaultMm: 0, edges: [], corners: [] },
  );
  const [width, setWidth] = useState(
    prior?.master === 'cut' ? String(prior.mm) : layout ? String(initial.defaultMm) : '',
  );
  const [index, setIndex] = useState(0);
  const [edges, setEdges] = useState<Record<string, string>>(() =>
    Object.fromEntries(initial.edges.map((e) => [e.from, String(e.mm)])),
  );
  const [corners, setCorners] = useState<Record<string, AllowanceCorner | ''>>(() =>
    Object.fromEntries(initial.corners.map((c) => [c.at, c.kind])),
  );
  const [error, setError] = useState<string | UnmatchedAllowanceNotch>('');
  const review =
    error instanceof UnmatchedAllowanceNotch &&
    fixture.gradeArtwork
      ?.get(sheet.pieceId)
      ?.get(size)
      ?.features?.notches.find(
        (n, i) => i === error.index && n.at.x === error.at.x && n.at.y === error.at.y,
      )?.at;
  const message = error instanceof UnmatchedAllowanceNotch ? error.message : error;
  const [selected, setSelected] = useState<AllowanceConfirmation>();
  const confirmation = selected?.review.source === model ? selected : undefined;
  const select = useCallback((index: number) => {
    setIndex(index);
    setError('');
  }, []);
  const [approval, setApproval] = useState<NotchApproval>();
  const pending =
    approval?.review.source === model && approval.review.size === size ? approval : undefined;
  const question = pending?.review.questions.find((q) => !pending.accepted.has(q.index));
  const picking = master === 'sewing' && !confirmation;
  useLayoutEffect(() => {
    if (!picking || !layout) return;
    onPick({ size, edges: layout.edges, index, select, question, proposed: pending?.review.cut });
    return () => onPick(undefined);
  }, [picking, layout, size, index, select, onPick, question, pending]);
  const edge = layout?.edges[index];
  const corner = layout?.corners[index];
  const blocked = !enabled || size === sheet.base || sheet.locked.includes(size) || sheet.constant;
  const mm = gradeNumber(width);
  const profile: AllowanceProfile = {
    ...initial,
    defaultMm: mm !== undefined && mm >= 0 && mm <= 100 ? mm : 0,
    edges: [],
    corners: [],
  };
  let invalid = '';
  for (const e of layout?.edges ?? []) {
    const value = edges[e.from];
    if (value?.trim()) {
      const n = gradeNumber(value);
      if (n === undefined || n < 0 || n > 100) invalid = 'Edge width must be 0–100 mm.';
      else profile.edges.push({ from: e.from, to: e.to, mm: n });
    }
    const kind = corners[e.from];
    if (kind) profile.corners.push({ at: e.from, kind });
  }
  function options(c: NonNullable<typeof corner>) {
    if (!layout || !c.editable) return [];
    const { before, after } = allowanceCornerWidths(layout, c, profile);
    return allowanceCornerOptions(before, after);
  }
  function submit() {
    preview();
  }
  function preview(accepted?: NotchApproval) {
    try {
      if (
        master !== 'independent' &&
        (mm === undefined || mm < 0 || mm > 100 || (master === 'cut' && !mm))
      )
        throw new Error('Review the width in mm. Maximum 100 mm.');
      if (master === 'sewing') {
        if (invalid) throw new Error(invalid);
        for (const c of layout?.corners ?? []) {
          const kind = corners[c.at];
          if (kind && !options(c).includes(kind))
            throw new Error('Review the corner at edge ' + (layout!.corners.indexOf(c) + 1) + '.');
        }
      }
      onPreview(
        previewAllowance(
          model,
          size,
          master === 'cut'
            ? { master, mm: mm! }
            : master === 'sewing'
              ? { master, profile }
              : { master },
          physicalArtwork,
          confirmation,
          accepted,
        ),
      );
    } catch (e) {
      if (e instanceof AllowanceNotchDecision) {
        setError('');
        setApproval({ review: e, accepted: new Set() });
        return;
      }
      if (e instanceof AllowanceMatchRequired) {
        setError('');
        setSelected({ review: e, picks: new Map() });
        return;
      }
      setError(
        e instanceof UnmatchedAllowanceNotch ? e : e instanceof Error ? e.message : String(e),
      );
    }
  }
  if (pending && question)
    return (
      <NotchDecision
        approval={pending}
        question={question}
        disabled={!!blocked}
        error={message}
        onBack={() => {
          setError('');
          setApproval(undefined);
        }}
        onKeep={() => {
          const accepted = new Set(pending.accepted).add(question.index);
          const next = { review: pending.review, accepted };
          if (accepted.size === pending.review.questions.length) preview(next);
          else setApproval(next);
        }}
      />
    );
  if (confirmation)
    return (
      <AllowanceChoices
        artwork={artwork.get(size)}
        value={confirmation}
        error={message}
        disabled={!!blocked}
        onChange={(next) => {
          setError('');
          setSelected(next);
        }}
        onBack={() => {
          setError('');
          setSelected(undefined);
        }}
        onPreview={submit}
      />
    );
  return (
    <div
      data-allowance-fields=''
      className='grid gap-3 p-3 text-small'
      onChange={() => setError('')}
    >
      <div className='flex flex-wrap items-center gap-2'>{header}</div>
      <div className='flex flex-wrap items-center gap-3'>
        <ViewSwitch<AllowanceRule['master']>
          label='Allowance driver'
          options={[
            { value: 'cut', label: 'CUT' },
            ...(layout
              ? [
                  { value: 'sewing' as const, label: 'SEWING' },
                  { value: 'independent' as const, label: 'INDEPENDENT' },
                ]
              : []),
          ]}
          value={master}
          onChange={(v) => {
            setError('');
            setMaster(v);
          }}
        />
        {master !== 'independent' && (
          <label className='flex items-center gap-1'>
            {master === 'cut' ? 'Seam allowance' : 'Default width'}
            <Input
              className='w-16'
              aria-label='Allowance width (mm)'
              inputMode='decimal'
              value={width}
              onChange={(e) => setWidth(e.target.value)}
            />{' '}
            mm
          </label>
        )}
        <span className='text-labelColor'>
          {!layout
            ? 'Create sewing inside cut'
            : master === 'independent'
              ? 'Keep both contours'
              : master === 'cut'
                ? 'Keep the cut and move the stitching'
                : 'Select a stitching line'}
        </span>
      </div>
      {master === 'sewing' && layout && edge && (
        <div className='flex flex-wrap items-center gap-3'>
          <GradeInterval model={model} size={size} points={edge.points} />
          <label className='flex items-center gap-1'>
            EDGE
            <Select
              native
              className='w-auto max-w-48'
              aria-label='Allowance edge'
              value={index}
              onChange={(e) => select(Number(e.target.value))}
            >
              {layout.edges.map((e, i) => (
                <option key={e.from} value={i}>
                  {i + 1} · {e.length.toFixed(2)} mm{edges[e.from] || corners[e.from] ? ' *' : ''}
                </option>
              ))}
            </Select>
          </label>
          <label className='flex items-center gap-1'>
            WIDTH
            <Input
              className='w-16'
              inputMode='decimal'
              aria-label='Edge width (mm)'
              placeholder={width}
              value={edges[edge.from] ?? ''}
              onChange={(e) => setEdges({ ...edges, [edge.from]: e.target.value })}
            />{' '}
            mm
          </label>
          {corner && (
            <label className='flex items-center gap-1'>
              START CORNER
              <Select
                native
                className='w-auto max-w-36'
                aria-label='Allowance corner'
                value={corners[corner.at] ?? ''}
                onChange={(e) =>
                  setCorners({ ...corners, [corner.at]: e.target.value as AllowanceCorner | '' })
                }
              >
                <option value=''>Auto</option>
                {Object.entries(allowanceCornerNames).map(([v, name]) => (
                  <option
                    key={v}
                    value={v}
                    disabled={!options(corner).includes(v as AllowanceCorner)}
                  >
                    {name}
                  </option>
                ))}
              </Select>
            </label>
          )}
        </div>
      )}
      {blocked && <span>Choose Edit and an unlocked size.</span>}
      {message && !review && (
        <span className='text-error' role='alert'>
          {message}
        </span>
      )}
      <Button
        type='button'
        variant='main'
        size='xs'
        disabled={
          blocked || (master === 'independent' && (!prior || prior.master === 'independent'))
        }
        onClick={submit}
      >
        PREVIEW ALLOWANCE
      </Button>
      {review && <AllowanceNotchReview model={model} size={size} at={review} />}
    </div>
  );
}
