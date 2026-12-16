import { useMemo } from 'react';
import { readRawDxf } from 'lib/pattern-import/gate/reader';
import type { DraftScope, PtMm } from 'lib/pattern-import/types';
import { Button, Text } from 'ui';
import type { ImportSessionApi } from '../use-import-session';
import { Panel } from '../ui-bits';

function CutFigure({ name, rings }: { name: string; rings: PtMm[][] }) {
  let left = Infinity,
    bottom = Infinity,
    right = -Infinity,
    top = -Infinity;
  for (const ring of rings)
    for (const p of ring) {
      left = Math.min(left, p.x);
      right = Math.max(right, p.x);
      bottom = Math.min(bottom, p.y);
      top = Math.max(top, p.y);
    }
  const pad = Math.max(right - left, top - bottom) * 0.05 || 1;
  return (
    <figure className='flex min-w-0 flex-col gap-1'>
      {rings.length ? (
        <svg
          role='img'
          aria-label={name}
          className='h-32 w-full text-textColor'
          viewBox={`${left - pad} ${-top - pad} ${right - left + 2 * pad} ${top - bottom + 2 * pad}`}
        >
          <g transform='scale(1 -1)'>
            {rings.map((ring, i) => (
              <polygon
                key={i}
                points={ring.map((p) => p.x + ',' + p.y).join(' ')}
                fill='none'
                stroke='currentColor'
                strokeWidth={1.2}
                vectorEffect='non-scaling-stroke'
              />
            ))}
          </g>
        </svg>
      ) : (
        <Text size='micro'>Outline unavailable</Text>
      )}
      <figcaption className='text-center text-xs'>{name}</figcaption>
    </figure>
  );
}

function FileFigures({ scope }: { scope: DraftScope }) {
  const blocks = useMemo(() => {
    if (!scope.dxfText) return;
    try {
      return readRawDxf(scope.dxfText).blocks;
    } catch {
      return;
    }
  }, [scope.dxfText]);
  const sizes = [
    ...new Set([
      ...scope.manifest.sizes.map((s) => s.token),
      ...scope.manifest.blocks.map((b) => b.sizeToken),
    ]),
  ];
  return (
    <div className='flex flex-col gap-6'>
      {sizes.map((size) => {
        const pieces = scope.manifest.blocks.filter((b) => b.sizeToken === size);
        return (
          <section key={size} aria-label={'Size ' + size} className='flex flex-col gap-2'>
            <Text size='micro' variant='label'>
              Size {size}
            </Text>
            {pieces.length ? (
              <div className='grid grid-cols-2 gap-3 md:grid-cols-4'>
                {pieces.map((piece) => (
                  <CutFigure
                    key={piece.block}
                    name={piece.block}
                    rings={(blocks?.get(piece.block) ?? [])
                      .filter(
                        (e) =>
                          e.layer === scope.manifest.layers.cut &&
                          e.closed &&
                          e.pts.length >= 3 &&
                          e.pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)),
                      )
                      .map((e) => e.pts)}
                  />
                ))}
              </div>
            ) : (
              <Text size='micro'>No pieces written in this size</Text>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** Check is a readback of the per-size file. It has no answer controls in either mode. */
export function CheckStep({
  api,
  automaticDraft,
}: {
  api: ImportSessionApi;
  automaticDraft?: boolean;
}) {
  const scopes = api.session.draft?.scopes ?? [];
  return (
    <div
      className='h-full overflow-auto'
      data-testid={automaticDraft ? 'automatic-check-summary' : 'check-summary'}
    >
      {!scopes.length && <Text size='micro'>No file written</Text>}
      {scopes.map((scope) => {
        const report = api.session.gate[scope.target.scopeKey],
          issues = report?.checks.filter((c) => !c.ok) ?? [];
        const drafts =
          scope.manifest.autopilot?.assumptions.filter((a) => a.kind === 'automatic-draft') ?? [];
        return (
          <Panel key={scope.target.scopeKey} title={scope.filename}>
            <FileFigures scope={scope} />
            <Text size='micro'>
              {report ? (report.passed ? 'Ready to download' : 'File blocked') : 'Checking file'}
            </Text>
            {issues.length > 0 && (
              <details>
                <summary>{issues.length} findings</summary>
                {issues.map((c, i) => (
                  <p key={i}>
                    {c.severity} · {c.id} · {c.note}
                  </p>
                ))}
              </details>
            )}
            {drafts.length > 0 && (
              <details>
                <summary>{drafts.length} automatic outlines</summary>
                {drafts.map((a, i) => (
                  <p key={i}>
                    {a.subject} · {a.answer}
                  </p>
                ))}
              </details>
            )}
          </Panel>
        );
      })}
      <Button variant='underline' size='xs' onClick={api.downloadReport}>
        download report
      </Button>
    </div>
  );
}
