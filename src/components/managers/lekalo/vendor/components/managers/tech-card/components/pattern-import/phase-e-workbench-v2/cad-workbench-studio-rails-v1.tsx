import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import {
  Button,
  CheckboxCommon,
  Close,
  GroupLabel,
  GenericPopover,
  ChevronDownIcon,
  Pill,
  Row,
  Select,
  Text,
  ToggleSwitch,
  ViewSwitch,
} from 'ui';

import { cn } from 'lib/utility';

import {
  resolvePatternImportDxfPhaseECadSelectedOperationV1,
  type PatternImportDxfPhaseECadOperationNavigationV1,
} from 'components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-operation-navigation-v1';
import type { PatternImportDxfPhaseECadWorkbenchObjectPieceV1 } from 'components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-workbench-object-sidebar-v1';
import {
  MIN_SPLIT_TRACK_WIDTH,
  PatternImportDxfPhaseECadWorkbenchSplitShellV1,
  type PatternImportDxfPhaseECadWorkbenchSplitShellPropsV1,
} from './cad-workbench-split-shell-v1';
import { WorkbenchDivider } from './workbench-divider';

type Choice<T> = Readonly<{ value: T; label: string; swatchCss?: string; disabled?: boolean }>;
type Selection<T> = Readonly<{ value: T | null; options: readonly Choice<T>[] }>;
type LibrarySelection = Selection<string> & Readonly<{ allowClear?: boolean }>;

export type CadWorkbenchStudioSeamV1 = Readonly<{
  id: string;
  label: string;
  operationNumber?: number;
  sides?: readonly Readonly<{ pieceLabel: string; lengthLabel?: string }>[];
}>;

export type CadWorkbenchStudioRailsDataV1 = Readonly<{
  designName: string;
  form: Readonly<{
    mannequin: Selection<number>;
    mannequinVisible: boolean;
    pieces: readonly PatternImportDxfPhaseECadWorkbenchObjectPieceV1[];
    /** Uses each piece's objectKey when provided, otherwise its pieceId. */
    selectedPieceKeys: readonly string[];
  }>;
  library?: Readonly<{
    material: LibrarySelection;
    color: LibrarySelection;
    graphics: readonly Choice<string>[];
    appliedGraphicIds: readonly string[];
  }>;
  specs: Readonly<{
    size: Selection<string>;
    operations: PatternImportDxfPhaseECadOperationNavigationV1 | null;
  }>;
  seams: readonly CadWorkbenchStudioSeamV1[];
  /** When omitted, the selected operation determines which seams are highlighted. */
  selectedSeamId?: string | null;
}>;

/** Missing actions make their fields read-only. The caller owns all design and view selections. */
export type CadWorkbenchStudioRailsActionsV1 = Readonly<{
  onSelectPiece?: (key: string, options: Readonly<{ toggle: boolean }>) => void;
  onSelectMannequin?: (id: number) => void;
  onMannequinVisibleChange?: (visible: boolean) => void;
  onSelectMaterial?: (id: string | null) => void;
  onSelectColor?: (id: string | null) => void;
  onGraphicAppliedChange?: (id: string, applied: boolean) => void;
  onSelectSize?: (token: string) => void;
  onSelectOperation?: (index: number) => void;
  onSelectSeam?: (id: string) => void;
}>;

export type CadWorkbenchStudioRailsPropsV1 = Readonly<{
  data: CadWorkbenchStudioRailsDataV1;
  actions: CadWorkbenchStudioRailsActionsV1;
  shellProps: Omit<
    PatternImportDxfPhaseECadWorkbenchSplitShellPropsV1,
    'compactFittingLayout' | 'objectSidebar'
  >;
  className?: string;
  workspaceHeader?: Readonly<{
    document: ReactNode;
    history: ReactNode;
    actions: ReactNode;
    compact?: boolean;
    finishing: boolean;
    onModeChange: (finishing: boolean) => void;
    modeDisabled?: boolean;
  }>;
  formTools?: ReactNode;
  specsTools?: ReactNode;
  selectedSummary?: ReactNode;
  selectedSummaryTitle?: string;
  replaceSummary?: boolean;
  hideSummarySeams?: boolean;
  onOpenRightRail?: () => void;
  hideSummaryMaterials?: boolean;
  reviewOnly?: boolean;
  /** In review, use the right rail for Assembly Order without covering the 3D canvas. */
  reviewOperations?: ReactNode;
  /** Opens the summary rail: what stops the 3D build, above the piece and design summary. */
  assembly?: ReactNode;
  /** Replaces the graphics list with caller-owned controls, such as a per-piece print editor. */
  libraryContent?: ReactNode;
  libraryMaterialPicker?: ReactNode;
  hideMannequinControls?: boolean;
  libraryRequest?: Readonly<{ elementId: string; sequence: number }>;
  allSeams?: Readonly<{ visible: boolean; onToggle: () => void }>;
}>;

