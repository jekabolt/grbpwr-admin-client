import { useMemo } from 'react';
import { labelAnchor } from 'lib/nesting/render/label-fit';
import { AUTHORED_TEXT_HEIGHT_MM } from 'lib/pattern-import/manifest/authored-text';
import type { PtMm } from 'lib/pattern-import/types';
import { SHEET_INK, ptsAttr, vy } from '../sheet-viewport';
import type {
  CadTablePieceFeatureLayer,
  CadTablePieceFeatures,
} from './cad-table-piece-features-v1';

import { cadTableNotchGroupAnchors, cadTableNotchSegments, scaleCadTableNotch, type CadTableNotch } from './cad-table-notch-display-v1';

const NOTCH_LENGTH_PX = 10;

export type CadTableNotchDisplay = Readonly<{
  showAllowance: boolean;
  selectedId?: string;
  pairedId?: string;
  resolveId?: (notch: CadTableNotch) => string;
  label?: string;
  onSelect: (id: string) => void;
}>;

export function grainlineArrow(from: PtMm, to: PtMm, unit: number) {
  const x = to.x - from.x;
  const y = to.y - from.y;
  const span = Math.hypot(x, y);
  if (!span) return '';
  const length = Math.min(7 * unit, span * 0.26);
  const dx = x * length / span;
  const dy = y * length / span;
  return ptsAttr([
    { x: to.x - dx - dy * 0.45, y: to.y - dy + dx * 0.45 },
    to,
    { x: to.x - dx + dy * 0.45, y: to.y - dy - dx * 0.45 },
  ]);
}

