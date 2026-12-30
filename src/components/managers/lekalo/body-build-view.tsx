import type { MeasurementSurfacePatternPieceV1 } from 'components/managers/lekalo/vendor/components/shared/measurement-watertight-surface-v1-stage';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { BodyBuild } from './body-build';
import { flyingPiece, type FlyingPiece } from './body-build-pieces';
import { createBodyBuildScene, GAP_PX, type BodyBuildNumbers } from './body-build-scene';

type Pieces = readonly MeasurementSurfacePatternPieceV1[];
const NO_PIECES: Pieces = [];

/** Placed pieces keep their identity between renders; only a moved or redrawn one is rebuilt. */
function createPieceReader() {
  const known = new Map<
    string,
    { source: MeasurementSurfacePatternPieceV1; piece: FlyingPiece | null }
  >();
  return (pieces: Pieces) =>
    pieces.flatMap((source) => {
      const last = known.get(source.pieceId);
      const same =
        last &&
        last.source.contours === source.contours &&
        last.source.physicalPlacement === source.physicalPlacement &&
        last.source.placedMesh === source.placedMesh;
      const piece = same ? last.piece : flyingPiece(source);
      if (!same) known.set(source.pieceId, { source, piece });
      return piece ? [piece] : [];
    });
}

/**
 * Covers the 3D view while the mannequin is computed: the body closes slab by slab and the pattern
 * pieces fly over from the board. It never holds the finished body back.
 */
export function BodyBuildView({
  build,
  running,
  pieces = NO_PIECES,
  numbers,
}: {
  build: BodyBuild;
  running: boolean;
  pieces?: Pieces;
  numbers: BodyBuildNumbers;
}) {
  const state = useSyncExternalStore(build.subscribe, build.read);
  // The picker mounts a new view for every model; the build may still tell about the last one.
  const [before] = useState(() => build.read()?.run ?? 0);
  const [finished, setFinished] = useState(false);
  const active = Boolean(state && state.run > before && !state.failed) && !finished && !running;

  const layer = useRef<HTMLDivElement>(null);
  const board = useRef<HTMLCanvasElement>(null);
  const scene = useRef<ReturnType<typeof createBodyBuildScene> | undefined>(undefined);
  const latest = useRef({ pieces, numbers });
  latest.current = { pieces, numbers };
  const [surface, setSurface] = useState<Element | null>(null);
  useEffect(() => {
    if (!active) return;
    const sheet = document.querySelector('svg[data-sheet-viewport]');
    setSurface(sheet?.getClientRects().length ? sheet.parentElement : null);
    return () => setSurface(null);
  }, [active]);

  useEffect(() => {
    if (!active || !layer.current) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const readPieces = createPieceReader();
    let next = 0;
    try {
      scene.current = createBodyBuildScene({
        host: layer.current,
        board: () => board.current,
        still,
      });
    } catch {
      // Without WebGL the view below says so itself.
      setFinished(true);
      return;
    }
    const draw = () => {
      const current = build.read();
      let done = !current;
      try {
        done ||= scene.current!.draw({
          state: current!,
          now: performance.now(),
          pieces: readPieces(latest.current.pieces),
          numbers: latest.current.numbers,
        });
      } catch (reason) {
        // The picture is optional: whatever breaks it must not cover the body.
        console.error(reason);
        done = true;
      }
      if (done) setFinished(true);
      else next = requestAnimationFrame(draw);
    };
    next = requestAnimationFrame(draw);
    let revealed = false;
    const leave = build.subscribe(() => {
      if (revealed || !build.read()?.shownAt) return;
      revealed = true;
      scene.current?.reveal();
    });
    return () => {
      leave();
      cancelAnimationFrame(next);
      scene.current?.dispose();
      scene.current = undefined;
    };
  }, [active, build]);

  if (!active) return null;
  return (
    <>
      <div
        ref={layer}
        aria-hidden
        data-body-build=''
        className={
          'absolute inset-y-px right-px -left-2 z-10 touch-none overflow-hidden' +
          (state?.shownAt ? ' pointer-events-none' : '')
        }
        onPointerMove={({ clientX, clientY }) => {
          const { x, y } = layer.current!.getBoundingClientRect();
          scene.current?.touch({ x: clientX - x - GAP_PX, y: clientY - y });
        }}
        onPointerLeave={() => scene.current?.touch(null)}
        onPointerCancel={() => scene.current?.touch(null)}
      />
      <div
        aria-hidden
        className='pointer-events-none absolute inset-0 z-10 border border-hairline'
      />
      {surface &&
        createPortal(
          <canvas
            ref={board}
            aria-hidden
            className='pointer-events-none absolute inset-0 h-full w-full'
          />,
          surface,
        )}
    </>
  );
}