const STUDIO_VIEWS = [
  { value: 'form', label: 'Form' },
  { value: 'library', label: 'Library' },
  { value: 'specs', label: 'Specs' },
] as const;
type StudioView = (typeof STUDIO_VIEWS)[number]['value'];
type Rail = 'tools' | 'summary';

const RAIL_LABEL = { tools: 'Design tools', summary: 'Design Summary' } as const;

// Allow 720px for the existing split shell when both rails are docked.
const DOCK_MIN_WIDTH = 1200;

function selectedChoice<T>(selection: Selection<T>) {
  return selection.options.find(({ value }) => value === selection.value);
}

function ChoiceLabel({ choice }: { choice: Choice<string | number> }) {
  return (
    <span className='inline-flex min-w-0 items-center gap-1.5'>
      {choice.swatchCss && (
        <span
          aria-hidden
          className='size-3 shrink-0 border border-borderColor'
          style={{ backgroundColor: choice.swatchCss }}
        />
      )}
      <span className='min-w-0 [overflow-wrap:anywhere]'>{choice.label}</span>
    </span>
  );
}

function ValueRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <Row
      label={label}
      value={value}
      className='grid grid-cols-[auto_minmax(0,1fr)] items-start [&>span:last-child]:min-w-0 [&>span:last-child]:text-right [&>span:last-child]:[overflow-wrap:anywhere]'
    />
  );
}

function ChoiceField<T extends string | number>({
  label,
  selection,
  onSelect,
}: {
  label: string;
  selection: Selection<T>;
  onSelect?: (choice: T) => void;
}) {
  const current = selectedChoice(selection);
  const canChoose =
    onSelect &&
    selection.options.some(({ value, disabled }) => !disabled && value !== selection.value);
  if (!canChoose)
    return (
      <ValueRow label={label} value={current ? <ChoiceLabel choice={current} /> : 'Unassigned'} />
    );

  const items = selection.options.map((choice) => ({
    value: String(choice.value),
    label: <ChoiceLabel choice={choice} />,
    disabled: choice.disabled,
  }));
  return (
    <div className='flex min-w-0 flex-col gap-1'>
      <Text component='p' variant='label' size='micro'>
        {label}
      </Text>
      <Select
        name={label}
        placeholder={label}
        value={current ? String(current.value) : ''}
        items={items}
        fullWidth
        className='min-h-8 min-w-0 items-center'
        onValueChange={(value) => {
          const choice = selection.options.find((item) => String(item.value) === value);
          if (choice && !choice.disabled) onSelect?.(choice.value);
        }}
      />
    </div>
  );
}

function RailListItem({
  label,
  detail,
  selected,
  onClick,
  onToggleSelection,
  children,
}: {
  label: string;
  detail?: ReactNode;
  selected: boolean;
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  onToggleSelection?: () => void;
  children?: ReactNode;
}) {
  const className = cn(
    'flex min-h-8 min-w-0 flex-1 items-center gap-2 px-1.5 py-1 text-left text-control',
    selected && 'bg-pageBg font-bold',
  );
  const content = (
    <>
      <span className='min-w-0 flex-1 [overflow-wrap:anywhere]'>{label}</span>
      {detail !== undefined && (
        <span className='max-w-1/2 shrink-0 text-labelColor [overflow-wrap:anywhere]'>
          {detail}
        </span>
      )}
    </>
  );

  return (
    <li>
      <div className='flex min-w-0 items-center'>
        {onToggleSelection && (
          <CheckboxCommon
            cell
            checked={selected}
            onChange={onToggleSelection}
            aria-label={`Include ${label} in selection`}
            className='min-h-8 w-8 shrink-0 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:w-11'
          />
        )}
        {onClick ? (
          <Button
            variant='surface'
            className={cn(className, 'hover:bg-pageBg press:bg-pageBg press:text-textColor')}
            onPointerUp={
              onToggleSelection
                ? (event: PointerEvent<HTMLButtonElement>) => {
                    if (event.button === 0 && event.ctrlKey) onToggleSelection();
                  }
                : undefined
            }
            onContextMenu={
              onToggleSelection
                ? (event: MouseEvent<HTMLButtonElement>) => {
                    if (event.ctrlKey) event.preventDefault();
                  }
                : undefined
            }
            onClick={
              onToggleSelection
                ? (event: MouseEvent<HTMLButtonElement>) => {
                    if (!event.ctrlKey || !event.detail) onClick(event);
                  }
                : onClick
            }
            aria-pressed={selected}
          >
            {content}
          </Button>
        ) : (
          <div className={className}>{content}</div>
        )}
      </div>
      {children}
    </li>
  );
}

