import { Euler, Matrix4 } from 'three';
import { useCallback, useMemo, useRef, useState } from 'react';
import { rotatePlacementWorld } from 'components/managers/lekalo/vendor/components/cloth-simulation-spike/saved-generic-durable-physical-host-v1';
import type { SavedGenericObservedSourceGeometryV1 } from 'components/managers/lekalo/vendor/components/cloth-simulation-spike/saved-generic-observed-source-geometry-v1';
import type {
  MeasurementSurfacePatternPieceOverlayV1,
  MeasurementSurfacePhysicalPlacementEditV1,
} from 'components/managers/lekalo/vendor/components/shared/measurement-watertight-surface-v1-stage';
import type { DxfGarmentExplicitPiecePlacementV1 } from 'lib/cloth/domain/dxf-garment-assembly-explicit-placement-stage-v1';
import type { SavedFullAssemblyTablePiecePlacementV1 } from 'components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/saved-full-assembly-generic-first-authoring-v1';

type Geometry = SavedGenericObservedSourceGeometryV1;
type Placement = DxfGarmentExplicitPiecePlacementV1;
type Point = Placement['translationM'];
export type FittingTool = 'select' | 'move' | 'depth' | 'rotate';
type Axis = 'x' | 'y' | 'z';
type DraftSource = Readonly<{
  key: string;
  scopeKey: string;
  geometry: Geometry;
  placements: readonly Placement[];
}>;

export function fittingPlacementRotationDegreesV1({ rotationRowMajor: r }: Placement): Point {
  const { x, y, z } = new Euler().setFromRotationMatrix(
    new Matrix4().set(r[0], r[1], r[2], 0, r[3], r[4], r[5], 0, r[6], r[7], r[8], 0, 0, 0, 0, 1),
    'ZYX',
  );
  return [(x * 180) / Math.PI, (y * 180) / Math.PI, (z * 180) / Math.PI];
}

export function setFittingPlacementAxisV1(
  piece: Placement,
  tool: Exclude<FittingTool, 'select'>,
  index: 0 | 1 | 2,
  value: number,
): Placement {
  if (!Number.isFinite(value)) return piece;
  if (tool !== 'rotate') {
    const next = [...piece.translationM] as [number, number, number];
    if (Math.abs(value - next[index] * 1000) < 0.0005) return piece;
    next[index] = value / 1000 || 0;
    return { ...piece, translationM: next };
  }
  const degrees = [...fittingPlacementRotationDegreesV1(piece)] as [number, number, number];
  if (Math.abs((value - degrees[index]) % 360) < 0.0005) return piece;
  degrees[index] = value % 360;
  const [x, y, z] = degrees.map((angle) => (angle * Math.PI) / 180) as [number, number, number];
  const r = new Matrix4().makeRotationFromEuler(new Euler(x, y, z, 'ZYX')).elements;
  return {
    ...piece,
    rotationRowMajor: [
      r[0] || 0,
      r[4] || 0,
      r[8] || 0,
      r[1] || 0,
      r[5] || 0,
      r[9] || 0,
      r[2] || 0,
      r[6] || 0,
      r[10] || 0,
    ],
  };
}

const IDENTITY_ROTATION = [1, 0, 0, 0, 1, 0, 0, 0, 1] as const;

