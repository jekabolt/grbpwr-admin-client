import type { DxfGarmentObservedBoundaryEdgeV1 } from 'components/cloth-simulation-spike/dxf-garment-observed-unsewn-edges-v1';
import {
  createContext,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import type { KeyboardEventHandler } from 'react';
import { createPortal } from 'react-dom';
import { Button, Text } from 'ui';

import type { PatternImportDxfPhaseEMeasurementUnitV1 } from 'components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/measurement-units-v1';

export const PATTERN_IMPORT_DXF_PHASE_E_CAD_WORKBENCH_SPLIT_SHELL_V1 =
  'pattern-import-dxf-phase-e-cad-workbench-split-shell/1' as const;

export type PatternImportDxfPhaseECadWorkbenchViewModeV1 =
  | 'desktop-only'
  | 'split'
  | 'mannequin-only';
export type PatternImportDxfPhaseECadWorkbenchOperationsModeV1 =
  | 'docked'
  | 'floating'
  | 'collapsed';
type WorkbenchOperationsLayoutMode = PatternImportDxfPhaseECadWorkbenchOperationsModeV1 | 'drawer';

const FITTING_VIEWS = [
  {
    mode: 'desktop-only',
    label: 'Pattern',
    legacyLabel: '2D table',
    title: 'Show the 2D pattern table',
  },
  {
    mode: 'split',
    label: 'Both',
    legacyLabel: '2D table + mannequin',
    title: 'Show the 2D table and 3D fitting',
  },
  {
    mode: 'mannequin-only',
    label: 'Fitting',
    legacyLabel: 'Mannequin',
    title: 'Show 3D fitting',
  },
] as const;

type LayoutControlProps = ComponentProps<typeof Button> & {
  editingLocked: boolean;
  disabled?: boolean;
  onClick: () => void;
};

function WorkbenchLayoutControl({
  editingLocked,
  disabled,
  onClick,
  children,
  ...appearance
}: LayoutControlProps) {
  if (!editingLocked)
    return (
      <Button {...appearance} type='button' disabled={disabled} onClick={onClick}>
        {children}
      </Button>
    );

  // The form fieldset locks native edit controls. Layout actions only change this view.
  const activate = disabled ? undefined : onClick;
  return (
    <Button {...appearance} asChild>
      <span
        role='button'
        aria-disabled={disabled || undefined}
        tabIndex={disabled ? -1 : 0}
        onClick={activate}
        onKeyDown={(event: ReactKeyboardEvent<HTMLSpanElement>) => {
          if (!activate || event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return;
          event.preventDefault();
          activate();
        }}
      >
        {children}
      </span>
    </Button>
  );
}

type MeasurementUnitContextV1 = Readonly<{
  unit: PatternImportDxfPhaseEMeasurementUnitV1;
  setUnit: (unit: PatternImportDxfPhaseEMeasurementUnitV1) => void;
}>;

const MeasurementUnitContext = createContext<MeasurementUnitContextV1 | null>(null);

export function usePatternImportDxfPhaseECadWorkbenchMeasurementUnitV1(): MeasurementUnitContextV1 | null {
  return useContext(MeasurementUnitContext);
}

const RegisterPreviewContext = createContext<(() => () => void) | null>(null);

/** Keeps its mannequin slot visible on automatic compact layout while a preview is current. */
export function useCadWorkbenchRetainMannequinPreviewV1(current: boolean) {
  const register = useContext(RegisterPreviewContext);
  const unregister = useRef<(() => void) | undefined>(undefined);
  const retain = useCallback(
    (keep: boolean) => {
      if (keep) unregister.current ??= register?.();
      else {
        unregister.current?.();
        unregister.current = undefined;
      }
    },
    [register],
  );
  useLayoutEffect(() => {
    retain(current);
  });
  useLayoutEffect(() => () => retain(false), [retain]);
  return retain;
}

export const PATTERN_IMPORT_DXF_PHASE_E_CAD_WORKBENCH_SPLIT_SHELL_CLAIMS_V1 = Object.freeze({
  existingMannequinOwnerRequired: true,
  createsMannequinRuntime: false,
  createsClothAuthority: false,
  desktopAndMannequinResizable: true,
  desktopOnlyFocusMode: true,
  mannequinOnlyFocusMode: true,
  operationsWindowDockedFloatingCollapsed: true,
  operationsWindowCollapsesToRail: true,
  operationsWindowResizable: true,
  floatingOperationsWindowMovable: true,
  floatingOperationsWindowClampedToShell: true,
  operationsWindowCreatesOperationAuthority: false,
  typedSelectionContextForwarded: true,
  selectionAuthorityRemainsCallerOwned: true,
  layoutStateSessionOnly: true,
  splitPointerChangesOnlyDuringCapturedDrag: true,
  splitSupportsKeyboard: true,
  splitHandleHoverDoesNotChangeLayout: true,
  compactLayoutMenu: true,
  redundantWorkbenchTitleRemoved: true,
  measurementUnitsAdjacentToLayout: true,
  productionReady: false,
} as const);

const DESKTOP_MIN_WIDTH = 272; // The 2D tool rail, its largest flyout and their two gaps.
const DESKTOP_PREFERRED_MIN_WIDTH = 544;
const MANNEQUIN_MIN_WIDTH = 288;
const MIN_DOCK_WIDTH = 260;
const SPLIT_TRAVEL = 48;
const DIVIDER_WIDTH = 1;
const COLLAPSED_DOCK_WIDTH = 32;
const MIN_SPLIT_TRACK_WIDTH =
  DESKTOP_MIN_WIDTH + SPLIT_TRAVEL + DIVIDER_WIDTH + MANNEQUIN_MIN_WIDTH;
const SPLIT_LIMITS = { min: 28, max: 78 };

export function clampPatternImportDxfPhaseECadWorkbenchSplitPercentV1(value: number): number {
  return Math.min(SPLIT_LIMITS.max, Math.max(SPLIT_LIMITS.min, value));
}

export function clampPatternImportDxfPhaseECadWorkbenchOperationsWidthV1(value: number): number {
  return Math.min(520, Math.max(MIN_DOCK_WIDTH, value));
}

export function resolvePatternImportDxfPhaseECadWorkbenchLayoutV1(
  availableWidth: number | null,
  view: PatternImportDxfPhaseECadWorkbenchViewModeV1,
  operations: WorkbenchOperationsLayoutMode,
  dockWidth: number,
  splitPercent: number,
  retainPreview = false,
  reserveCollapsedRail = true,
) {
  const railWidth = operations === 'collapsed' && reserveCollapsedRail ? COLLAPSED_DOCK_WIDTH : 0;
  const canSplit = availableWidth === null || availableWidth - railWidth >= MIN_SPLIT_TRACK_WIDTH;
  const compactView = retainPreview ? 'mannequin-only' : 'desktop-only';
  const viewMode = view === 'split' && !canSplit ? compactView : view;
  const workspaceMinimum =
    viewMode === 'split' ? MIN_SPLIT_TRACK_WIDTH : Math.max(DESKTOP_MIN_WIDTH, MANNEQUIN_MIN_WIDTH);
  const inlineDockLimit =
    availableWidth === null ? dockWidth : availableWidth - workspaceMinimum - DIVIDER_WIDTH;
  // The dock opens inside the workspace on narrower screens, where reserving its width would
  // either make the splitter immovable or hide the canvas and its tools.
  const compactDock = operations === 'docked' && inlineDockLimit < MIN_DOCK_WIDTH;
  const docked = operations === 'docked' && !compactDock;
  const inlineDockWidth = docked ? Math.min(dockWidth, inlineDockLimit) : dockWidth;
  const trackWidth =
    availableWidth === null
      ? null
      : availableWidth - railWidth - (docked ? inlineDockWidth + DIVIDER_WIDTH : 0);
  let splitLimits = SPLIT_LIMITS;
  if (viewMode === 'split' && trackWidth !== null) {
    const max = Math.min(
      SPLIT_LIMITS.max,
      ((trackWidth - MANNEQUIN_MIN_WIDTH - DIVIDER_WIDTH) / trackWidth) * 100,
    );
    const minimumWidth = Math.max(
      DESKTOP_MIN_WIDTH,
      Math.min(DESKTOP_PREFERRED_MIN_WIDTH, (max / 100) * trackWidth - SPLIT_TRAVEL),
    );
    splitLimits = {
      min: Math.max(SPLIT_LIMITS.min, (minimumWidth / trackWidth) * 100),
      max,
    };
  }
  return {
    canSplit,
    viewMode,
    compactDock,
    inlineDockWidth,
    splitLimits,
    splitPercent: Math.min(splitLimits.max, Math.max(splitLimits.min, splitPercent)),
  };
}

export function resolvePatternImportDxfPhaseECadWorkbenchSplitFromPointerV1(
  clientX: number,
  shellLeft: number,
  shellWidth: number,
): number {
  const percent = ((clientX - shellLeft) / shellWidth) * 100;
  return clampPatternImportDxfPhaseECadWorkbenchSplitPercentV1(percent);
}

export function resolvePatternImportDxfPhaseECadWorkbenchSplitFromDragV1(
  startPercent: number,
  deltaClientX: number,
  trackWidth: number,
): number {
  if (!Number.isFinite(trackWidth) || trackWidth <= 0)
    return clampPatternImportDxfPhaseECadWorkbenchSplitPercentV1(startPercent);
  const deltaPercent = (deltaClientX / trackWidth) * 100;
  return clampPatternImportDxfPhaseECadWorkbenchSplitPercentV1(startPercent + deltaPercent);
}

export function resolvePatternImportDxfPhaseECadWorkbenchOperationsWidthFromPointerV1(
  clientX: number,
  shellRight: number,
): number {
  return clampPatternImportDxfPhaseECadWorkbenchOperationsWidthV1(shellRight - clientX);
}

export type PatternImportDxfPhaseECadWorkbenchFloatingPositionV1 = Readonly<{
  x: number;
  y: number;
}>;

export function resolvePatternImportDxfPhaseECadWorkbenchFloatingPositionV1(
  x: number,
  y: number,
  contentWidth: number,
  contentHeight: number,
  panelWidth: number,
  panelHeight: number,
  gutter = 12,
): PatternImportDxfPhaseECadWorkbenchFloatingPositionV1 {
  const safeGutter = Number.isFinite(gutter) ? Math.max(0, gutter) : 12;
  const maxX = Math.max(safeGutter, contentWidth - panelWidth - safeGutter);
  const maxY = Math.max(safeGutter, contentHeight - panelHeight - safeGutter);
  return Object.freeze({
    x: Math.min(maxX, Math.max(safeGutter, Number.isFinite(x) ? x : safeGutter)),
    y: Math.min(maxY, Math.max(safeGutter, Number.isFinite(y) ? y : safeGutter)),
  });
}

export type PatternImportDxfPhaseECadWorkbenchSelectionV1 = Readonly<{
  operationNumber: number | null;
  scopeKey?: string | null;
  pieceId?: string | null;
  pieceLineKey?: string | null;
  seamId?: string | null;
  seamSideIndex?: 0 | 1 | null;
  boundaryEdge?: DxfGarmentObservedBoundaryEdgeV1;
}>;

export type PatternImportDxfPhaseECadWorkbenchSelectionSourceV1 =
  | 'desktop'
  | 'mannequin'
  | 'operations';

export type PatternImportDxfPhaseECadWorkbenchSelectionEventV1 = Readonly<{
  source: PatternImportDxfPhaseECadWorkbenchSelectionSourceV1;
  selection: PatternImportDxfPhaseECadWorkbenchSelectionV1 | null;
}>;

export type PatternImportDxfPhaseECadWorkbenchSlotContextV1 = Readonly<{
  source: PatternImportDxfPhaseECadWorkbenchSelectionSourceV1;
  selection: PatternImportDxfPhaseECadWorkbenchSelectionV1 | null;
  focusSelection: (selection?: PatternImportDxfPhaseECadWorkbenchSelectionV1 | null) => void;
}>;

export type PatternImportDxfPhaseECadWorkbenchSlotV1 =
  | ReactNode
  | ((context: PatternImportDxfPhaseECadWorkbenchSlotContextV1) => ReactNode);

type DragState =
  | Readonly<{
      kind: 'split';
      startClientX: number;
      startSplitPercent: number;
      trackWidth: number;
    }>
  | Readonly<{
      kind: 'workspace-overlay';
      startClientX: number;
      startWidth: number;
    }>
  | Readonly<{
      kind: 'operations';
      operationsRight: number;
      contentLeft: number;
      contentWidth: number;
      contentHeight: number;
      panelHeight: number;
      floating: boolean;
    }>
  | Readonly<{
      kind: 'floating-move';
      contentLeft: number;
      contentTop: number;
      contentWidth: number;
      contentHeight: number;
      panelWidth: number;
      panelHeight: number;
      pointerOffsetX: number;
      pointerOffsetY: number;
    }>;

export type PatternImportDxfPhaseECadWorkbenchSplitShellPropsV1 = Readonly<{
  objectSidebar?: PatternImportDxfPhaseECadWorkbenchSlotV1;
  desktop: PatternImportDxfPhaseECadWorkbenchSlotV1;
  mannequin: PatternImportDxfPhaseECadWorkbenchSlotV1;
  operationsPanel: PatternImportDxfPhaseECadWorkbenchSlotV1;
  /** The caller already enforces the card's edit lock. */
  editingLocked?: boolean;
  selection?: PatternImportDxfPhaseECadWorkbenchSelectionV1 | null;
  onSelectionFocus?: (event: PatternImportDxfPhaseECadWorkbenchSelectionEventV1) => void;
  onContentKeyDown?: KeyboardEventHandler<HTMLDivElement>;
  compactFittingLayout?: boolean;
  /** File and history actions are supplied by the fitting workspace owner. */
  fittingTools?: ReactNode;
  workspaceControlsAtBottom?: boolean;
  fixedWorkspaceControls?: boolean;
  keepMannequinMounted?: boolean;
  workspaceOverlay?: ReactNode;
  dockWorkspaceOverlay?: boolean;
  resizableWorkspaceOverlay?: boolean;
  workspaceOverlayExpanded?: boolean;
  measurementUnit?: PatternImportDxfPhaseEMeasurementUnitV1;
  onMeasurementUnitChange?: (unit: PatternImportDxfPhaseEMeasurementUnitV1) => void;
  workspaceViewAction?: ReactNode;
  workspaceStartAction?: ReactNode;
  workspaceTopAction?: ReactNode;
  defaultViewMode?: PatternImportDxfPhaseECadWorkbenchViewModeV1;
  viewMode?: PatternImportDxfPhaseECadWorkbenchViewModeV1;
  onViewModeChange?: (view: PatternImportDxfPhaseECadWorkbenchViewModeV1) => void;
  defaultSplitPercent?: number;
  splitPercent?: number;
  onSplitPercentChange?: (splitPercent: number) => void;
  defaultOperationsMode?: PatternImportDxfPhaseECadWorkbenchOperationsModeV1;
  defaultOperationsWidthPx?: number;
  operationsWidthPx?: number;
  onOperationsWidthPxChange?: (operationsWidthPx: number) => void;
}>;

function renderSlot(
  slot: PatternImportDxfPhaseECadWorkbenchSlotV1,
  source: PatternImportDxfPhaseECadWorkbenchSelectionSourceV1,
  selection: PatternImportDxfPhaseECadWorkbenchSelectionV1 | null,
  onSelectionFocus:
    | ((event: PatternImportDxfPhaseECadWorkbenchSelectionEventV1) => void)
    | undefined,
): ReactNode {
  if (typeof slot !== 'function') return slot;
  return slot({
    source,
    selection,
    focusSelection(nextSelection = selection) {
      onSelectionFocus?.(Object.freeze({ source, selection: nextSelection }));
    },
  });
}

/**
 * Layout-only workbench owner. The 2D editor, mannequin runtime and Assembly Order editor remain
 * caller-owned slots; this component stores only ephemeral panel geometry and focus mode.
 */
export function PatternImportDxfPhaseECadWorkbenchSplitShellV1({
  objectSidebar = null,
  desktop,
  mannequin,
  operationsPanel,
  editingLocked = false,
  selection = null,
  onSelectionFocus,
  onContentKeyDown,
  compactFittingLayout = false,
  fittingTools,
  workspaceControlsAtBottom = false,
  fixedWorkspaceControls = false,
  keepMannequinMounted = false,
  workspaceOverlay,
  dockWorkspaceOverlay = false,
  resizableWorkspaceOverlay = false,
  workspaceOverlayExpanded = false,
  measurementUnit: controlledMeasurementUnit,
  onMeasurementUnitChange,
  workspaceViewAction,
  workspaceStartAction,
  workspaceTopAction,
  defaultViewMode = 'split',
  viewMode: controlledViewMode,
  onViewModeChange,
  defaultSplitPercent = 64,
  splitPercent: controlledSplitPercent,
  onSplitPercentChange,
  defaultOperationsMode = compactFittingLayout ? 'collapsed' : 'docked',
  defaultOperationsWidthPx = 320,
  operationsWidthPx: controlledOperationsWidthPx,
  onOperationsWidthPxChange,
}: PatternImportDxfPhaseECadWorkbenchSplitShellPropsV1) {
  const shellRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const sidebarRef = useRef<HTMLDivElement | null>(null);
  const splitTrackRef = useRef<HTMLDivElement | null>(null);
  const layoutMenuRef = useRef<HTMLDetailsElement | null>(null);
  const layoutControlsRef = useRef<HTMLElement | null>(null);
  const floatingOperationsRef = useRef<HTMLElement | null>(null);
  const operationsDrawerRef = useRef<HTMLElement | null>(null);
  const operationsId = useId();
  const dragRef = useRef<DragState | null>(null);
  const [uncontrolledViewMode, setUncontrolledViewMode] =
    useState<PatternImportDxfPhaseECadWorkbenchViewModeV1>(defaultViewMode);
  const requestedViewMode = controlledViewMode ?? uncontrolledViewMode;
  function setViewMode(view: PatternImportDxfPhaseECadWorkbenchViewModeV1) {
    if (controlledViewMode === undefined) setUncontrolledViewMode(view);
    onViewModeChange?.(view);
  }
  const panelRef = useRef<HTMLDivElement>(null);
  const dockedPanel = Boolean(workspaceOverlay && dockWorkspaceOverlay);
  const fullscreenOverlay = Boolean(workspaceOverlay && (!dockedPanel || workspaceOverlayExpanded));
  const [workspaceOverlayWidth, setWorkspaceOverlayWidth] = useState<number>();
  const [workspaceOverlaySize, setWorkspaceOverlaySize] = useState({ measured: 352, maximum: 720 });
  const [availableWidth, setAvailableWidth] = useState<number | null>(null);
  const [uncontrolledSplitPercent, setUncontrolledSplitPercent] = useState(() =>
    clampPatternImportDxfPhaseECadWorkbenchSplitPercentV1(defaultSplitPercent),
  );
  const [operationsMode, setOperationsMode] =
    useState<WorkbenchOperationsLayoutMode>(defaultOperationsMode);
  const [compactDockOpen, setCompactDockOpen] = useState(false);
  const [uncontrolledUnit, setUncontrolledUnit] =
    useState<PatternImportDxfPhaseEMeasurementUnitV1>('mm');
  const measurementUnit = controlledMeasurementUnit ?? uncontrolledUnit;
  const setMeasurementUnit = onMeasurementUnitChange ?? setUncontrolledUnit;
  const [uncontrolledOperationsWidthPx, setUncontrolledOperationsWidthPx] = useState(() =>
    clampPatternImportDxfPhaseECadWorkbenchOperationsWidthV1(defaultOperationsWidthPx),
  );
  const [floatingPosition, setFloatingPosition] =
    useState<PatternImportDxfPhaseECadWorkbenchFloatingPositionV1 | null>(null);
  const [dragging, setDragging] = useState<DragState['kind'] | null>(null);
  const [currentPreviews, setCurrentPreviews] = useState(0);
  const registerPreview = useCallback(() => {
    setCurrentPreviews((count) => count + 1);
    return () => setCurrentPreviews((count) => count - 1);
  }, []);
  const operationsWidthPx = clampPatternImportDxfPhaseECadWorkbenchOperationsWidthV1(
    controlledOperationsWidthPx ?? uncontrolledOperationsWidthPx,
  );
  const { canSplit, viewMode, compactDock, inlineDockWidth, splitLimits, splitPercent } =
    resolvePatternImportDxfPhaseECadWorkbenchLayoutV1(
      availableWidth,
      requestedViewMode,
      operationsMode,
      operationsWidthPx,
      controlledSplitPercent ?? uncontrolledSplitPercent,
      !dockedPanel && (currentPreviews > 0 || compactFittingLayout),
      !compactFittingLayout,
    );
  const hasSidebar = Boolean(objectSidebar);

  useLayoutEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    const sidebar = sidebarRef.current;
    const panel = panelRef.current;
    const measure = () => {
      const width = content.clientWidth;
      const sidebarWidth =
        sidebar &&
        (!compactFittingLayout || window.getComputedStyle(sidebar).position !== 'absolute')
          ? sidebar.clientWidth
          : 0;
      const panelWidth = panel && window.getComputedStyle(panel).position !== 'absolute'
        ? panel.offsetWidth : 0;
      if (width > 0) setAvailableWidth(Math.max(0, width - sidebarWidth - panelWidth));
      if (resizableWorkspaceOverlay && panelWidth) {
        const maximum = Math.max(320, Math.round(width * 0.67));
        setWorkspaceOverlaySize((prior) => prior.measured === panelWidth && prior.maximum === maximum
          ? prior : { measured: panelWidth, maximum });
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    if (sidebar) observer.observe(sidebar);
    if (panel) observer.observe(panel);
    return () => observer.disconnect();
  }, [compactFittingLayout, hasSidebar, dockedPanel, fullscreenOverlay, resizableWorkspaceOverlay]);

  const updateSplitPercent = (nextSplitPercent: number) => {
    const next = Math.min(splitLimits.max, Math.max(splitLimits.min, nextSplitPercent));
    if (controlledSplitPercent === undefined) setUncontrolledSplitPercent(next);
    onSplitPercentChange?.(next);
  };

  const updateOperationsWidthPx = (nextOperationsWidthPx: number) => {
    const next = clampPatternImportDxfPhaseECadWorkbenchOperationsWidthV1(nextOperationsWidthPx);
    if (controlledOperationsWidthPx === undefined) setUncontrolledOperationsWidthPx(next);
    onOperationsWidthPxChange?.(next);
  };

  const updateWorkspaceOverlayWidth = (width: number) => {
    setWorkspaceOverlayWidth(Math.min(workspaceOverlaySize.maximum, Math.max(320, Math.round(width))));
  };

  const beginDrag = (kind: 'split' | 'operations' | 'workspace-overlay', event: ReactPointerEvent<HTMLButtonElement>) => {
    const bounds = shellRef.current?.getBoundingClientRect();
    if (!bounds) return;
    if (kind === 'split') {
      const track = splitTrackRef.current?.getBoundingClientRect();
      if (!track || track.width <= 0) return;
      dragRef.current = {
        kind,
        startClientX: event.clientX,
        startSplitPercent: splitPercent,
        trackWidth: track.width,
      };
    } else if (kind === 'workspace-overlay') {
      if (event.button !== 0 || !panelRef.current) return;
      dragRef.current = {
        kind, startClientX: event.clientX, startWidth: panelRef.current.offsetWidth,
      };
    } else {
      const content = contentRef.current?.getBoundingClientRect() ?? bounds;
      const floatingPanel = floatingOperationsRef.current?.getBoundingClientRect();
      dragRef.current = {
        kind,
        operationsRight: floatingPanel?.right ?? bounds.right,
        contentLeft: content.left,
        contentWidth: content.width,
        contentHeight: content.height,
        panelHeight: floatingPanel?.height ?? content.height,
        floating: operationsMode === 'floating',
      };
    }
    setDragging(kind);
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const beginFloatingMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const content = contentRef.current?.getBoundingClientRect();
    const panel = floatingOperationsRef.current?.getBoundingClientRect();
    if (!content || !panel) return;
    dragRef.current = {
      kind: 'floating-move',
      contentLeft: content.left,
      contentTop: content.top,
      contentWidth: content.width,
      contentHeight: content.height,
      panelWidth: panel.width,
      panelHeight: panel.height,
      pointerOffsetX: event.clientX - panel.left,
      pointerOffsetY: event.clientY - panel.top,
    };
    setFloatingPosition(
      resolvePatternImportDxfPhaseECadWorkbenchFloatingPositionV1(
        panel.left - content.left,
        panel.top - content.top,
        content.width,
        content.height,
        panel.width,
        panel.height,
      ),
    );
    setDragging('floating-move');
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    if (drag.kind === 'split') {
      updateSplitPercent(
        resolvePatternImportDxfPhaseECadWorkbenchSplitFromDragV1(
          drag.startSplitPercent,
          event.clientX - drag.startClientX,
          drag.trackWidth,
        ),
      );
      return;
    }
    if (drag.kind === 'workspace-overlay') {
      updateWorkspaceOverlayWidth(drag.startWidth + drag.startClientX - event.clientX);
      return;
    }
    if (drag.kind === 'operations') {
      const width = resolvePatternImportDxfPhaseECadWorkbenchOperationsWidthFromPointerV1(
        event.clientX,
        drag.operationsRight,
      );
      updateOperationsWidthPx(width);
      if (drag.floating)
        setFloatingPosition((previous) =>
          resolvePatternImportDxfPhaseECadWorkbenchFloatingPositionV1(
            drag.operationsRight - drag.contentLeft - width,
            previous?.y ?? 12,
            drag.contentWidth,
            drag.contentHeight,
            width,
            drag.panelHeight,
          ),
        );
      return;
    }
    setFloatingPosition(
      resolvePatternImportDxfPhaseECadWorkbenchFloatingPositionV1(
        event.clientX - drag.contentLeft - drag.pointerOffsetX,
        event.clientY - drag.contentTop - drag.pointerOffsetY,
        drag.contentWidth,
        drag.contentHeight,
        drag.panelWidth,
        drag.panelHeight,
      ),
    );
  };

  const endDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    dragRef.current = null;
    setDragging(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const clearLostPointerCapture = () => {
    dragRef.current = null;
    setDragging(null);
  };

  const desktopVisible = viewMode !== 'mannequin-only';
  const mannequinVisible = viewMode !== 'desktop-only';
  const split = desktopVisible && mannequinVisible;
  const dockedOperations = operationsMode === 'docked' && !compactDock;
  const floatingOperations = operationsMode === 'floating';
  const compactOperationsVisible = compactDock && compactDockOpen;
  const drawerOperations = operationsMode === 'drawer';
  const rightOperationsPanel =
    drawerOperations || (compactFittingLayout && compactOperationsVisible);
  const operationsVisible =
    dockedOperations || floatingOperations || compactOperationsVisible || drawerOperations;
  const closeOperations = () => {
    setCompactDockOpen(false);
    setOperationsMode('collapsed');
    layoutControlsRef.current?.querySelector<HTMLElement>('[data-cad-operations-toggle]')?.focus();
  };

  useLayoutEffect(() => {
    if (rightOperationsPanel)
      operationsDrawerRef.current
        ?.querySelector<HTMLElement>('[data-cad-operations-close]')
        ?.focus();
  }, [rightOperationsPanel]);

  // The dock can wrap at narrow widths. Leave one gap above its actual top edge.
  const viewDockRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const dock = viewDockRef.current;
    const shell = shellRef.current;
    if (!dock || !shell) return;
    const measure = () => {
      const bottom = parseFloat(getComputedStyle(dock).bottom) || 0;
      shell.style.setProperty('--cad-dock', `${Math.ceil(dock.getBoundingClientRect().height + bottom * 2)}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(dock);
    return () => {
      observer.disconnect();
      shell.style.removeProperty('--cad-dock');
    };
  }, [compactFittingLayout, workspaceControlsAtBottom, fixedWorkspaceControls]);

  // Wrap by purpose so the mannequin action stays beside Techpack on narrow screens.
  const viewRow = 'flex max-w-full flex-wrap items-stretch justify-center gap-1 [&>*]:min-h-6 [@media(pointer:coarse)]:[&>*]:min-h-11 [@media(pointer:coarse)]:[&>*]:min-w-11';
  const workspaceViewControls = (
    <div
      role='group'
      aria-label='Workspace view'
      className='flex flex-wrap items-stretch justify-center gap-1'
    >
      <div className={viewRow}>
        {FITTING_VIEWS.map(({ mode, label, title }) => (
          <WorkbenchLayoutControl
            key={mode}
            editingLocked={editingLocked}
            variant={!fullscreenOverlay && viewMode === mode ? 'main' : 'secondary'}
            size='xs'
            aria-pressed={!fullscreenOverlay && viewMode === mode}
            aria-label={workspaceControlsAtBottom ? label : undefined}
            disabled={mode === 'split' && !canSplit}
            title={mode === 'split' && !canSplit ? 'Both views need a wider workspace' : title}
            onClick={() => setViewMode(mode)}
          >
            {workspaceControlsAtBottom && mode === 'desktop-only'
              ? '2D'
              : workspaceControlsAtBottom && mode === 'mannequin-only'
                ? '3D'
                : label}
          </WorkbenchLayoutControl>
        ))}
      </div>
      {workspaceViewAction && <div className={viewRow}>{workspaceViewAction}</div>}
    </div>
  );

  return (
    <MeasurementUnitContext.Provider value={{ unit: measurementUnit, setUnit: setMeasurementUnit }}>
      <section
        ref={shellRef}
        className='relative flex h-[calc(100dvh-6rem)] min-h-0 w-full flex-col overflow-hidden bg-pageBg'
        data-cad-workbench-split-shell-v1=''
        data-cad-compact-fitting-layout={compactFittingLayout ? '' : undefined}
        data-view-mode={viewMode}
        data-operations-mode={operationsMode}
        data-selected-operation={selection?.operationNumber ?? undefined}
        data-selected-piece={selection?.pieceId ?? undefined}
        data-selected-seam={selection?.seamId ?? undefined}
        data-active-drag={dragging ?? undefined}
        style={
          {
            '--cad-split-percent': `${splitPercent}%`,
            '--cad-operations-width': `${operationsWidthPx}px`,
            '--cad-workspace-overlay-width': workspaceOverlayWidth === undefined ? undefined : `${workspaceOverlayWidth}px`,
          } as CSSProperties
        }
      >
        <header
          ref={layoutControlsRef}
          className={
            workspaceControlsAtBottom
              ? workspaceOverlay
                ? 'hidden'
                : fixedWorkspaceControls
                  ? 'absolute top-2 left-2 z-30 flex items-center bg-bgColor'
                  : 'absolute top-2 right-2 z-30 flex items-center bg-bgColor'
              : 'flex min-h-9 shrink-0 flex-wrap items-center justify-end border-b border-borderColor bg-bgColor px-2 py-1'
          }
          aria-label='Workbench layout controls'
          hidden={Boolean(workspaceOverlay)}
        >
          {compactFittingLayout ? (
            <>
              <div className='mr-auto flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1'>
                {fittingTools}
                {!workspaceControlsAtBottom && workspaceViewControls}
              </div>
              {operationsPanel && (
                <WorkbenchLayoutControl
                  editingLocked={editingLocked}
                  variant={operationsVisible ? 'main' : 'underline'}
                  size='xs'
                  className='min-h-6'
                  aria-controls={operationsVisible ? operationsId : undefined}
                  aria-expanded={operationsVisible}
                  onClick={operationsVisible ? closeOperations : () => setOperationsMode('drawer')}
                  data-cad-operations-toggle=''
                >
                  Assembly Order
                </WorkbenchLayoutControl>
              )}
            </>
          ) : dockedOperations || compactDock ? (
            <WorkbenchLayoutControl
              editingLocked={editingLocked}
              variant='underline'
              size='xs'
              className='mr-auto'
              aria-label={
                compactDock && !compactOperationsVisible
                  ? 'Open Current operation'
                  : 'Collapse Current operation'
              }
              aria-expanded={dockedOperations || compactOperationsVisible}
              onClick={() => {
                if (compactDock && !compactOperationsVisible) setCompactDockOpen(true);
                else {
                  setCompactDockOpen(false);
                  setOperationsMode('collapsed');
                }
              }}
            >
              Current operation {dockedOperations || compactOperationsVisible ? '›' : '‹'}
            </WorkbenchLayoutControl>
          ) : null}
          {editingLocked ? (
            <Text
              component='p'
              size='micro'
              variant='label'
              className='mx-2 shrink-0 font-bold'
              role='status'
              data-cad-workbench-editing-locked=''
            >
              Editing locked
            </Text>
          ) : null}
          {!compactFittingLayout && desktopVisible ? (
            <div className='mr-1 flex items-center' role='group' aria-label='Measurement unit'>
              {(['mm', 'cm', 'in'] as const).map((unit) => (
                <WorkbenchLayoutControl
                  key={unit}
                  editingLocked={editingLocked}
                  size='xs'
                  variant={measurementUnit === unit ? 'main' : 'underline'}
                  aria-pressed={measurementUnit === unit}
                  onClick={() => setMeasurementUnit(unit)}
                >
                  {unit}
                </WorkbenchLayoutControl>
              ))}
            </div>
          ) : null}
          {(!compactFittingLayout || desktopVisible || operationsPanel) && (
            <details ref={layoutMenuRef} className='group relative z-40' data-cad-layout-menu=''>
              <summary className='flex h-7 cursor-pointer list-none items-center gap-1 px-2 text-micro font-bold marker:hidden hover:bg-pageBg'>
                {compactFittingLayout ? 'Options' : 'Layout'}
                <span aria-hidden className='text-labelColor'>
                  ▾
                </span>
              </summary>
              <div className={`absolute top-[calc(100%+0.25rem)] w-56 border border-borderColor bg-bgColor p-2 ${fixedWorkspaceControls ? 'left-0' : 'right-0'}`}>
                {compactFittingLayout ? (
                  <>
                    <Text component='p' size='micro' variant='label' className='mb-1 uppercase'>
                      Ruler unit
                    </Text>
                    <div className='flex items-center gap-1' role='group' aria-label='Ruler unit'>
                      {(['mm', 'cm', 'in'] as const).map((unit) => (
                        <WorkbenchLayoutControl
                          key={unit}
                          editingLocked={editingLocked}
                          size='xs'
                          variant={measurementUnit === unit ? 'main' : 'secondary'}
                          aria-pressed={measurementUnit === unit}
                          onClick={() => setMeasurementUnit(unit)}
                        >
                          {unit}
                        </WorkbenchLayoutControl>
                      ))}
                    </div>
                  </>
                ) : (
                  <>
                    <Text component='p' size='micro' variant='label' className='mb-1 uppercase'>
                      Workspace
                    </Text>
                    <div className='grid grid-cols-1 gap-1' aria-label='Workbench focus mode'>
                      {FITTING_VIEWS.map(({ mode, legacyLabel }) => (
                        <WorkbenchLayoutControl
                          key={mode}
                          editingLocked={editingLocked}
                          size='xs'
                          variant='default'
                          className={
                            viewMode === mode ? 'bg-textColor text-bgColor' : 'hover:bg-pageBg'
                          }
                          aria-pressed={viewMode === mode}
                          disabled={mode === 'split' && !canSplit}
                          onClick={() => {
                            setViewMode(mode);
                            layoutMenuRef.current?.removeAttribute('open');
                          }}
                        >
                          {legacyLabel}
                        </WorkbenchLayoutControl>
                      ))}
                    </div>
                  </>
                )}
                {operationsPanel && (
                  <>
                    <Text
                      component='p'
                      size='micro'
                      variant='label'
                      className='mt-3 mb-1 uppercase'
                    >
                      Assembly Order panel
                    </Text>
                    <div className='grid grid-cols-1 gap-1' aria-label='Assembly Order window mode'>
                      {compactFittingLayout && (
                        <WorkbenchLayoutControl
                          editingLocked={editingLocked}
                          size='xs'
                          variant='default'
                          className={
                            drawerOperations ? 'bg-textColor text-bgColor' : 'hover:bg-pageBg'
                          }
                          aria-pressed={drawerOperations}
                          onClick={() => {
                            setOperationsMode('drawer');
                            layoutMenuRef.current?.removeAttribute('open');
                          }}
                        >
                          Right panel
                        </WorkbenchLayoutControl>
                      )}
                      <WorkbenchLayoutControl
                        editingLocked={editingLocked}
                        size='xs'
                        variant='default'
                        className={
                          operationsMode === 'docked'
                            ? 'bg-textColor text-bgColor'
                            : 'hover:bg-pageBg'
                        }
                        aria-pressed={operationsMode === 'docked'}
                        onClick={() => {
                          setOperationsMode('docked');
                          setCompactDockOpen(true);
                          layoutMenuRef.current?.removeAttribute('open');
                        }}
                      >
                        Docked
                      </WorkbenchLayoutControl>
                      <WorkbenchLayoutControl
                        editingLocked={editingLocked}
                        size='xs'
                        variant='default'
                        className={
                          operationsMode === 'floating'
                            ? 'bg-textColor text-bgColor'
                            : 'hover:bg-pageBg'
                        }
                        aria-pressed={operationsMode === 'floating'}
                        onClick={() => {
                          setOperationsMode('floating');
                          layoutMenuRef.current?.removeAttribute('open');
                        }}
                      >
                        Floating
                      </WorkbenchLayoutControl>
                      <WorkbenchLayoutControl
                        editingLocked={editingLocked}
                        size='xs'
                        variant='default'
                        className={
                          operationsMode === 'collapsed'
                            ? 'bg-textColor text-bgColor'
                            : 'hover:bg-pageBg'
                        }
                        aria-pressed={operationsMode === 'collapsed'}
                        onClick={() => {
                          setOperationsMode('collapsed');
                          layoutMenuRef.current?.removeAttribute('open');
                        }}
                      >
                        Collapsed
                      </WorkbenchLayoutControl>
                    </div>
                  </>
                )}
              </div>
            </details>
          )}
        </header>

        <div
          ref={contentRef}
          className={`relative isolate flex min-h-0 flex-1 overflow-hidden ${compactFittingLayout ? '@container' : ''}`}
          onKeyDown={onContentKeyDown}
        >
          {objectSidebar ? (
            <div
              ref={sidebarRef}
              className={
                compactFittingLayout
                  ? 'absolute inset-y-0 left-0 z-30 h-full min-h-0 max-w-full shrink-0 overflow-hidden @min-[64rem]:relative @min-[64rem]:z-auto'
                  : 'h-full min-h-0 shrink-0 overflow-hidden'
              }
              data-cad-workbench-object-sidebar-slot=''
            >
              {renderSlot(objectSidebar, 'desktop', selection, onSelectionFocus)}
            </div>
          ) : null}
          <div
            ref={splitTrackRef}
            className={`flex min-h-0 min-w-0 flex-1 overflow-hidden
              ${fullscreenOverlay ? 'invisible' : ''}
              ${dockedPanel ? '@max-[63rem]:absolute @max-[63rem]:inset-x-0 @max-[63rem]:top-0 @max-[63rem]:bottom-[42%]' : ''}`}
            inert={fullscreenOverlay}
          >
            {desktopVisible || dockedPanel ? (
              <div
                hidden={!desktopVisible}
                className='h-full min-h-0 min-w-0 overflow-hidden bg-bgColor'
                data-cad-desktop-zone=''
                style={{
                  width: split ? 'var(--cad-split-percent)' : '100%',
                }}
              >
                {renderSlot(desktop, 'desktop', selection, onSelectionFocus)}
              </div>
            ) : null}

            {split ? (
              <Button
                type='button'
                variant='default'
                className='group relative z-10 w-px shrink-0 cursor-col-resize bg-borderColor before:absolute before:-inset-x-2 before:inset-y-0'
                role='separator'
                aria-label='Resize 2D and mannequin zones'
                aria-orientation='vertical'
                aria-valuemin={splitLimits.min}
                aria-valuemax={splitLimits.max}
                aria-valuenow={splitPercent}
                onPointerDown={(event: ReactPointerEvent<HTMLButtonElement>) =>
                  beginDrag('split', event)
                }
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onLostPointerCapture={clearLostPointerCapture}
                onKeyDown={(event: ReactKeyboardEvent<HTMLButtonElement>) => {
                  let next: number;
                  switch (event.key) {
                    case 'ArrowLeft':
                      next = splitPercent - 2;
                      break;
                    case 'ArrowRight':
                      next = splitPercent + 2;
                      break;
                    case 'Home':
                      next = splitLimits.min;
                      break;
                    case 'End':
                      next = splitLimits.max;
                      break;
                    default:
                      return;
                  }
                  event.preventDefault();
                  updateSplitPercent(next);
                }}
                style={{ touchAction: 'none' }}
              >
                <span className='absolute left-1/2 top-1/2 h-10 w-px -translate-x-1/2 -translate-y-1/2 bg-labelColor group-hover:bg-textColor' />
              </Button>
            ) : null}

            {mannequinVisible || dockedPanel || keepMannequinMounted ? (
              <aside
                hidden={!mannequinVisible}
                inert={!mannequinVisible}
                className='h-full min-h-0 flex-1 overflow-hidden bg-pageBg'
                data-cad-mannequin-zone=''
                aria-label='Mannequin and sewn cloth preview'
                style={{ minWidth: split ? MANNEQUIN_MIN_WIDTH : 0 }}
              >
                <RegisterPreviewContext.Provider value={registerPreview}>
                  {renderSlot(mannequin, 'mannequin', selection, onSelectionFocus)}
                </RegisterPreviewContext.Provider>
              </aside>
            ) : null}
          </div>

          {dockedOperations ? (
            <>
              <Button
                type='button'
                variant='default'
                className='group relative z-10 w-px shrink-0 cursor-col-resize bg-borderColor before:absolute before:-inset-x-2 before:inset-y-0'
                aria-label='Resize Assembly Order window'
                aria-orientation='vertical'
                onPointerDown={(event: ReactPointerEvent<HTMLButtonElement>) =>
                  beginDrag('operations', event)
                }
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onLostPointerCapture={clearLostPointerCapture}
                style={{ touchAction: 'none' }}
              >
                <span className='absolute left-1/2 top-1/2 h-10 w-px -translate-x-1/2 -translate-y-1/2 bg-labelColor group-hover:bg-textColor' />
              </Button>
              <aside
                id={compactFittingLayout ? operationsId : undefined}
                className='relative shrink-0 overflow-hidden bg-bgColor'
                style={{ width: inlineDockWidth }}
                data-cad-operations-window='docked'
                aria-label='Assembly Order window'
              >
                <div className='h-full overflow-auto'>
                  {renderSlot(operationsPanel, 'operations', selection, onSelectionFocus)}
                </div>
              </aside>
            </>
          ) : null}

          {floatingOperations || compactOperationsVisible || drawerOperations ? (
            <aside
              id={compactFittingLayout ? operationsId : undefined}
              ref={floatingOperations ? floatingOperationsRef : operationsDrawerRef}
              className={
                rightOperationsPanel
                  ? 'absolute inset-y-0 right-0 z-40 flex flex-col overflow-hidden border-l border-borderColor bg-bgColor'
                  : 'absolute z-40 flex max-h-[calc(100%-1.5rem)] flex-col overflow-hidden border border-borderColor bg-bgColor'
              }
              style={
                rightOperationsPanel
                  ? { width: 'min(var(--cad-operations-width), 100%)' }
                  : {
                      width: 'min(var(--cad-operations-width), calc(100% - 24px))',
                      height: 'min(640px, calc(100% - 24px))',
                      ...(floatingOperations && floatingPosition
                        ? {
                            left: `clamp(12px, ${floatingPosition.x}px, calc(100% - min(var(--cad-operations-width), calc(100% - 24px)) - 12px))`,
                            top: `clamp(12px, ${floatingPosition.y}px, max(12px, calc(100% - 652px)))`,
                          }
                        : { right: 12, top: 12 }),
                    }
              }
              data-cad-operations-window={rightOperationsPanel ? 'drawer' : operationsMode}
              data-cad-operations-compact={compactOperationsVisible ? '' : undefined}
              aria-label={
                floatingOperations ? 'Floating Assembly Order window' : 'Assembly Order window'
              }
              onKeyDown={
                rightOperationsPanel
                  ? (event) => {
                      if (event.key !== 'Escape' || event.defaultPrevented) return;
                      event.preventDefault();
                      event.stopPropagation();
                      closeOperations();
                    }
                  : undefined
              }
            >
              {rightOperationsPanel && (
                <header className='flex shrink-0 items-center justify-between gap-2 border-b border-borderColor bg-pageBg px-2 py-1'>
                  <Text component='p' size='micro' className='font-bold uppercase tracking-label'>
                    Assembly Order
                  </Text>
                  <WorkbenchLayoutControl
                    editingLocked={editingLocked}
                    size='xs'
                    variant='underline'
                    className='min-h-6'
                    onClick={closeOperations}
                    aria-label='Close Assembly Order'
                    data-cad-operations-close=''
                  >
                    Close
                  </WorkbenchLayoutControl>
                </header>
              )}
              {floatingOperations ? (
                <>
                  <Button
                    type='button'
                    variant='default'
                    className='absolute bottom-0 left-0 top-0 w-2 cursor-col-resize border-r border-borderColor bg-pageBg'
                    aria-label='Resize floating Assembly Order window'
                    onPointerDown={(event: ReactPointerEvent<HTMLButtonElement>) =>
                      beginDrag('operations', event)
                    }
                    onPointerMove={moveDrag}
                    onPointerUp={endDrag}
                    onPointerCancel={endDrag}
                    onLostPointerCapture={clearLostPointerCapture}
                  >
                    <span className='sr-only'>Resize floating Assembly Order window</span>
                  </Button>
                  <Button
                    type='button'
                    variant='default'
                    className='ml-2 flex min-h-8 shrink-0 cursor-move items-center border-b border-borderColor bg-pageBg px-2 text-left text-micro font-bold uppercase'
                    aria-label='Move floating Assembly Order window'
                    onPointerDown={beginFloatingMove}
                    onPointerMove={moveDrag}
                    onPointerUp={endDrag}
                    onPointerCancel={endDrag}
                    onLostPointerCapture={clearLostPointerCapture}
                  >
                    Assembly Order · move
                  </Button>
                </>
              ) : null}
              <div className={`min-h-0 flex-1 overflow-auto ${floatingOperations ? 'pl-2' : ''}`}>
                {renderSlot(operationsPanel, 'operations', selection, onSelectionFocus)}
              </div>
            </aside>
          ) : null}

          {operationsMode === 'collapsed' && !compactFittingLayout ? (
            <aside
              className='h-full w-8 shrink-0 border-l border-borderColor bg-bgColor'
              data-cad-operations-window='collapsed'
              aria-label='Collapsed Current operation'
            >
              <Button
                type='button'
                variant='default'
                className='flex h-full w-full items-start justify-center pt-3 text-lg leading-none hover:bg-pageBg'
                aria-label='Expand Current operation'
                title='Expand Current operation'
                onClick={() => {
                  setOperationsMode('docked');
                  setCompactDockOpen(true);
                }}
              >
                ‹
              </Button>
            </aside>
          ) : null}
          {dockedPanel && !fullscreenOverlay && resizableWorkspaceOverlay && (
            <Button type='button' variant='default' role='separator'
              aria-label='Resize Tech Pack panel' aria-orientation='vertical'
              aria-valuemin={320} aria-valuemax={workspaceOverlaySize.maximum}
              aria-valuenow={workspaceOverlaySize.measured}
              title='Drag to resize Tech Pack'
              className='group relative z-20 hidden w-1 shrink-0 cursor-col-resize bg-borderColor before:absolute before:-inset-x-2 before:inset-y-0 @min-[63rem]:block'
              onPointerDown={(event: ReactPointerEvent<HTMLButtonElement>) => beginDrag('workspace-overlay', event)}
              onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}
              onLostPointerCapture={clearLostPointerCapture}
              style={{ touchAction: 'none' }}
              onKeyDown={(event: ReactKeyboardEvent<HTMLButtonElement>) => {
                const { measured, maximum } = workspaceOverlaySize;
                const width = event.key === 'ArrowLeft' ? measured + 24 : event.key === 'ArrowRight' ? measured - 24
                  : event.key === 'Home' ? 320 : event.key === 'End' ? maximum : undefined;
                if (width === undefined) return;
                event.preventDefault();
                event.stopPropagation();
                updateWorkspaceOverlayWidth(width);
              }}>
              <span className='absolute top-1/2 left-1/2 h-10 w-0.5 -translate-1/2 bg-labelColor group-hover:bg-highlightColor' />
            </Button>
          )}
          {workspaceOverlay && (
            <div
              ref={panelRef}
              data-cad-workspace-overlay={fullscreenOverlay ? 'expanded' : 'docked'}
              className={!fullscreenOverlay
                ? 'absolute inset-x-0 bottom-[var(--cad-dock,3rem)] z-20 h-[calc(42%-var(--cad-dock,3rem))] min-w-0 shrink-0 overflow-auto border-t border-borderColor bg-pageBg pb-3 @max-[63rem]:[&:has([data-workspace-overlay-editor])]:h-[calc(58%-var(--cad-dock,3rem))] @min-[63rem]:relative @min-[63rem]:inset-auto @min-[63rem]:h-full @min-[63rem]:w-[min(var(--cad-workspace-overlay-width,clamp(22rem,34%,34rem)),67cqw)] @min-[63rem]:border-t-0 @min-[63rem]:border-l'
                : 'absolute inset-0 bottom-[var(--cad-dock,3rem)] z-50 overflow-auto bg-pageBg pb-3 @min-[63rem]:bottom-0 @min-[63rem]:pb-[var(--cad-dock,3.5rem)]'}
            >
              {workspaceOverlay}
            </div>
          )}
          {workspaceStartAction && (
            <div className={dockedPanel
              ? 'absolute bottom-[calc(42%+0.5rem)] left-2 z-20 @min-[63rem]:bottom-2'
              : 'absolute bottom-32 left-2 z-20 md:bottom-2'}>{workspaceStartAction}</div>
          )}
          {workspaceTopAction && (
            <div className='absolute top-2 left-1/2 z-20 w-max max-w-[calc(100%-1rem)] -translate-x-1/2'>
              {workspaceTopAction}
            </div>
          )}
          {compactFittingLayout && workspaceControlsAtBottom && !fixedWorkspaceControls && (
            <div ref={viewDockRef} className='absolute bottom-2 left-1/2 z-[51] w-max max-w-[calc(100%-1rem)] -translate-x-1/2 border border-borderColor bg-bgColor p-1'>
              {workspaceViewControls}
            </div>
          )}
        </div>
      </section>
      {compactFittingLayout && workspaceControlsAtBottom && fixedWorkspaceControls && createPortal(
        <div ref={viewDockRef} data-fixed-workspace-controls=''
          className='fixed bottom-2 left-1/2 z-40 w-max max-w-[calc(100%-1rem)] -translate-x-1/2 border border-borderColor bg-bgColor p-1'>
          {workspaceViewControls}
        </div>,
        document.body,
      )}
    </MeasurementUnitContext.Provider>
  );
}