function FormFields({
  form,
  actions,
  hideMannequinControls,
}: {
  form: CadWorkbenchStudioRailsDataV1['form'];
  actions: CadWorkbenchStudioRailsActionsV1;
  hideMannequinControls?: boolean;
}) {
  return (
    <div className='space-y-stack'>
      {!hideMannequinControls && (
        <>
          <ChoiceField
            label='Mannequin'
            selection={form.mannequin}
            onSelect={actions.onSelectMannequin}
          />
          {actions.onMannequinVisibleChange && form.mannequin.value !== null ? (
            <ToggleSwitch
              label='Show mannequin'
              checked={form.mannequinVisible}
              onCheckedChange={actions.onMannequinVisibleChange}
            />
          ) : form.mannequin.value !== null ? (
            <ValueRow
              label='Mannequin visibility'
              value={form.mannequinVisible ? 'Visible' : 'Hidden'}
            />
          ) : null}
        </>
      )}
      <div>
        <GroupLabel flush lead={<Pill>{form.pieces.length}</Pill>}>
          Patterns
        </GroupLabel>
        <ul className='divide-y divide-hairline' aria-label='Patterns'>
          {form.pieces.map((piece) => {
            const key = piece.objectKey ?? piece.pieceId;
            return (
              <RailListItem
                key={key}
                label={piece.label}
                detail={
                  piece.statusLabel ??
                  (piece.quantity !== undefined ? `×${piece.quantity}` : undefined)
                }
                selected={form.selectedPieceKeys.includes(key)}
                onToggleSelection={
                  piece.focusable !== false && actions.onSelectPiece
                    ? () => actions.onSelectPiece?.(key, { toggle: true })
                    : undefined
                }
                onClick={
                  piece.focusable !== false && actions.onSelectPiece
                    ? (event) =>
                        actions.onSelectPiece?.(key, {
                          toggle: event.shiftKey || event.ctrlKey || event.metaKey,
                        })
                    : undefined
                }
              />
            );
          })}
        </ul>
      </div>
    </div>
  );
}

function LibraryFields({
  library,
  actions,
  libraryContent,
  libraryMaterialPicker,
}: {
  library: CadWorkbenchStudioRailsDataV1['library'];
  actions: CadWorkbenchStudioRailsActionsV1;
  libraryContent?: ReactNode;
  libraryMaterialPicker?: ReactNode;
}) {
  if (!library) return libraryContent ?? <Text variant='label'>Library unavailable</Text>;

  return (
    <div className='space-y-stack'>
      {libraryMaterialPicker ?? (
        <LibraryChoice
          label='Material'
          selection={library.material}
          onSelect={actions.onSelectMaterial}
        />
      )}
      <LibraryChoice label='Color' selection={library.color} onSelect={actions.onSelectColor} />
      {libraryContent ?? (
        <div>
          <GroupLabel flush>Graphics</GroupLabel>
          {library.graphics.length ? (
            <ul className='divide-y divide-hairline' aria-label='Graphics'>
              {library.graphics.map((graphic) => {
                const applied = library.appliedGraphicIds.includes(graphic.value);
                return (
                  <RailListItem
                    key={graphic.value}
                    label={graphic.label}
                    selected={applied}
                    detail={applied ? <span aria-hidden>Applied</span> : undefined}
                    onClick={
                      !graphic.disabled && actions.onGraphicAppliedChange
                        ? () => actions.onGraphicAppliedChange?.(graphic.value, !applied)
                        : undefined
                    }
                  />
                );
              })}
            </ul>
          ) : (
            <Text variant='label'>No graphics</Text>
          )}
        </div>
      )}
    </div>
  );
}