export function CadTablePieceFeatureMarks({
  features,
  hiddenLayers,
  unit,
  materialRings,
  notchDisplay,
  cutQuantityLabel,
}: Readonly<{
  features: CadTablePieceFeatures;
  hiddenLayers: ReadonlySet<CadTablePieceFeatureLayer>;
  unit: number;
  materialRings: readonly (readonly PtMm[])[];
  notchDisplay?: CadTableNotchDisplay;
  cutQuantityLabel?: string;
}>) {
  const {
    grain,
    grainDirected,
    internal,
    fold,
    savedFoldAxes,
    seamAllowance,
    notches,
    drills,
    pointMarks,
    textMarks,
    pieceLabel,
    materialLabel,
  } = features;
  const notchAllowance = notchDisplay ? seamAllowance : undefined;
  const showNotchAllowance = notchDisplay?.showAllowance ?? false;
  const notchPaths = useMemo(() => {
    const groups = cadTableNotchGroupAnchors(notches);
    return notches.map((notch) => {
      const group = notch.authoredGroup && groups.get(notch.authoredGroup.groupId);
      const [a, b] = notch.seg;
      const anchor = group?.anchor ?? a;
      return {
        notch,
        anchor,
        strokeLength: group?.strokeLength ?? Math.hypot(b.x - a.x, b.y - a.y),
        paths: cadTableNotchSegments(notch.seg, notchAllowance, showNotchAllowance, anchor, notch),
      };
    });
  }, [notches, notchAllowance, showNotchAllowance]);
  const firstRing = materialRings[0];
  const foldAxes = [
    ...(fold ? [{ foldKey: undefined, a: fold.a, b: fold.b }] : []),
    ...(savedFoldAxes ?? []),
  ];
  const showName = !hiddenLayers.has('pieceLabel') && !!pieceLabel;
  const showMaterial = !hiddenLayers.has('materialLabel') && !!materialLabel;
  const anchor = firstRing && (showName || showMaterial) ? labelAnchor(firstRing) : null;
  return (
    <g fill='none' aria-hidden={notchDisplay ? undefined : true} pointerEvents='none'>
      {!hiddenLayers.has('seamAllowance') && seamAllowance ? (
        <path
          data-cad-zero-connect-seam-allowance=''
          data-cad-seam-allowance-cut-path={seamAllowance.cutPathId}
          data-cad-seam-allowance-sewing-path={seamAllowance.sewingPathId}
          d={`M ${ptsAttr(seamAllowance.cut)} Z M ${ptsAttr(seamAllowance.sewing)} Z`}
          fill={SHEET_INK.mut}
          fillOpacity='0.26'
          fillRule='evenodd'
        />
      ) : null}
      {!hiddenLayers.has('grain') && grain ? (
        <g stroke={SHEET_INK.blue} pointerEvents='none'>
          <line
            data-cad-zero-connect-grainline=''
            pointerEvents='none'
            x1={grain.a.x}
            y1={vy(grain.a.y)}
            x2={grain.b.x}
            y2={vy(grain.b.y)}
            strokeWidth='1.25'
            vectorEffect='non-scaling-stroke'
          />
          <polyline data-grainline-arrow='end' points={grainlineArrow(grain.a, grain.b, unit)}
            strokeWidth='1.4' strokeLinecap='round' strokeLinejoin='round' vectorEffect='non-scaling-stroke' />
          {!grainDirected && (
            <polyline data-grainline-arrow='start' points={grainlineArrow(grain.b, grain.a, unit)}
              strokeWidth='1.4' strokeLinecap='round' strokeLinejoin='round' vectorEffect='non-scaling-stroke' />
          )}
        </g>
      ) : null}
      {!hiddenLayers.has('internal') &&
        internal.map(({ pts, closed }, index) => (
          <polyline
            key={index}
            data-cad-zero-connect-internal=''
            points={ptsAttr(closed && pts.length ? [...pts, pts[0]!] : pts)}
            stroke={SHEET_INK.ink}
            strokeDasharray='2 3'
            vectorEffect='non-scaling-stroke'
          />
        ))}
      {!hiddenLayers.has('fold') &&
        foldAxes.map(({ foldKey, a, b }) => (
          <line
            key={foldKey ?? 'pattern-fold'}
            data-cad-zero-connect-fold=''
            data-cad-saved-fold-key={foldKey}
            x1={a.x}
            y1={vy(a.y)}
            x2={b.x}
            y2={vy(b.y)}
            stroke={SHEET_INK.green}
            strokeDasharray='7 3 2 3'
            strokeWidth='1.5'
            vectorEffect='non-scaling-stroke'
          />
        ))}
      {!hiddenLayers.has('notches') && notchPaths.map(({ notch, anchor, strokeLength, paths }, index) => {
        const id = notchDisplay?.resolveId?.(notch) ?? notch.markId;
        const primary = !!id && id === notchDisplay?.selectedId;
        const paired = !!id && id === notchDisplay?.pairedId;
        const selected = primary || paired;
        const selectable = !!id && !!notchDisplay;
        const scale =
          notchDisplay && strokeLength > 0 ? (NOTCH_LENGTH_PX * unit) / strokeLength : 1;
        const glyphs = paths.map(({ segment, edge }) => {
          const points = ptsAttr(scaleCadTableNotch(segment, scale, {
            x: anchor.x + segment[0].x - notch.seg[0].x,
            y: anchor.y + segment[0].y - notch.seg[0].y,
          }));
          return { edge, points };
        });
        return (
          <g key={notch.markId ?? index} data-cad-pattern-notch={id} data-cad-pattern-mark={notch.markId}
            data-notch-link-side={paired ? 'match' : primary && notchDisplay?.pairedId ? 'source' : undefined}
            role={selectable ? 'button' : undefined} aria-hidden={selectable ? false : undefined}
            aria-label={selectable ? notchDisplay.label ?? 'Select Notch' : undefined}
            aria-pressed={selectable ? selected : undefined}
            tabIndex={selectable ? 0 : undefined} className={selectable ? 'outline-none focus-visible:brightness-75' : undefined}
            onKeyDown={selectable ? (event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              event.stopPropagation();
              notchDisplay.onSelect(id);
            } : undefined}
          >
            {selectable && glyphs.map(({ edge, points }) =>
              <polyline key={edge} points={points} stroke='transparent' strokeWidth={12}
                pointerEvents='stroke' vectorEffect='non-scaling-stroke' />
            )}
            {notchDisplay && glyphs.map(({ edge, points }) =>
              <polyline key={edge} points={points} stroke='var(--color-bgColor)'
                strokeWidth={selected ? 6 : 5} strokeLinecap='round' vectorEffect='non-scaling-stroke' />
            )}
            {glyphs.map(({ edge, points }) =>
              <polyline key={edge} points={points} data-cad-zero-connect-notch='' data-notch-edge={edge}
                stroke={paired || (primary && notchDisplay?.pairedId) ? 'var(--color-highlightColor)' :
                  selected ? '#9a5d00' : notchDisplay ? SHEET_INK.red : SHEET_INK.ink}
                strokeWidth={selected ? 3 : notchDisplay ? 2 : 1.75} strokeLinecap='round'
                vectorEffect='non-scaling-stroke' />
            )}
          </g>
        );
      })}
      {!hiddenLayers.has('drills') &&
        drills.map(({ at }, index) => (
          <circle
            key={index}
            data-cad-zero-connect-drill=''
            cx={at.x}
            cy={vy(at.y)}
            r={2.5 * unit}
            stroke={SHEET_INK.ink}
            strokeWidth='1.25'
            vectorEffect='non-scaling-stroke'
          />
        ))}
      {!hiddenLayers.has('pointMarks') &&
        pointMarks?.map(({ kind, at }, index) => (
          <circle
            key={index}
            data-cad-zero-connect-construction-point={kind}
            cx={at.x}
            cy={vy(at.y)}
            r={1.75 * unit}
            fill={kind === 'draft-point' ? SHEET_INK.blue : 'none'}
            stroke={SHEET_INK.blue}
            vectorEffect='non-scaling-stroke'
          />
        ))}
      {!hiddenLayers.has('textMarks') &&
        textMarks?.map(({ at, text }, index) => (
          <text
            key={index}
            data-cad-zero-connect-text-mark=''
            x={at.x}
            y={vy(at.y)}
            fontSize={AUTHORED_TEXT_HEIGHT_MM}
            fill={SHEET_INK.ink}
          >
            {text}
          </text>
        ))}
      {anchor ? (
        <text
          x={anchor.x}
          y={vy(anchor.y)}
          textAnchor='middle'
          fontSize={12 * unit}
          fill={SHEET_INK.ink}
          stroke='var(--color-bgColor)'
          strokeWidth={3 * unit}
          strokeLinejoin='round'
          paintOrder='stroke'
          pointerEvents='none'
        >
          {showName ? <tspan data-cad-zero-connect-piece-label=''>{pieceLabel}</tspan> : null}
          {showName && cutQuantityLabel && (
            <tspan data-cad-zero-connect-piece-quantity='' x={anchor.x} dy={13 * unit}
              fontSize={10 * unit} fill={SHEET_INK.mut}>{cutQuantityLabel}</tspan>
          )}
          {showMaterial ? (
            <tspan
              data-cad-zero-connect-material-label=''
              x={anchor.x}
              dy={showName ? 13 * unit : 0}
              fontSize={10 * unit}
              fill={SHEET_INK.mut}
            >
              {materialLabel}
            </tspan>
          ) : null}
        </text>
      ) : null}
    </g>
  );
}
