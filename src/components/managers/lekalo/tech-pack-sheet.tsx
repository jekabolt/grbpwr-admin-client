import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, ChevronRightIcon, DownloadIcon, EnterFullScreenIcon, GroupLabel, Row, Text, ViewSwitch, EmptyCell } from 'ui';
import { downloadFile } from 'lib/pattern-export/download';
import { usePatternImportDxfPhaseECadWorkbenchMeasurementUnitV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-workbench-split-shell-v1';

import type { ShirtProjectState } from './export-project';
import { makeShirtTechPack, techPackSections } from './export-tech-pack';
import type { ShirtFixture } from './fixture';
import { shirtTechPackData } from './tech-pack-data';
import { techPackFlats } from './tech-flats';
import type { ShirtClothFrame } from './simulation';
import { ShirtTechFlatsSheet } from './tech-flats-sheet';
import { ShirtCalloutTable, type CalloutPlacement } from './callout-table';
import type { ShirtCallout } from './callouts';
import { BodyMeasurementChart } from './body-measurement-chart';
import { ShirtPomTable } from './pom-table';
import { measurementLabels } from './pom-revision';
import { chestPomId } from './chest-adjustment';
import { emptyMeasurementSpec, shirtDemoPoms, type ShirtMeasurementSpec, type ShirtPom } from './points-of-measure';

const SHEETS = [
  { value: 'overview', label: 'Overview' },
  { value: 'flats', label: 'Flats' },
  { value: 'body', label: 'Body' },
  { value: 'measurements', label: 'Measurements' },
  { value: 'callouts', label: 'Callouts' },
  { value: 'materials', label: 'Materials' },
  { value: 'artworks', label: 'Artworks' },
] as const;

export type ShirtTechPackTab = (typeof SHEETS)[number]['value'];

const headerActionClass =
  'inline-flex min-h-8 items-center justify-center gap-1 whitespace-nowrap px-1 text-control uppercase text-labelColor hover:bg-pageBg hover:text-textColor disabled:hover:bg-transparent disabled:hover:text-labelColor';

export function ShirtTechPackSheet({
  fixture,
  project,
  onMeasure, onMeasure3D, canMeasure3D, measuring3D, measured3D,
  onShowPom, onAdjustChest,
  onChangePoms, onChangeMeasurementSpec, onImportPoms,
  flatStitches, onFlatStitches, flatFitting,
  sheet, onSheetChange, expanded, onExpandedChange, activePomId, focusPomId,
  activeCallout, focusCallout, calloutPlacement, annotationMove, onSelectCallout, onChangeCallouts, onPlaceCallout,
  onCancelCalloutPlacement,
}: {
  fixture: ShirtFixture;
  project: ShirtProjectState;
  onMeasure: (acrossPieces?: boolean) => void;
  onMeasure3D: () => void;
  canMeasure3D: boolean;
  measuring3D: boolean;
  measured3D: ReadonlyMap<string, number>;
  onShowPom: (id: string | undefined) => void;
  onAdjustChest?: () => void;
  onChangePoms: (rows: readonly ShirtPom[]) => void;
  onChangeMeasurementSpec: (spec: ShirtMeasurementSpec) => void;
  onImportPoms: (rows: readonly ShirtPom[], sizes: readonly string[]) => void;
  flatStitches: boolean;
  flatFitting?: ShirtClothFrame;
  onFlatStitches: (visible: boolean) => void;
  sheet: ShirtTechPackTab;
  onSheetChange: (sheet: ShirtTechPackTab) => void;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  activePomId?: string;
  focusPomId?: string;
  activeCallout?: string;
  focusCallout?: string;
  calloutPlacement?: CalloutPlacement;
  annotationMove?: { instructions: string; cancel: () => void };
  onSelectCallout: (id: string) => void;
  onChangeCallouts: (rows: readonly ShirtCallout[]) => void;
  onPlaceCallout: (id: string, view: '2d' | '3d') => void;
  onCancelCalloutPlacement: () => void;
}) {
  const [grading, setGrading] = useState(false);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const measurement = usePatternImportDxfPhaseECadWorkbenchMeasurementUnitV1();
  const unit = measurement?.unit ?? 'cm';
  const data = useMemo(() => shirtTechPackData(fixture, project, unit), [fixture, project, unit]);
  const sizeLabels = measurementLabels(data.pomGrades, project.editable?.geometry.grading?.sheets);
  const { placements, shirtReference } = project;
  const flats = useMemo(() => sheet === 'flats' ? techPackFlats(fixture, { placements, shirtReference }, flatFitting) : undefined,
    [sheet, fixture, placements, shirtReference, flatFitting]);
  const sheetRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const panel = sheetRef.current?.closest('[data-cad-workspace-overlay]');
    if (panel) panel.scrollTop = 0;
  }, [sheet]);
  useEffect(() => {
    if (sheet !== 'measurements' || !focusPomId) return;
    const row = Array.from(sheetRef.current?.querySelectorAll<HTMLButtonElement>('[data-pom-id]') ?? [])
      .find((button) => button.dataset.pomId === focusPomId);
    const target = focusPomId === chestPomId
      ? sheetRef.current?.querySelector<HTMLButtonElement>('[data-chest-adjustment-trigger]') ?? row
      : row;
    target?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    target?.focus({ preventScroll: true });
  }, [sheet, focusPomId]);

  async function save() {
    setExporting(true);
    setError('');
    try {
      const file = await makeShirtTechPack(fixture, project, techPackSections, unit, { stitches: flatStitches, fitting: flatFitting });
      downloadFile(file.blob, file.fileName);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setExporting(false);
    }
  }

  const workbenchSheet = sheet === 'measurements' || sheet === 'callouts';
  return (
    <section ref={sheetRef} aria-label='Techpack'
      className={`@container mx-auto p-2 md:p-3 ${workbenchSheet ? expanded ? 'max-w-[100rem]' : '' : 'max-w-4xl'}`}>
      <header className={`border-b border-hairline bg-bgColor px-2 py-1 @min-[22rem]:px-3 @min-[22rem]:py-2 ${workbenchSheet ? 'sticky top-0 z-30' : ''}`}>
        <div className='flex flex-wrap items-center justify-between gap-x-2 gap-y-1'>
          <Text component='h2' size='control' className='min-w-0 break-words font-bold'>
            Techpack · {fixture.projection.sizeToken}
          </Text>
          <div className='ml-auto flex items-center gap-1'>
            {workbenchSheet && (
              <Button type='button' variant='default'
                aria-label={expanded ? 'Dock Tech Pack' : 'Full view, expand Tech Pack'}
                aria-expanded={expanded}
                className={headerActionClass} onClick={() => onExpandedChange(!expanded)}>
                {expanded ? (
                  <ChevronRightIcon width={14} height={14} aria-hidden />
                ) : (
                  <EnterFullScreenIcon width={14} height={14} aria-hidden />
                )}
                <span className='@max-[22rem]:sr-only'>{expanded ? 'Dock' : 'Full view'}</span>
              </Button>
            )}
            <Button type='button' variant='default' className={headerActionClass}
              disabled={exporting} aria-busy={exporting} onClick={save}>
              <DownloadIcon width={14} height={14} aria-hidden />
              <span><span className='@max-[22rem]:sr-only'>Export </span>PDF</span>
            </Button>
          </div>
        </div>
        <ViewSwitch
          label='Techpack sheet'
          options={SHEETS}
          value={sheet}
          onChange={onSheetChange}
          className='mt-1 flex w-full flex-wrap [&>[role=radio]]:flex-auto [&>[role=radio]]:min-h-8 [&>[role=radio]]:px-1'
        />
        {annotationMove && (
          <div className='mt-2 flex flex-wrap items-center justify-between gap-2 border border-highlightColor bg-bgColor px-2 py-1 text-micro'>
            <span role='status'>{annotationMove.instructions}</span>
            <Button type='button' size='xs' variant='secondary' className='min-h-7' onClick={annotationMove.cancel}>
              Cancel move
            </Button>
          </div>
        )}
      </header>
      <div
        className={`space-y-px bg-bgColor p-3
          [&>[data-row]]:grid [&>[data-row]]:gap-y-1
          [&>[data-row]>span]:min-w-0 [&>[data-row]>span]:[overflow-wrap:anywhere]
          ${sheet === 'overview'
            ? '[&>[data-row]]:grid-cols-[minmax(0,1fr)_auto] [&>[data-row]]:gap-x-2 [&>[data-row]>span:nth-child(2)]:text-right'
            : '[&>[data-row]]:grid-cols-1 @min-[34rem]:[&>[data-row]]:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] @min-[34rem]:[&>[data-row]>span:nth-child(2)]:text-right'}`}
        aria-label='Active sheet'
      >
        {sheet === 'overview' && (
          <>
            <GroupLabel>Shirt</GroupLabel>
            <Row label='Sample size' value={fixture.projection.sizeToken} />
            <Row label='Pattern pieces' value={fixture.pieces.length} />
            <Row label='Operations' value={fixture.seams.length} />
            <Row label='Drawings' value={
              <Button type='button' size='xs' variant='underline' onClick={() => onSheetChange('flats')}>View flats</Button>
            } />
          </>
        )}
        {sheet === 'flats' && <ShirtTechFlatsSheet flats={flats} size={data.size}
          stitches={flatStitches} onStitches={onFlatStitches} hasSewing={fixture.seams.length > 0} />}
        {sheet === 'body' && (
          <BodyMeasurementChart rows={data.bodyRows} sizes={data.pomGrades} unit={unit}
            spec={project.measurementSpec ?? emptyMeasurementSpec} onChange={onChangeMeasurementSpec} />
        )}
        {sheet === 'measurements' && (
          <ShirtPomTable rows={data.poms} sizes={data.pomGrades} labels={sizeLabels} base={data.sampleSize} fitSize={data.size}
            unit={unit} grading={grading} onGradingChange={setGrading} spec={project.measurementSpec ?? emptyMeasurementSpec}
            activeId={activePomId} measured3D={measured3D} onShow={onShowPom} onAdjustChest={onAdjustChest}
            onDraw={onMeasure} onMeasure3D={onMeasure3D} canMeasure3D={canMeasure3D} measuring3D={measuring3D}
            bodyRows={data.bodyRows} onOpenBodyChart={() => onSheetChange('body')}
            demoRows={shirtDemoPoms(fixture, (project.pointsOfMeasure ?? []))}
            onChange={onChangePoms} onChangeSpec={onChangeMeasurementSpec} onImport={onImportPoms} />
        )}
        {sheet === 'materials' && (
          <>
            <Row label='Main fabric' value={data.fabricName ?? <EmptyCell />} />
            <Row label='Color' value={data.color ?? <EmptyCell />} />
            {data.fabricWeightGsm && (
              <Row label='Fabric weight' value={`${data.fabricWeightGsm} g/m²`} />
            )}
            {data.colorway && <Row label='Colorway' value={data.colorway} />}
            {data.waistbands.map(({ id, label, value }) => <Row key={id} label={label} value={value} />)}
            {data.zippers.map(({ id, name, installation, specification, dimensions, colors, operations }) => (
              <Row
                key={id}
                label={'Zipper · ' + name}
                className='flex-wrap [&>span:last-child]:max-w-full'
                value={(
                  <span className='grid gap-1 [overflow-wrap:anywhere]'>
                    <span>{installation} · {specification}</span>
                    <span>{dimensions} · {operations}</span>
                    <span>{colors}</span>
                  </span>
                )}
              />
            ))}
            {data.interfacings.map(({ pieceId, piece, article, value }) => (
              <Row key={pieceId} label={article + ' · ' + piece} value={value} />
            ))}
            {data.trimMaterials.map(({ id, label, value }) => (
              <Row key={id} label={label} value={value} className='flex-wrap [&>span:last-child]:max-w-full' />
            ))}
          </>
        )}
        {sheet === 'callouts' && (
          <ShirtCalloutTable rows={data.callouts} active={activeCallout} focusId={focusCallout}
            placement={calloutPlacement} canPick3D={canMeasure3D}
            pieceName={(id) => fixture.pieceDisplayNames.get(id) ?? id}
            onSelect={onSelectCallout} onChange={onChangeCallouts} onPlace={onPlaceCallout}
            onCancelPlacement={onCancelCalloutPlacement} />
        )}
        {sheet === 'artworks' &&
          (data.artworks.length ? (
            data.artworks.map(({ pieceId, pieceName, name, dimensions }) => (
              <Row
                key={pieceId}
                label={pieceName}
                value={dimensions ? `${name} · ${dimensions}` : name}
              />
            ))
          ) : (
            <Text component='p' size='micro'>
              No artwork applied.
            </Text>
          ))}
      </div>
      {error && (
        <Text component='p' role='alert' variant='errorLabel'>
          {error}
        </Text>
      )}
    </section>
  );
}