export function createCadWorkbenchInitialPlacementV1(
  source: Geometry,
  bodyPositionsM: Float32Array,
): readonly SavedFullAssemblyTablePiecePlacementV1[] {
  const minimum = [Infinity, Infinity, Infinity];
  const maximum = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < bodyPositionsM.length; i++) {
    const axis = i % 3;
    const value = bodyPositionsM[i]!;
    minimum[axis] = Math.min(minimum[axis]!, value);
    maximum[axis] = Math.max(maximum[axis]!, value);
  }
  if (![...minimum, ...maximum].every(Number.isFinite)) return [];
  const centerY = minimum[1]! + (maximum[1]! - minimum[1]!) * 0.63;
  const frontZ = maximum[2]! + 0.08;
  const sideWidths = [0.07, 0.07];

  return source.pieces.map(({ pieceId, pieceLineKey, contours }, index) => {
    const contour = contours.find(({ role }) => role !== 'hole')!;
    const xs = contour.vertices.map(({ positionM }) => positionM[0]);
    const ys = contour.vertices.map(({ positionM }) => positionM[1]);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const centerX = (minX + maxX) / 2;
    const middleY = (Math.min(...ys) + Math.max(...ys)) / 2;
    const distance = ({ positionM }: (typeof contour.vertices)[number]) =>
      Math.hypot(positionM[0] - centerX, positionM[1] - middleY);
    const pivot = contour.vertices.reduce((a, b) => (distance(a) <= distance(b) ? a : b));
    const side = index % 2;
    const width = maxX - minX;
    const targetX =
      side === 0
        ? minimum[0]! - sideWidths[0]! - width / 2
        : maximum[0]! + sideWidths[1]! + width / 2;
    sideWidths[side] = sideWidths[side]! + width + 0.03;
    return {
      pieceId,
      pieceLineKey,
      pivot: {
        contourId: contour.contourId,
        vertexId: pivot.vertexId,
        positionMm: pivot.positionMm,
        positionM: pivot.positionM,
      },
      rotationRowMajor: IDENTITY_ROTATION,
      translationM: [
        targetX + pivot.positionM[0] - centerX,
        centerY + pivot.positionM[1] - middleY,
        frontZ,
      ],
    };
  });
}

export function editCadWorkbenchFittingPlacementV1(
  geometry: Geometry,
  placements: readonly Placement[],
  edit: MeasurementSurfacePhysicalPlacementEditV1,
): readonly Placement[] {
  let changed = false;
  const next = placements.map((piece) => {
    const exact = geometry.pieces.find(({ pieceId }) => pieceId === piece.pieceId);
    if (!exact) return piece;
    if (edit.kind === 'rotate-piece-world') {
      if (
        edit.pieceId !== piece.pieceId ||
        edit.pieceLineKey !== exact.pieceLineKey ||
        !Number.isFinite(edit.degrees) ||
        edit.degrees % 360 === 0
      )
        return piece;
      changed = true;
      return {
        ...piece,
        rotationRowMajor: rotatePlacementWorld(piece.rotationRowMajor, edit.axis, edit.degrees),
      };
    }
    const target = edit.pieces.find(
      ({ pieceId, pieceLineKey }) =>
        pieceId === piece.pieceId && pieceLineKey === exact.pieceLineKey,
    )?.translationM;
    if (
      !target ||
      !target.every(Number.isFinite) ||
      target.every((value, i) => value === piece.translationM[i])
    )
      return piece;
    changed = true;
    const [x, y, z] = target;
    return { ...piece, translationM: [x || 0, y || 0, z || 0] as Point };
  });
  return changed ? next : placements;
}