function LibraryChoice({
  label,
  selection,
  onSelect,
}: {
  label: string;
  selection: LibrarySelection;
  onSelect?: (value: string | null) => void;
}) {
  return (
    <ChoiceField<string>
      label={label}
      selection={
        selection.allowClear
          ? {
              value: selection.value ?? '',
              options: [{ value: '', label: 'None' }, ...selection.options],
            }
          : selection
      }
      onSelect={onSelect && ((value) => onSelect(value || null))}
    />
  );
}

function SpecsFields({
  specs,
  actions,
  reviewOnly,
}: {
  specs: CadWorkbenchStudioRailsDataV1['specs'];
  reviewOnly?: boolean;
  actions: CadWorkbenchStudioRailsActionsV1;
}) {
  const operations = specs.operations?.items ?? [];
  if (reviewOnly)
    return (
      <ChoiceField label='Pattern size' selection={specs.size} onSelect={actions.onSelectSize} />
    );
  return (
    <div className='space-y-stack'>
      <ChoiceField label='Size' selection={specs.size} onSelect={actions.onSelectSize} />
      <div>
        <GroupLabel flush lead={<Pill>{operations.length}</Pill>}>
          Operations
        </GroupLabel>
        <ol className='divide-y divide-hairline' aria-label='Assembly operations'>
          {operations.map((operation) => (
            <RailListItem
              key={operation.index}
              label={operation.title}
              detail={operation.operationNumber}
              selected={operation.index === specs.operations?.selectedIndex}
              onClick={
                actions.onSelectOperation && (() => actions.onSelectOperation?.(operation.index))
              }
            />
          ))}
        </ol>
      </div>
    </div>
  );
}

function DesignSummary({
  data,
  onSelectSeam,
  allSeams,
  hideSeams,
  hideMaterials,
  reviewOnly,
}: {
  data: CadWorkbenchStudioRailsDataV1;
  onSelectSeam?: CadWorkbenchStudioRailsActionsV1['onSelectSeam'];
  allSeams?: CadWorkbenchStudioRailsPropsV1['allSeams'];
  hideSeams?: boolean;
  hideMaterials?: boolean;
  reviewOnly?: boolean;
}) {
  const { specs, form, library, seams, selectedSeamId } = data;
  const activeOperation = resolvePatternImportDxfPhaseECadSelectedOperationV1(specs.operations);
  const material = library && selectedChoice(library.material);
  const color = library && selectedChoice(library.color);
  const size = selectedChoice(specs.size);
  const graphics = library?.graphics.filter(({ value }) =>
    library.appliedGraphicIds.includes(value),
  );

  return (
    <>
      {!reviewOnly && (
        <Text component='h3' className='mb-2 font-bold [overflow-wrap:anywhere]'>
          {data.designName}
        </Text>
      )}
      {!reviewOnly && size && <ValueRow label='Size' value={size.label} />}
      {!reviewOnly && <ValueRow label='Patterns' value={form.pieces.length} />}
      {!hideMaterials && material && <ValueRow label='Material' value={<ChoiceLabel choice={material} />} />}
      {!hideMaterials && color && <ValueRow label='Color' value={<ChoiceLabel choice={color} />} />}
      {graphics && graphics.length > 0 && (
        <ValueRow label='Graphics' value={graphics.map(({ label }) => label).join(', ')} />
      )}
      {!hideSeams && (
        <div className='flex items-center justify-between gap-2'>
          <GroupLabel lead={reviewOnly ? undefined : <Pill>{seams.length}</Pill>}>
            {reviewOnly ? `Seams (${seams.length})` : 'Seams'}
          </GroupLabel>
          {allSeams && (
            <Button
              size='xs'
              variant='secondary'
              aria-pressed={allSeams.visible}
              onClick={allSeams.onToggle}
            >
              All seams
            </Button>
          )}
        </div>
      )}
      {!hideSeams && !reviewOnly && (
        <ol className='divide-y divide-hairline' aria-label='Design seams'>
          {seams.map((seam) => {
            const selected =
              selectedSeamId === undefined
                ? activeOperation?.context.seamKeys.includes(seam.id) === true
                : seam.id === selectedSeamId;
            return (
              <RailListItem
                key={seam.id}
                label={seam.label}
                detail={seam.operationNumber}
                selected={selected}
                onClick={onSelectSeam && (() => onSelectSeam(seam.id))}
              >
                {selected && seam.sides && (
                  <div className='px-1.5 pb-1 text-control'>
                    {seam.sides.map((side, index) => (
                      <ValueRow
                        key={index}
                        label={side.pieceLabel}
                        value={side.lengthLabel ?? null}
                      />
                    ))}
                  </div>
                )}
              </RailListItem>
            );
          })}
        </ol>
      )}
    </>
  );
}

