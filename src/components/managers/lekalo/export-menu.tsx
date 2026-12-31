import { useEffect, useMemo, useRef, useState } from 'react';
import { zipSync } from 'fflate';
import { downloadFile } from 'lib/pattern-export/download';
import {
  Accordion,
  GenericPopover,
  Button,
  buttonVariants,
  CheckboxCommon,
  ChevronDownIcon,
  Select,
  Text,
  ViewSwitch,
} from 'ui';

import type {
  MeasurementSurfaceAcceptedClothV1,
  MeasurementSurfaceWorkbenchCaptureRequestV1,
  MeasurementSurfaceWorkbenchCaptureV1,
} from 'components/managers/lekalo/vendor/components/shared/measurement-watertight-surface-v1-stage';

import { canExportShirtGlb, makeShirtGlbDownload } from './export-glb';
import {
  makeShirtDxfDownload,
  makeShirtProjectDownload,
  type ShirtDxfSource,
  type ShirtProjectState,
} from './export-project';
import type { ShirtFixture } from './fixture';
import { makeShirtGradedDxf, makeShirtPatternDxf, makeShirtPatternImage } from './export-pattern';
import { checkGradedCuts, type CutCheck } from './grading/cut-check';
import { OutlineMismatch } from './grading/outline-report';
import { OutlineSummary, OutlineReview, type OutlineSelection } from './grading/outline-review';
import { RuleAuditView } from './grading/rule-comparison-view';
import { checkRulePackage } from './grading/exchange-rules';
import { hasShirtInterfacing, shirtInterfacingSheets } from './interfacing';
import type { ShirtClothFrame } from './simulation';
import { makeShirtTechPack, techPackSections, type TechPackSection } from './export-tech-pack';
import {
  shirtExportChecks,
  shirtProjectImageChecks,
  type ShirtExportCheck,
  type ShirtExportOutput,
  type ShirtExportTarget,
} from './export-readiness';

export type ShirtExportMenuProps = Readonly<{
  inFileMenu?: boolean;
  production?: import('./production-check').ProductionResult;
  fixture: ShirtFixture;
  /** Supply the exact bytes that were accepted by prepareLekaloShirtFixture. */
  source?: ShirtDxfSource;
  project?: ShirtProjectState;
  acceptedCloth?: MeasurementSurfaceAcceptedClothV1;
  flatStitches?: boolean;
  flatFitting?: ShirtClothFrame;
  captureImage?: MeasurementSurfaceWorkbenchCaptureV1;
  fittingRunning?: boolean;
  hasSewing?: boolean;
  onInspect?: (target: ShirtExportTarget) => void;
}>;

type Download = () => Promise<{ blob: Blob; fileName: string }>;
type ExportFormat = 'DXF' | 'ZIP' | 'GLB' | 'PDF' | 'PNG' | 'JPG';
type ExportItem = Readonly<{
  id: string;
  output: ShirtExportOutput;
  format: ExportFormat;
  label: string;
  download?: Download;
}>;
const EXPORT_TABS = [
  { value: 'tech-pack', label: 'Tech Pack' },
  { value: 'images', label: 'Images' },
  { value: 'pattern', label: 'Pattern' },
  { value: 'artwork', label: 'Art' },
  { value: 'project', label: 'Project' },
] as const;
type ExportTab = (typeof EXPORT_TABS)[number]['value'];
const views = ['front', 'back', 'left', 'right'] as const;