export function useCadWorkbenchFittingDraftV1(source: DraftSource | null, editable: boolean) {
  const [tool, setTool] = useState<FittingTool>('select');
  const [axis, setAxis] = useState<Axis>('y');
  const [selection, setSelection] = useState<{ key: string; pieceKey: string } | null>(null);
  const [history, setHistory] = useState<{
    key: string;
    cursor: number;
    base: readonly Placement[];
    changes: readonly (readonly Placement[])[];
  } | null>(null);
  const current = useRef({ source, editable });
  current.current = { source, editable };
  const entry = source && history?.key === source.key ? history : null;
  const draft = entry && entry.cursor > 0 ? entry.changes[entry.cursor - 1] : undefined;
  const placements = draft ?? entry?.base ?? source?.placements;
  const updatePlacements = useCallback(
    (update: (base: DraftSource, latest: readonly Placement[]) => readonly Placement[]) => {
      const { source: base } = current.current;
      if (!base) return;
      setHistory((previous) => {
        const entry = previous?.key === base.key ? previous : null;
        const cursor = entry?.cursor ?? 0;
        const original = entry?.base ?? base.placements;
        const latest = (cursor > 0 ? entry?.changes[cursor - 1] : null) ?? original;
        const next = update(base, latest);
        if (next === latest) return previous;
        const changes = [...(entry?.changes.slice(0, cursor) ?? []), next];
        return { key: base.key, cursor: changes.length, base: original, changes };
      });
    },
    [],
  );
  const change = useCallback(
    (operation: MeasurementSurfacePhysicalPlacementEditV1) => {
      if (!current.current.editable) return;
      updatePlacements((base, placements) =>
        editCadWorkbenchFittingPlacementV1(base.geometry, placements, operation),
      );
    },
    [updatePlacements],
  );
  const replacePlacements = useCallback(
    (placements: readonly Placement[]) => {
      updatePlacements(() => placements);
    },
    [updatePlacements],
  );
  const setExactAxis = useCallback(
    (pieceId: string, mode: Exclude<FittingTool, 'select'>, index: 0 | 1 | 2, value: number) => {
      if (!current.current.editable) return;
      updatePlacements((_base, latest) => {
        const target = latest.find((piece) => piece.pieceId === pieceId);
        if (!target) return latest;
        const next = setFittingPlacementAxisV1(target, mode, index, value);
        return next === target ? latest : latest.map((piece) => (piece === target ? next : piece));
      });
    },
    [updatePlacements],
  );
  const step = useCallback((delta: -1 | 1) => {
    const { source: base, editable: canEdit } = current.current;
    if (!base || !canEdit) return;
    setHistory((previous) => {
      if (!previous || previous.key !== base.key) return previous;
      const cursor = previous.cursor + delta;
      return cursor >= 0 && cursor <= previous.changes.length ? { ...previous, cursor } : previous;
    });
  }, []);
  const clear = useCallback(() => {
    setHistory(null);
    setSelection(null);
  }, []);
  const select = useCallback(({ pieceKey }: { pieceKey: string }) => {
    const key = current.current.source?.key;
    if (key) setSelection({ key, pieceKey });
  }, []);
  const overlay = useMemo<MeasurementSurfacePatternPieceOverlayV1 | undefined>(() => {
    if (!source || !placements) return undefined;
    const byId = new Map(placements.map((placement) => [placement.pieceId, placement]));
    return {
      revision: source.key,
      tool: editable ? (tool === 'move' || tool === 'depth' ? 'translate' : tool) : 'select',
      dragPlane: 'view',
      physicalPlacement: {
        depthDrag: tool === 'depth',
        rotationAxis: axis.toUpperCase() as Uppercase<Axis>,
        onEdit: editable ? change : undefined,
      },
      visibility: { pieces: true, edges: true, seams: true, pins: false, thread: false },
      onSelectPiece: select,
      pieces: source.geometry.pieces.flatMap(({ pieceId, pieceLineKey, contours }, i) => {
        const physicalPlacement = byId.get(pieceId);
        const pieceKey = `${source.scopeKey}:${pieceId}:${pieceLineKey}`;
        return physicalPlacement
          ? [
              {
                pieceKey,
                scopeKey: source.scopeKey,
                pieceId,
                pieceLineKey,
                lane: 'front' as const,
                laneIndex: i,
                contours: contours.map(({ contourId, role, vertices }) => ({
                  contourId,
                  role,
                  vertices: vertices.map(({ vertexId, positionM: [x, y] }) => ({
                    vertexId,
                    pointMm: { x: x * 1000, y: y * 1000 },
                  })),
                })),
                physicalPlacement,
                selected: selection?.key === source.key && selection.pieceKey === pieceKey,
                swatchCss: null,
                transform: null,
                seams: [],
              },
            ]
          : [];
      }),
    };
  }, [axis, change, editable, placements, select, selection, source, tool]);
  return {
    tool,
    setTool,
    axis,
    setAxis,
    overlay,
    placements,
    dirty: Boolean(
      source &&
        placements &&
        placements !== source.placements &&
        placements.some((piece, index) => {
          const saved = source.placements[index];
          return (
            !saved ||
            piece.pieceId !== saved.pieceId ||
            piece.translationM.some((value, axis) => value !== saved.translationM[axis]) ||
            piece.rotationRowMajor.some((value, axis) => value !== saved.rotationRowMajor[axis])
          );
        }),
    ),

    canUndo: editable && Boolean(entry && entry.cursor > 0),
    canRedo: editable && Boolean(entry && entry.cursor < entry.changes.length),
    step,
    replacePlacements,
    setExactAxis,
    clear,
  };
}
