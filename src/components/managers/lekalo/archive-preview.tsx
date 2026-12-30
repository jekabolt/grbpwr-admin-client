import type { ArchiveChanges } from './archive-outlines';
import type { ShirtProjectDocument } from './export-project';
export type ArchivePreview = {
  file: File;
  project: ShirtProjectDocument;
  affected: string[];
  changes?: ArchiveChanges;
};

// Check before any artwork, workspace or active document writes.
export function previewOnly(file: File, project: ShirtProjectDocument): ArchivePreview | undefined {
  const affected = Object.values(project.editable?.edits ?? {})
    .filter((e) => e.allowanceProfile && e.edgeFinishes?.length)
    .map((e) => e.name);
  if (affected.length) return { file, project, affected };
}
export function ArchiveOutlines({ preview }: { preview: ArchivePreview }) {
  const { project, affected } = preview;
  if (preview.changes)
    return (
      <div data-archive-conflict='' className='grid max-h-[55dvh] gap-3 overflow-y-auto text-small'>
        <p>
          These saved outlines differ from the editable pattern. Opening the editable version will
          use the shapes on the right.
        </p>
        {preview.changes.map(({ id, name, saved, editable }) => {
          const w = Math.max(saved.width, editable.width) + 8;
          const h = Math.max(saved.height, editable.height) + 8;
          return (
            <div key={id} className='grid grid-cols-2 gap-2'>
              <div className='col-span-2 break-words'>{name}</div>
              {[saved, editable].map(({ cx, cy, points, width, height }, i) => (
                <figure
                  className='grid justify-items-center gap-1 border border-hairline p-2'
                  key={i}
                >
                  <figcaption>{i === 0 ? 'Saved' : 'Editable'}</figcaption>
                  <svg
                    className='h-20 w-full'
                    viewBox={[cx - w / 2, -cy - h / 2, w, h].join(' ')}
                    aria-hidden='true'
                  >
                    <polygon
                      vectorEffect='non-scaling-stroke'
                      fill='none'
                      stroke='currentColor'
                      points={points.map((q) => q.x + ',' + -q.y).join(' ')}
                    />
                  </svg>
                  <span>
                    {+width.toFixed(2)} × {+height.toFixed(2)} mm
                  </span>
                </figure>
              ))}
            </div>
          );
        })}
      </div>
    );
  return (
    <div data-archive-preview='' className='grid max-h-[58dvh] gap-2 overflow-y-auto text-small'>
      <p>
        {project.size} · {project.pieces.length} pieces · {project.editable?.seams.length} seams
      </p>
      <p>
        The edge finish and allowance could not be rebuilt safely. Open the original ZIP in the
        editor that created it to change them.
      </p>
      <p className='break-words'>{affected.join(', ')}</p>
      <p className='text-labelColor'>
        Saved outlines only · no production checks. Your current project is unchanged.
      </p>
      <div className='grid grid-cols-2 gap-2 sm:grid-cols-3'>
        {project.pieces.map((p) => {
          const pts = p.contours[0]!.vertices.map((v) => v.pointMm);
          const xs = pts.map((q) => q.x),
            ys = pts.map((q) => -q.y);
          const box = [
            Math.min(...xs) - 4,
            Math.min(...ys) - 4,
            Math.max(...xs) - Math.min(...xs) + 8,
            Math.max(...ys) - Math.min(...ys) + 8,
          ];
          return (
            <figure
              className='grid min-w-0 justify-items-center gap-1 border border-hairline p-2'
              key={p.pieceId}
            >
              <svg viewBox={box.join(' ')} className='h-24 w-full' aria-hidden='true'>
                <polygon
                  vectorEffect='non-scaling-stroke'
                  fill='none'
                  stroke='currentColor'
                  points={pts.map((q) => q.x + ',' + -q.y).join(' ')}
                />
              </svg>
              <figcaption className='max-w-full break-words'>{p.displayName ?? p.block}</figcaption>
            </figure>
          );
        })}
      </div>
    </div>
  );
}