export function CadWorkbenchStudioRailsV1({
  data,
  actions,
  shellProps,
  className,
  libraryContent,
  libraryMaterialPicker,
  hideMannequinControls,
  libraryRequest,
  workspaceHeader,
  formTools,
  specsTools,
  selectedSummary,
  selectedSummaryTitle = 'Piece Summary',
  replaceSummary,
  hideSummarySeams,
  onOpenRightRail,
  hideSummaryMaterials,
  allSeams,
  reviewOnly,
  reviewOperations,
  assembly,
}: CadWorkbenchStudioRailsPropsV1) {
  const { fittingTools, ...workspace } = shellProps;
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const toolsTriggerRef = useRef<HTMLButtonElement>(null);
  const summaryTriggerRef = useRef<HTMLButtonElement>(null);
  const toolsRef = useRef<HTMLElement>(null);
  const summaryRef = useRef<HTMLElement>(null);
  const pendingFocus = useRef<Rail | null>(null);
  const [rootWidth, setRootWidth] = useState(0);
  const docked = rootWidth >= DOCK_MIN_WIDTH;
  const [widths, setWidths] = useState({ tools: 180, summary: 288, assembly: 288 });
  const [dockedOpen, setDockedOpen] = useState({ tools: true, summary: true });
  const [overlay, setOverlay] = useState<Rail | null>(null);
  const [view, setView] = useState<StudioView>('form');
  const requestedLibrary = useRef<typeof libraryRequest>(undefined);
  const focusedLibrary = useRef<typeof libraryRequest>(undefined);
  const [showAssembly, setShowAssembly] = useState(false);
  const compact = Boolean(workspaceHeader?.compact);
  const [panelsOpen, setPanelsOpen] = useState(false);
  const panelTrigger = useRef<HTMLButtonElement>(null);
  const [viewSlot, setViewSlot] = useState<HTMLDivElement | null>(null);
  const globalHeaderRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const toolbar = globalHeaderRef.current ?? toolsTriggerRef.current?.closest('header');
    if (!root || !toolbar) return;
    let wasDocked = false;
    const measure = () => {
      const next = root.clientWidth >= DOCK_MIN_WIDTH;
      if (wasDocked && !next) {
        const focus = document.activeElement;
        setOverlay(
          toolsRef.current?.contains(focus)
            ? 'tools'
            : summaryRef.current?.contains(focus)
              ? 'summary'
              : null,
        );
      }
      wasDocked = next;
      setRootWidth(root.clientWidth);
      root.style.setProperty('--cad-studio-toolbar-height', `${toolbar.offsetHeight}px`);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    observer.observe(toolbar);
    return () => observer.disconnect();
  }, []);

  const toolsOpen = docked ? dockedOpen.tools : overlay === 'tools';
  const summaryOpen = !workspace.dockWorkspaceOverlay && (docked ? dockedOpen.summary : overlay === 'summary');

  useLayoutEffect(() => {
    const rail = pendingFocus.current;
    const panel =
      rail === 'tools' && toolsOpen
        ? toolsRef.current
        : rail === 'summary' && summaryOpen
          ? summaryRef.current
          : null;
    if (!panel) return;
    pendingFocus.current = null;
    (panel.querySelector<HTMLElement>('[data-studio-close]') ?? panel).focus();
  }, [toolsOpen, summaryOpen, showAssembly]);

  useLayoutEffect(() => {
    if (!libraryRequest || requestedLibrary.current === libraryRequest) return;
    requestedLibrary.current = libraryRequest;
    setView('library');
    if (docked) setDockedOpen((current) => ({ ...current, tools: true }));
    else setOverlay('tools');
  }, [libraryRequest, docked]);

  useLayoutEffect(() => {
    if (!libraryRequest || focusedLibrary.current === libraryRequest || !toolsOpen || view !== 'library') return;
    const target = toolsRef.current?.querySelector<HTMLElement>('#' + CSS.escape(libraryRequest.elementId));
    if (!target) return;
    focusedLibrary.current = libraryRequest;
    target.scrollIntoView({ block: 'nearest' });
    target.focus({ preventScroll: true });
  }, [libraryRequest, toolsOpen, view]);

  function changeRail(rail: Rail, open: boolean) {
    if (rail === 'summary' && open) onOpenRightRail?.();
    pendingFocus.current = open ? rail : null;
    if (docked) setDockedOpen((current) => ({ ...current, [rail]: open }));
    else setOverlay(open ? rail : null);
    if (!open) (compact ? panelTrigger : rail === 'tools' ? toolsTriggerRef : summaryTriggerRef).current?.focus();
  }

  // A wider rail must not push Both into the automatic single-view fallback.
  // Recompute the limits on a window resize without losing the user's preferred widths.
  const rightKey = showAssembly && reviewOperations ? 'assembly' : 'summary';
  const space = docked ? rootWidth - MIN_SPLIT_TRACK_WIDTH : rootWidth - 32;
  const leftWidth = Math.min(widths.tools, space - (docked && summaryOpen ? 240 : 0));
  const rightWidth = Math.min(widths[rightKey], space - (docked && toolsOpen ? leftWidth : 0));

  function renderRail(rail: Rail, children: ReactNode) {
    const tools = rail === 'tools';
    const isOpen = tools ? toolsOpen : summaryOpen;
    const resizable = Boolean(workspaceHeader && rootWidth >= 640);
    const key = tools ? 'tools' : rightKey;
    const width = tools ? leftWidth : rightWidth;
    const otherWidth = tools ? (summaryOpen ? rightWidth : 0) : (toolsOpen ? leftWidth : 0);
    const railId = `${id}-${rail}`;
    return (
      <aside
        id={railId}
        ref={tools ? toolsRef : summaryRef}
        hidden={!isOpen}
        aria-labelledby={`${railId}-title`}
        tabIndex={-1}
        data-cad-studio-rail={rail}
        style={resizable ? { width } : undefined}
        className={cn(
          'min-h-0 shrink-0 bg-bgColor',
          docked && 'relative',
          tools
            ? cn('left-0 border-r border-borderColor', workspaceHeader ? 'w-45' : 'w-56')
            : cn('right-0 border-l border-borderColor', workspaceHeader ? 'w-72' : 'w-64'),
          !docked &&
            'absolute bottom-0 top-(--cad-studio-toolbar-height) z-10 max-w-[calc(100%-2rem)]',
        )}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.defaultPrevented) return;
          event.preventDefault();
          event.stopPropagation();
          changeRail(rail, false);
        }}
      >
        {isOpen && (
          <div className='flex h-full flex-col'>
            <header className='flex min-h-9 shrink-0 items-center justify-between gap-2 border-b border-borderColor bg-pageBg pl-3 pr-1'>
              <Text id={`${railId}-title`} component='h2' className='font-bold'>
                {!tools && showAssembly && reviewOperations
                  ? 'Assembly Order'
                  : !tools && selectedSummary
                    ? selectedSummaryTitle
                    : RAIL_LABEL[rail]}
              </Text>
              {(!reviewOnly || !docked) && (
                <Close
                  size='sm'
                  className='mx-2'
                  aria-label={`Close ${RAIL_LABEL[rail]}`}
                  data-studio-close=''
                  onClick={() => changeRail(rail, false)}
                />
              )}
            </header>
            {children}
            {resizable && (
              <WorkbenchDivider
                label={'Resize ' + (key === 'assembly' ? 'Assembly Order' : RAIL_LABEL[rail])}
                className={cn('absolute inset-y-0 h-full', tools ? '-right-px' : '-left-px')}
                reverse={!tools}
                min={tools ? 180 : 240}
                max={space - (docked ? otherWidth : 0)}
                value={width}
                onResize={(next) => setWidths((previous) => ({ ...previous, [key]: Math.round(next) }))}
                onCollapseMin={() => changeRail(rail, false)}
              />
            )}
          </div>
        )}
      </aside>
    );
  }

  const writeActions: CadWorkbenchStudioRailsActionsV1 = workspace.editingLocked ? {} : actions;

  const mode = workspaceHeader?.finishing ? 'Finish' : 'Pattern';
  const modes = workspaceHeader && (
    <div role='group' aria-label='Editing workspace' className='flex shrink-0 gap-1'>
      {(['Pattern', 'Finishing'] as const).map((label) => {
        const finishing = label === 'Finishing';
        const selected = workspaceHeader.finishing === finishing;
        return (
          <Button
            key={label}
            type='button'
            size='xs'
            variant={!compact ? 'simpleReverse' : selected ? 'main' : 'secondary'}
            aria-pressed={selected}
            disabled={workspaceHeader.modeDisabled}
            className={compact ? undefined : 'border-b-2 border-transparent px-2 hover:bg-pageBg aria-pressed:border-textColor aria-pressed:font-bold disabled:opacity-40'}
            onClick={() => workspaceHeader.onModeChange(finishing)}
          >
            {label}
          </Button>
        );
      })}
    </div>
  );
  const flatPanels = workspaceHeader && !compact;
  const panelClass = flatPanels
    ? 'px-2 hover:underline aria-expanded:bg-pageBg'
    : 'min-h-6';
  const railToggles = (
    <div className={compact ? 'grid gap-1' : 'flex items-center gap-1'}>
      <Button
        ref={toolsTriggerRef}
        variant={flatPanels ? 'simpleReverse' : toolsOpen ? 'main' : 'secondary'}
        size='xs'
        className={panelClass}
        aria-expanded={toolsOpen}
        aria-controls={`${id}-tools`}
        aria-label={reviewOnly ? 'Design tools' : undefined}
        onClick={() => changeRail('tools', !toolsOpen)}
      >
        {reviewOnly ? 'Tools' : 'Studio'}
      </Button>
      <Button
        ref={summaryTriggerRef}
        variant={flatPanels ? 'simpleReverse' : summaryOpen && !showAssembly ? 'main' : 'secondary'}
        size='xs'
        className={panelClass}
        aria-expanded={summaryOpen && !showAssembly}
        aria-controls={`${id}-summary`}
        aria-label={reviewOnly ? 'Design Summary' : undefined}
        title={reviewOnly ? 'Design Summary' : undefined}
        onClick={() => {
          setShowAssembly(false);
          changeRail('summary', showAssembly || !summaryOpen);
        }}
      >
        {reviewOnly && !compact ? 'Summary' : 'Design Summary'}
      </Button>
      {reviewOperations && (
        <Button
          variant={flatPanels ? 'simpleReverse' : summaryOpen && showAssembly ? 'main' : 'secondary'}
          size='xs'
          className={panelClass}
          aria-expanded={summaryOpen && showAssembly}
          aria-controls={`${id}-summary`}
          onClick={() => {
            const open = !summaryOpen || !showAssembly;
            setShowAssembly(open);
            changeRail('summary', open || docked);
          }}
        >
          Assembly Order
        </Button>
      )}
    </div>
  );
  return (
    <div
      ref={rootRef}
      className={cn(
        'relative isolate flex h-[calc(100dvh-6rem)] min-h-0 w-full overflow-hidden',
        workspaceHeader && '@container/studio flex-col',
        className,
      )}
      data-cad-studio-rails={docked ? 'docked' : 'compact'}
    >
      {workspaceHeader && (
        <header
          ref={globalHeaderRef}
          aria-label='Workbench document'
          data-cad-document-bar=''
          className={cn(
            'relative z-20 flex shrink-0 items-center gap-1 border-b border-borderColor bg-bgColor py-1',
            compact
              ? 'ui-command-strip justify-center px-1 [&_button]:px-1 [&>h1]:max-w-none [&>h1]:flex-1'
              : 'gap-3 px-2 [&_button]:uppercase [&_button[aria-label="File_actions"]]:normal-case [&_button]:tracking-normal [&_button]:text-control [&_button]:min-h-8 [@media(pointer:coarse)]:[&_button]:min-h-11 [@media(pointer:coarse)]:[&_button]:min-w-11',
          )}
        >
          {compact ? (
            <>
              {workspaceHeader.document}
              <GenericPopover
                noTail
                open={panelsOpen}
                onOpenChange={setPanelsOpen}
                className='w-72 max-w-[calc(100vw-1rem)]'
                triggerRef={panelTrigger}
                triggerProps={{ asChild: true }}
                contentProps={{
                  'aria-label': 'Editing modes and panels',
                  sideOffset: 4,
                  onCloseAutoFocus: (event) => {
                    if (overlay) event.preventDefault();
                  },
                }}
                openElement={
                  <Button
                    size='xs'
                    variant={panelsOpen || overlay ? 'main' : 'secondary'}
                    className='flex items-center justify-center gap-1'
                    aria-label={mode + ' tools and panels'}
                  >
                    {mode}
                    <ChevronDownIcon aria-hidden className='size-3' />
                  </Button>
                }
              >
                <div
                  className='grid gap-2 [&_button]:min-h-11 [&_[role=group]>button]:flex-1'
                  onClick={(event) => {
                    if (event.target instanceof Element && event.target.closest('button')) setPanelsOpen(false);
                  }}
                >
                  {modes}
                  {railToggles}
                </div>
              </GenericPopover>
              <div ref={setViewSlot} />
              {workspaceHeader.history}
            </>
          ) : (
            <>
              <div className='flex min-w-0 items-center gap-1 flex-1 [&>[role=group]]:shrink-0'>
                {workspaceHeader.document}
                {workspaceHeader.history}
              </div>
              {modes}
              <div className='ml-auto flex min-w-max items-center justify-end gap-3 flex-1'>
                {railToggles}
                <div className='flex items-center gap-1 border-l border-hairline pl-3'>
                  {workspaceHeader.actions}
                </div>
              </div>
            </>
          )}
        </header>
      )}
      <div className='flex min-h-0 min-w-0 flex-1 overflow-hidden'>
        {renderRail(
          'tools',
          <>
            <div className='shrink-0 border-b border-hairline p-2'>
              <ViewSwitch
                value={view}
                options={STUDIO_VIEWS}
                onChange={setView}
                label='Design tools view'
                columns={3}
                className={cn(
                  '[&>[role=radio]]:justify-center',
                  workspaceHeader && '[&>[role=radio]]:px-0.5',
                )}
              />
            </div>
            <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain p-3'>
              {view === 'form' && (
                <>
                  {formTools}
                  <FormFields
                    form={data.form}
                    actions={actions}
                    hideMannequinControls={hideMannequinControls}
                  />
                </>
              )}
              {view === 'library' && (
                <LibraryFields
                  library={data.library}
                  actions={writeActions}
                  libraryContent={libraryContent}
                  libraryMaterialPicker={libraryMaterialPicker}
                />
              )}
              {view === 'specs' && (
                <>
                  {specsTools}
                  <SpecsFields
                    specs={data.specs}
                    reviewOnly={reviewOnly}
                    actions={{ ...actions, onSelectSize: writeActions.onSelectSize }}
                  />
                </>
              )}
            </div>
          </>,
        )}
        <div
          className='isolate flex min-h-0 min-w-0 flex-1 flex-col [&>section]:h-full'
          onFocusCapture={(event) => {
            if (
              !docked &&
              overlay &&
              !toolsTriggerRef.current?.contains(event.target) &&
              !summaryTriggerRef.current?.contains(event.target) &&
              event.target.matches(':focus-visible')
            )
              setOverlay(null);
          }}
        >
          <PatternImportDxfPhaseECadWorkbenchSplitShellV1
            {...workspace}
            viewSlot={compact ? viewSlot : null}
            operationsPanel={reviewOperations ? null : workspace.operationsPanel}
            compactFittingLayout
            fittingTools={
              <>
                {fittingTools}
                {!workspaceHeader && railToggles}
              </>
            }
          />
        </div>
        {renderRail(
          'summary',
          showAssembly && reviewOperations ? (
            <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain'>
              {assembly && <div className='px-3 pt-3'>{assembly}</div>}
              {reviewOperations}
            </div>
          ) : (
            <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain p-3'>
              {!replaceSummary && assembly}
              {selectedSummary}
              {!replaceSummary && (
                <DesignSummary
                  data={data}
                  onSelectSeam={reviewOnly ? undefined : actions.onSelectSeam}
                  allSeams={allSeams}
                  hideSeams={hideSummarySeams}
                  hideMaterials={hideSummaryMaterials}
                  reviewOnly={reviewOnly}
                />
              )}
            </div>
          ),
        )}
      </div>
    </div>
  );
}