export function ShirtExportMenu({
  inFileMenu,
  production,
  fixture,
  source,
  project,
  acceptedCloth,
  flatStitches,
  flatFitting,
  captureImage,
  fittingRunning,
  hasSewing = true,
  onInspect,
}: ShirtExportMenuProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<ExportFormat>();
  const [selectedByTab, setSelectedByTab] = useState<Partial<Record<ExportTab, string>>>({});
  const [error, setError] = useState('');
  const pending = useRef(false);
  const issueDestination = useRef<ShirtExportTarget>(undefined);
  const [tab, setTab] = useState<ExportTab>('tech-pack');
  const sheets =
    project?.editable?.gradingOrigin?.geometry.grading?.sheets ??
    project?.editable?.geometry.grading?.sheets;
  const [inspecting, setInspecting] = useState<'rules' | 'lines' | false>(false);
  const [checkedSelection, setCheckedSelection] = useState<OutlineSelection>();
  const [detail, setDetail] = useState<'cuts' | 'marks' | 'rules'>('cuts');
  const geometry = project?.editable?.gradingOrigin?.geometry ?? project?.editable?.geometry;
  const sourceRules = project?.gradingRules;
  const [cutResult, setCutResult] = useState<{
    detail: typeof detail;
    geometry: typeof geometry;
    sourceRules: typeof sourceRules;
    fixture: ShirtFixture;
    source: ShirtDxfSource;
    sheets: typeof sheets;
    result: CutCheck;
  }>();
  const cutCheck =
    cutResult?.fixture === fixture &&
    cutResult.source === source &&
    cutResult.sheets === sheets &&
    cutResult.detail === detail &&
    cutResult.geometry === geometry &&
    cutResult.sourceRules === sourceRules
      ? cutResult.result
      : undefined;
  const checkedFile = detail === 'rules' ? cutCheck?.archive : cutCheck?.file;
  const [sections, setSections] = useState<readonly TechPackSection[]>(techPackSections);
  const [patternArtwork, setPatternArtwork] = useState(false);
  const [patternMeasurements, setPatternMeasurements] = useState(false);
  const [imageSettings, setImageSettings] = useState<
    Omit<MeasurementSurfaceWorkbenchCaptureRequestV1, 'view'>
  >({ size: 1024, format: 'png', includeBody: true, includeBackground: true });
  const [imageView, setImageView] = useState<'all' | (typeof views)[number]>('all');
  const items: ExportItem[] = [];
  if (tab === 'tech-pack')
    items.push({
      id: 'pdf',
      output: 'tech-pack',
      format: 'PDF',
      label: 'Tech pack',
      download:
        project && sections.length
          ? () =>
              makeShirtTechPack(fixture, project, sections, 'mm', {
                stitches: flatStitches,
                fitting: flatFitting,
              })
          : undefined,
    });
  if (tab === 'images')
    items.push({
      id: 'views',
      output: 'images',
      format: imageView === 'all' ? 'ZIP' : imageSettings.format === 'png' ? 'PNG' : 'JPG',
      label:
        imageView === 'all'
          ? 'All 3D views'
          : imageView[0].toUpperCase() + imageView.slice(1) + ' 3D view',
      download: captureImage
        ? async () => {
            const name = (view: (typeof views)[number]) =>
              `lekalo-${fixture.projection.sizeToken}-${view}.${imageSettings.format}`;
            if (imageView !== 'all')
              return {
                blob: await captureImage({ ...imageSettings, view: imageView }),
                fileName: name(imageView),
              };
            const files: Record<string, Uint8Array> = {};
            for (const view of views) {
              const blob = await captureImage({ ...imageSettings, view });
              files[name(view)] = new Uint8Array(await blob.arrayBuffer());
            }
            return {
              blob: new Blob([new Uint8Array(zipSync(files, { level: 0 }))], {
                type: 'application/zip',
              }),
              fileName: `lekalo-${fixture.projection.sizeToken}-images.zip`,
            };
          }
        : undefined,
    });
  if (tab === 'pattern') {
    const options = {
      artwork: patternArtwork ? project?.artwork : undefined,
      patternMarks: patternMeasurements ? project?.patternMarks : undefined,
      color: project?.color,
      colorways: project?.colorways,
      includeArtwork: patternArtwork,
    };
    items.push(
      {
        id: 'pattern-dxf',
        output: 'pattern-dxf',
        format: 'DXF',
        label: 'Current size pattern',
        download:
          source && fixture.pieces.length
            ? async () => makeShirtPatternDxf(fixture, source)
            : undefined,
      },
      ...(source &&
      fixture.tableProjection.pieces.some(({ pieceId }) =>
        Array.from(fixture.gradeContours.get(pieceId)?.keys() ?? []).some(
          (s) => s !== fixture.projection.sizeToken,
        ),
      )
        ? [
            {
              id: 'graded-cuts',
              output: 'graded-cuts' as const,
              format: detail === 'rules' ? ('ZIP' as const) : ('DXF' as const),
              label: 'Graded sizes',
              download: checkedFile ? async () => checkedFile : undefined,
            },
          ]
        : []),
      ...(hasShirtInterfacing(fixture)
        ? [
            {
              id: 'interfacing',
              output: 'interfacing' as const,
              format: 'ZIP' as const,
              label: 'Interfacing patterns',
              download: async () => {
                const files = Object.fromEntries(
                  shirtInterfacingSheets(fixture).map(({ filename, dxfText }) => [
                    filename,
                    new TextEncoder().encode(dxfText),
                  ]),
                );
                return {
                  blob: new Blob([new Uint8Array(zipSync(files))], { type: 'application/zip' }),
                  fileName: `lekalo-${fixture.projection.sizeToken}-interfacings.zip`,
                };
              },
            },
          ]
        : []),
      ...(source && !source.draft
        ? [
            {
              id: 'source-dxf',
              output: 'source-dxf' as const,
              format: 'DXF' as const,
              label: 'Original pattern',
              download: () => makeShirtDxfDownload(fixture, source),
            },
          ]
        : []),
      {
        id: 'pattern-png',
        output: 'pattern-image',
        format: 'PNG',
        label: 'Pattern sheet',
        download:
          source && fixture.pieces.length
            ? () => makeShirtPatternImage(fixture, source, 'png', options)
            : undefined,
      },
      {
        id: 'pattern-jpg',
        output: 'pattern-image',
        format: 'JPG',
        label: 'Pattern sheet',
        download:
          source && fixture.pieces.length
            ? () => makeShirtPatternImage(fixture, source, 'jpg', options)
            : undefined,
      },
    );
  }
  if (tab === 'artwork') {
    for (const [pieceId, image] of project?.artwork ?? []) {
      items.push({
        id: 'artwork:' + pieceId,
        output: 'artwork',
        format: 'PNG',
        label: image.placement?.name ?? image.fileName,
        download: async () => ({
          blob: image.bytes,
          fileName: `${pieceId}-${image.fileName.split(/[/\\]/).at(-1) ?? 'artwork.png'}`,
        }),
      });
    }
    if (!items.length)
      items.push({ id: 'artwork', output: 'artwork', format: 'PNG', label: 'Artwork image' });
  }
  if (tab === 'project') {
    items.push(
      {
        id: 'project',
        output: 'project',
        format: 'ZIP',
        label: 'Shirt project',
        download:
          source && project && (fixture.pieces.length || project.draftSheets?.length)
            ? () => makeShirtProjectDownload(fixture, source, project)
            : undefined,
      },
      {
        id: 'glb',
        output: 'glb',
        format: 'GLB',
        label: '3D cloth',
        download: acceptedCloth ? () => makeShirtGlbDownload(fixture, acceptedCloth) : undefined,
      },
    );
  }
  const selected = items.find(({ id }) => id === selectedByTab[tab]) ?? items[0];
  const output = selected?.output;
  const { artwork: projectArtwork, previewPng: projectPreview } = project ?? {};
  const [imageCheck, setImageCheck] = useState<{
    artwork: ShirtProjectState['artwork'];
    preview: ShirtProjectState['previewPng'];
    issues: ShirtExportCheck[];
  }>();
  const checkImages =
    open && output === 'project' && Boolean(projectArtwork?.size || projectPreview);
  const currentImageCheck =
    imageCheck?.artwork === projectArtwork && imageCheck?.preview === projectPreview
      ? imageCheck
      : undefined;
  const grading = open && output === 'graded-cuts';
  const ruleReport = grading && inspecting === 'rules' && cutCheck?.ruleComparison;
  const outlineRows =
    grading && inspecting === 'lines' && cutCheck?.outlines?.length ? cutCheck.outlines : undefined;
  const checkingCuts = grading && !!source && !cutCheck;
  const checkingImages = checkImages && !currentImageCheck;
  const checking = checkingImages || checkingCuts;
  useEffect(() => {
    if (!grading || !source) {
      setCutResult(undefined);
      return;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      let result: CutCheck;
      try {
        const order = sheets?.flatMap((sheet) => sheet.sizes) ?? fixture.sizeOptions;
        const file = makeShirtGradedDxf(
          fixture,
          source,
          order,
          detail !== 'cuts' ? geometry ?? { removed: [], pieces: [] } : undefined,
        );
        result = await checkGradedCuts(file);
        if (detail === 'rules' && active && result.file) {
          const bases = new Set(sheets?.filter((s) => !s.constant).map((s) => s.base));
          if (bases.size > 1)
            throw new Error(
              'DXF + RUL needs one base across all pieces. Review Sizes or use With Marks.',
            );
          const current = new Map(fixture.importedGrading);
          for (const sheet of sheets ?? []) current.set(sheet.pieceId, sheet);
          result = await checkRulePackage(result, [...bases][0] ?? fixture.projection.sizeToken, {
            rules: sourceRules,
            sheets: current,
            library: geometry?.grading?.library,
          });
        }
        if (sheets?.some((s) => s.heightGrid))
          result.checks.push({
            id: 'height-grid',
            state: 'review',
            label:
              'DXF uses individual size codes. Save the project ZIP to keep height axes and empty cells.',
          });
      } catch (reason) {
        result = {
          outlines: reason instanceof OutlineMismatch ? reason.outlines : undefined,
          checks: [
            {
              id: 'read-error',
              state: 'required',
              label:
                reason instanceof Error ? reason.message : 'Could not re-import the graded DXF.',
            },
          ],
        };
      }
      if (active) setCutResult({ fixture, source, sheets, detail, geometry, sourceRules, result });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [grading, fixture, source, sheets, detail, geometry, sourceRules]);
  useEffect(() => {
    if (!checkingImages) return;
    let active = true;
    void shirtProjectImageChecks(projectArtwork, projectPreview).then((issues) => {
      if (active) setImageCheck({ artwork: projectArtwork, preview: projectPreview, issues });
    });
    return () => {
      active = false;
    };
  }, [checkingImages, projectArtwork, projectPreview]);

  const checks = useMemo<ShirtExportCheck[]>(() => {
    if (!open || !output) return [];
    try {
      return shirtExportChecks(output, {
        fixture,
        source,
        project,
        acceptedCloth,
        flatFitting,
        fittingRunning,
        canCapture: Boolean(captureImage),
        hasSewing,
        sections,
        patternArtwork,
        patternMeasurements,
      });
    } catch (reason) {
      return [
        {
          id: 'preflight',
          state: 'required' as const,
          label: reason instanceof Error ? reason.message : 'The export could not be checked.',
        },
      ];
    }
  }, [
    open,
    output,
    fixture,
    source,
    project,
    acceptedCloth,
    flatFitting,
    fittingRunning,
    captureImage,
    hasSewing,
    sections,
    patternArtwork,
    patternMeasurements,
  ]);
  const results = grading
    ? [
        ...checks.filter(
          (c) =>
            detail === 'cuts' ||
            (c.id !== 'cut-only' && (detail !== 'rules' || c.id !== 'no-rule-table')),
        ),
        ...(cutCheck?.checks ?? []),
      ]
    : checks;
  const required = [
    ...results.filter(({ state }) => state === 'required'),
    ...(checkImages ? currentImageCheck?.issues ?? [] : []),
  ];
  const review = results.filter(({ state }) => state === 'review');
  const passed = results.filter(
    ({ state, id }) => state === 'pass' && id !== 'read-back' && id !== 'rule-proof',
  );
  if (!source && !project && !canExportShirtGlb(acceptedCloth)) return null;

  function inspect(target: ShirtExportTarget) {
    issueDestination.current = target;
    setOpen(false);
  }

  async function save(format: ExportFormat, download: Download) {
    if (pending.current) return;
    pending.current = true;
    setBusy(format);
    setError('');
    try {
      const { blob, fileName } = await download();
      downloadFile(blob, fileName);
      setOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      pending.current = false;
      setBusy(undefined);
    }
  }

  return (
    <GenericPopover
      noTail
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        setInspecting(false);
      }}
      className={
        outlineRows || ruleReport
          ? 'w-[48rem] max-w-[calc(100vw-1rem)] [&_[data-popover-scroll]]:max-h-[min(90dvh,var(--radix-popper-available-height))]!'
          : grading
            ? 'w-96 max-w-[calc(100vw-1rem)] [&_[data-popover-scroll]]:max-h-[min(85dvh,var(--radix-popper-available-height))]!'
            : 'w-96 max-w-[calc(100vw-1rem)] max-h-[calc(100dvh-4rem)] overflow-y-auto'
      }
      contentProps={{
        align: 'end',
        sideOffset: 4,
        'aria-label': 'Shirt export formats',
        onCloseAutoFocus: (event) => {
          const target = issueDestination.current;
          if (!target || !onInspect) return;
          issueDestination.current = undefined;
          event.preventDefault();
          onInspect(target);
        },
      }}
      triggerProps={{
        type: 'button',
        className: buttonVariants({
          variant: inFileMenu ? 'underline' : 'simpleReverse',
          size: 'xs',
          className: inFileMenu
            ? 'min-h-8 text-left'
            : 'inline-flex items-center gap-1 hover:bg-pageBg aria-expanded:bg-pageBg',
        }),
      }}
      openElement={
        <>
          Export
          {!inFileMenu && <ChevronDownIcon className='size-3' aria-hidden />}
        </>
      }
    >
      {ruleReport ? (
        <RuleAuditView
          audit={ruleReport}
          details={ruleReport.details}
          back={() => setInspecting(false)}
          openPoint={
            onInspect && !fittingRunning
              ? ({ piece, id, size }) => {
                  setInspecting(false);
                  inspect({ kind: 'grade', pieceId: piece, point: id, size });
                }
              : undefined
          }
        />
      ) : outlineRows ? (
        <OutlineReview
          rows={outlineRows}
          pieceLabel={(id) =>
            fixture.pieceDisplayNames.get(id) ?? fixture.panelLayout?.labels?.[id]
          }
          saved={checkedSelection}
          remember={setCheckedSelection}
          format={detail === 'rules' ? 'DXF + RUL' : 'DXF'}
          back={() => setInspecting(false)}
          openGrade={
            onInspect && !fittingRunning
              ? (pieceId, size) => {
                  setInspecting(false);
                  inspect({ kind: 'grade', pieceId, size });
                }
              : undefined
          }
        />
      ) : (
        <>
          <ViewSwitch
            label='Export kind'
            value={tab}
            options={EXPORT_TABS}
            onChange={(value) => {
              setError('');
              setTab(value);
            }}
            className='max-w-full flex-wrap [&>[role=radio]]:px-1'
            disabled={busy !== undefined}
          />
          {tab === 'tech-pack' && project && (
            <div className='grid grid-cols-2 gap-x-1 border-b border-hairline py-1'>
              {techPackSections.map((section) => (
                <label
                  key={section}
                  className='ui-menu-row flex min-h-8 items-center gap-1 text-micro'
                >
                  <CheckboxCommon
                    name={section}
                    checked={sections.includes(section)}
                    onChange={(checked) =>
                      setSections((current) =>
                        checked
                          ? [...current, section]
                          : current.filter((value) => value !== section),
                      )
                    }
                  />
                  {section === 'Construction Callouts'
                    ? 'Callouts'
                    : section === 'Sample Measurements'
                      ? 'Sample measures'
                      : section}
                </label>
              ))}
            </div>
          )}
          {tab === 'images' && (
            <div className='space-y-2 border-b border-hairline py-2'>
              <ViewSwitch
                label='Image view'
                className='max-w-full flex-wrap [&>[role=radio]]:px-1'
                value={imageView}
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'front', label: 'Front' },
                  { value: 'back', label: 'Back' },
                  { value: 'left', label: 'Left' },
                  { value: 'right', label: 'Right' },
                ]}
                onChange={setImageView}
              />
              <ViewSwitch
                label='Image format'
                value={imageSettings.format}
                options={[
                  { value: 'png', label: 'PNG' },
                  { value: 'jpg', label: 'JPG' },
                ]}
                onChange={(format) => setImageSettings({ ...imageSettings, format })}
              />
              <Select
                name='image-size'
                placeholder='Image size'
                value={String(imageSettings.size)}
                items={[512, 1024, 2048].map((size) => ({
                  value: String(size),
                  label: `${size} × ${size}`,
                }))}
                onValueChange={(size) =>
                  setImageSettings({
                    ...imageSettings,
                    size: Number(size) as MeasurementSurfaceWorkbenchCaptureRequestV1['size'],
                  })
                }
              />
              <label className='flex items-center gap-1 text-micro'>
                <CheckboxCommon
                  name='include-body'
                  checked={imageSettings.includeBody}
                  onChange={(includeBody) => setImageSettings({ ...imageSettings, includeBody })}
                />
                Mannequin
              </label>
              <label className='flex items-center gap-1 text-micro'>
                <CheckboxCommon
                  name='include-background'
                  checked={imageSettings.includeBackground}
                  onChange={(includeBackground) =>
                    setImageSettings({ ...imageSettings, includeBackground })
                  }
                />
                Background
              </label>
            </div>
          )}
          {output === 'pattern-image' && (
            <div className='space-y-1 border-b border-hairline py-2'>
              <label className='flex items-center gap-1 text-micro'>
                <CheckboxCommon
                  name='pattern-artwork'
                  checked={patternArtwork}
                  onChange={setPatternArtwork}
                />
                Surface designs
              </label>
              <label className='flex items-center gap-1 text-micro'>
                <CheckboxCommon
                  name='pattern-measurements'
                  checked={patternMeasurements}
                  onChange={setPatternMeasurements}
                />
                Measurements
              </label>
            </div>
          )}
          {grading && (
            <Button
              size='sm'
              variant='surface'
              disabled={busy !== undefined}
              className='w-full text-left px-2'
              onClick={() => {
                setSelectedByTab((current) => ({ ...current, [tab]: items[0].id }));
                setError('');
              }}
            >
              ‹ All pattern formats
            </Button>
          )}
          {!grading && items.length > 1 && (
            <div role='group' aria-label='Export file' className='divide-y divide-hairline py-1'>
              {items.map(({ id, format, label }) => (
                <Button
                  key={id}
                  type='button'
                  size='xs'
                  variant='default'
                  className='flex min-h-8 w-full items-center justify-between gap-2 px-2 text-left normal-case! aria-pressed:bg-pageBg aria-pressed:font-semibold'
                  aria-pressed={id === selected?.id}
                  disabled={busy !== undefined}
                  onClick={() => {
                    setSelectedByTab((current) => ({ ...current, [tab]: id }));
                    setError('');
                  }}
                >
                  <span>{label}</span>
                  <span className='shrink-0 text-labelColor'>{format}</span>
                </Button>
              ))}
            </div>
          )}
          {selected && (
            <section
              aria-label='Export readiness'
              aria-busy={busy !== undefined || checking}
              className='space-y-2 border-t border-hairline px-2 py-2 text-micro'
              key={selected.id}
            >
              <div className='flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1'>
                <h2 className='font-semibold'>
                  {selected.label} · {selected.format}
                </h2>
                <span role='status' className={required.length ? 'text-error' : 'text-labelColor'}>
                  {checkingCuts
                    ? 'Checking DXF re-import…'
                    : checkingImages
                      ? 'Checking project images…'
                      : required.length
                        ? `${required.length} required`
                        : grading
                          ? detail === 'rules'
                            ? 'Rules verified'
                            : detail === 'marks'
                              ? 'Cuts and marks verified'
                              : 'Cuts verified'
                          : output==='pattern-dxf' ? 'Current size only' : review.length
                            ? `Ready · ${review.length} to review`
                            : 'Ready to export'}
                </span>
              </div>
              {grading && (
                <ViewSwitch
                  label='Graded DXF contents'
                  value={detail}
                  options={[
                    { value: 'cuts', label: 'CUTS ONLY' },
                    { value: 'marks', label: 'WITH MARKS' },
                    { value: 'rules', label: 'DXF + RUL' },
                  ]}
                  onChange={(v) => {
                    setError('');
                    setDetail(v);
                  }}
                  disabled={busy !== undefined}
                />
              )}
              {grading && checkedFile && (
                <p data-grade-export-summary=''>
                  {cutCheck?.checks.find((c) => c.id === 'read-back')?.label}
                </p>
              )}
              {grading && cutCheck?.archive && (
                <p data-grade-export-rules=''>
                  {cutCheck.checks.find((c) => c.id === 'rule-proof')?.label}
                </p>
              )}
              {grading && !!cutCheck?.outlines?.length && (
                <OutlineSummary rows={cutCheck.outlines} open={() => setInspecting('lines')} />
              )}
              {grading && cutCheck?.ruleComparison && (
                <Button
                  variant='secondary'
                  size='sm'
                  className='flex items-center justify-between w-full'
                  onClick={() => setInspecting('rules')}
                >
                  <span>Compare rule assignments</span>
                  <span className='flex items-center gap-2'>
                    {cutCheck.ruleComparison.uncertain
                      ? cutCheck.ruleComparison.uncertain + ' to check'
                      : cutCheck.ruleComparison.changes.length + ' changes'}
                    <ChevronDownIcon className='size-3 -rotate-90' aria-hidden />
                  </span>
                </Button>
              )}
              {output === 'pattern-dxf' && onInspect && (
                <Button
                  type='button'
                  size='sm'
                  variant='surface'
                  className='w-full justify-between px-2'
                  onClick={() => inspect({ kind: 'production' })}
                >
                  production dxf ·{' '}
                  {production?.status === 'passed'
                    ? 'verified'
                    : production
                      ? 'blocked'
                      : 'checking…'}{' '}
                  →
                </Button>
              )}
              {required.length > 0 && (
                <ul aria-label='Required fixes' className='grid gap-1'>
                  {required.map(({ id, label, target }) => (
                    <li key={id}>
                      {target && onInspect ? (
                        <Button
                          variant='underline'
                          className='w-full rounded-none border border-borderColor px-2 py-1 text-left'
                          onClick={() => inspect(target)}
                          disabled={busy !== undefined}
                        >
                          {label}
                        </Button>
                      ) : (
                        <p className='px-2 py-1'>{label}</p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {review.length > 0 && (
                <Accordion
                  title='Review before sending'
                  meta={review.length}
                  defaultOpen={grading || review.length <= 4}
                >
                  <ul aria-label='Review items' className='grid max-h-40 gap-1 overflow-y-auto'>
                    {review.map(({ id, label, target }) => (
                      <li key={id}>
                        {target && onInspect ? (
                          <Button
                            variant='underline'
                            size='xs'
                            className='w-full px-2 py-1 text-left underline hover:bg-pageBg'
                            onClick={() => inspect(target)}
                            disabled={busy !== undefined}
                          >
                            {label}
                          </Button>
                        ) : (
                          <p className='px-2 py-1'>{label}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                </Accordion>
              )}
              {passed.length > 0 && (
                <Accordion
                  title={passed.length + (passed.length === 1 ? ' check passed' : ' checks passed')}
                >
                  <ul className='grid gap-1 px-2 pb-1'>
                    {passed.map(({ id, label }) => (
                      <li key={id}>{label}</li>
                    ))}
                  </ul>
                </Accordion>
              )}
              <Button
                type='button'
                size='xs'
                variant='main'
                className='min-h-8 w-full normal-case!'
                disabled={
                  busy !== undefined || checking || required.length > 0 || !selected.download
                }
                onClick={() => {
                  if (selected.download && !checking && !required.length)
                    void save(selected.format, selected.download);
                }}
              >
                {busy ? 'Preparing download…' : `Download ${selected.format}`}
              </Button>
            </section>
          )}
          {error && (
            <Text
              component='p'
              role='alert'
              size='micro'
              variant='errorLabel'
              className='border-t border-hairline px-2 py-2 [overflow-wrap:anywhere]'
            >
              {error}
            </Text>
          )}
        </>
      )}
    </GenericPopover>
  );
}
