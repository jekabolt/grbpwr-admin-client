import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Button, Close } from 'ui';
import {
  projectCurrentModelDisplayedTriangleBodyInputV1,
  type ModelDisplayedTriangleBodyOwnedInputV1,
} from 'components/cloth-simulation-spike/model-displayed-triangle-body-input-v1';
import { fitShirtSizeForComparison, type SizeFitSnapshot } from './size-range-fitting';
import type { ShirtFixture } from './fixture';

type FitEntry = { size: string; fixture: ShirtFixture };
type FitResult = { status: string; snapshot?: SizeFitSnapshot; error?: string };
const angles = { Front: 0, Side: Math.PI / 2, Back: Math.PI } as const;
type View = keyof typeof angles;
type Shape = { bodyPositionsM: Float32Array; bodyTriangles: Uint32Array };

export function SizeRangeCompare({ sizes, body, mannequinName, options, onClose }: {
  sizes: readonly FitEntry[];
  mannequinName: string;
  body: ModelDisplayedTriangleBodyOwnedInputV1 | null;
  options: Parameters<typeof fitShirtSizeForComparison>[3];
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const current = useRef<AbortController | null>(null);
  const [results, setResults] = useState<Record<string, FitResult>>({});
  const [running, setRunning] = useState(false);
  const [view, setView] = useState<View>('Front');
  const [shape, setShape] = useState<Shape>();
  useEffect(() => {
    const modal = dialog.current;
    modal?.showModal();
    return () => { current.current?.abort(); modal?.close(); };
  }, []);
  function runFittings() {
    const projection = body && projectCurrentModelDisplayedTriangleBodyInputV1(body);
    if (!projection || !body || running) return;
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    setShape({ bodyPositionsM: projection.bodyPositionsM.slice(), bodyTriangles: projection.bodyTriangles.slice() });
    setRunning(true);
    const update = (size: string, value: FitResult) => {
      if (!controller.signal.aborted) setResults((previous) => ({ ...previous, [size]: value }));
    };
    void Promise.allSettled(sizes.map(async ({ size, fixture }) => {
      update(size, { status: 'Preparing fitting…' });
      try {
        const snapshot = await fitShirtSizeForComparison(fixture, body, controller.signal, options,
          (status) => update(size, { status }));
        update(size, { status: 'Calculated', snapshot });
      } catch (reason) {
        update(size, { status: 'Fitting stopped', error: reason instanceof Error ? reason.message : String(reason) });
      }
    })).then(() => { if (!controller.signal.aborted) setRunning(false); });
  }
  return <dialog ref={dialog} onCancel={(event) => { event.preventDefault(); onClose(); }}
    aria-labelledby='lekalo-compare-sizes-title'
    className='m-auto max-h-[min(90vh,55rem)] w-[min(96vw,62rem)] max-w-none overflow-auto border border-borderColor bg-bgColor text-textColor backdrop:bg-textColor/35'>
    <div className='grid gap-3 p-3'>
      <header className='flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2'>
        <div><h2 id='lekalo-compare-sizes-title' className='text-small font-semibold'>Compare size fittings</h2>
          <p className='text-micro text-labelColor'>{mannequinName} · Same camera · {options.buttoned ? 'Same fastener settings' : 'Placket open'}</p></div>
        <Close type='button' size='sm' className='min-h-8 min-w-8' aria-label='Close size fitting comparison' onClick={onClose} />
      </header>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div role='group' aria-label='Camera angle for both sizes' className='flex flex-wrap gap-1'>
          {(Object.keys(angles) as View[]).map((angle) => <Button key={angle} type='button' size='xs'
            variant={view === angle ? 'main' : 'secondary'} className='min-h-8 normal-case!'
            aria-pressed={view === angle} onClick={() => setView(angle)}>{angle}</Button>)}
        </div>
        <Button type='button' size='xs' variant='main' className='min-h-8 normal-case!' disabled={!body?.isCurrent() || running}
          onClick={runFittings}>{running ? 'Fitting sizes…' : Object.keys(results).length ? 'Run again' : 'Run fittings'}</Button>
      </div>
      <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
        {sizes.map(({ size }) => {
          const result = results[size];
          const snapshot = result?.snapshot;
          const openSeams = snapshot && snapshot.maximumSeamGapMm > 35;
          return <section key={size} aria-label={'Size ' + size + ' fitting'} className='grid min-w-0 content-start gap-1.5 border border-hairline p-2'>
            <div className='flex flex-wrap items-center justify-between gap-2'>
              <h3 className='text-small font-semibold'>Size {size}</h3>
              <span role='status' className={openSeams ? 'text-micro text-error' : 'text-micro text-labelColor'}>
                {openSeams ? 'Open seams' : result?.status ?? 'Ready to fit'}
              </span>
            </div>
            {snapshot && shape ? <FittingViewport snapshot={snapshot} shape={shape} view={view} size={size} />
              : <div className='grid min-h-32 place-items-center bg-pageBg px-3 text-center text-micro text-labelColor sm:min-h-64'>
                {result?.error ? <p role='alert' className='text-error'>{result.error}</p>
                  : running ? 'The simulator is assembling this size.' : 'Run fittings to see this size.'}
              </div>}
            {snapshot && <p className='text-micro text-labelColor tabular-nums'>
              {'3D seam gap max ' + snapshot.maximumSeamGapMm.toFixed(1) + ' mm'}
              {snapshot.buttonGapMm !== undefined && ' · Buttons ' + snapshot.buttonGapMm.toFixed(1) + ' mm'}
            </p>}
            {openSeams && <p className='text-micro text-labelColor'>The open seams distort the displayed fit.</p>}
            {snapshot?.skippedNotches.length ? <details className='text-micro text-labelColor'>
              <summary>{snapshot.skippedNotches.length} seams fitted from endpoints</summary>
              <p>Unpaired notches need review on {snapshot.skippedNotches.join(', ')}.</p>
            </details> : null}
          </section>;
        })}
      </div>
    </div>
  </dialog>;
}

function FittingViewport({ snapshot, shape, view, size }: {
  snapshot: SizeFitSnapshot; shape: Shape; view: View; size: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const render = useRef<((view: View) => void) | null>(null);
  const angle = useRef(view);
  const [error, setError] = useState(false);
  angle.current = view;
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true }); }
    catch { setError(true); return; }
    setError(false);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0xececeb);
    renderer.domElement.setAttribute('aria-hidden', 'true');
    element.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const mannequin = new THREE.BufferGeometry();
    mannequin.setAttribute('position', new THREE.BufferAttribute(shape.bodyPositionsM, 3));
    mannequin.setIndex(new THREE.BufferAttribute(shape.bodyTriangles, 1));
    mannequin.computeVertexNormals();
    const cloth = new THREE.BufferGeometry();
    cloth.setAttribute('position', new THREE.BufferAttribute(snapshot.positionsM, 3));
    if (snapshot.normals) cloth.setAttribute('normal', new THREE.BufferAttribute(snapshot.normals, 3));
    else cloth.computeVertexNormals();
    const bodyMaterial = new THREE.MeshStandardMaterial({ color: 0xd8d8d5, roughness: 0.9 });
    const clothMaterial = new THREE.MeshStandardMaterial({ color: 0xc3ac88, roughness: 0.85, side: THREE.DoubleSide });
    scene.add(new THREE.Mesh(mannequin, bodyMaterial), new THREE.Mesh(cloth, clothMaterial));
    scene.add(new THREE.HemisphereLight(0xffffff, 0x726f67, 2.3));
    const key = new THREE.DirectionalLight(0xffffff, 2.0);
    key.position.set(1.5, 2.5, 1.5);
    scene.add(key);
    mannequin.computeBoundingBox();
    const bounds = mannequin.boundingBox!;
    const center = bounds.getCenter(new THREE.Vector3());
    const height = bounds.max.y - bounds.min.y;
    const targetY = bounds.min.y + height * 0.65;
    const radius = height * 1.27;
    const camera = new THREE.PerspectiveCamera(36, 1, 0.01, 20);
    render.current = (next) => {
      const radians = angles[next];
      const width = Math.max(1, element.clientWidth);
      const height = Math.max(1, element.clientHeight);
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      camera.position.set(center.x + radius * Math.sin(radians), targetY + 0.03,
        center.z + radius * Math.cos(radians));
      camera.lookAt(center.x, targetY, center.z);
      renderer.render(scene, camera);
    };
    render.current(angle.current);
    const resize = new ResizeObserver(() => render.current?.(angle.current));
    resize.observe(element);
    return () => {
      render.current = null;
      resize.disconnect();
      mannequin.dispose(); cloth.dispose(); bodyMaterial.dispose(); clothMaterial.dispose();
      renderer.dispose(); renderer.domElement.remove();
    };
  }, [shape, snapshot]);
  useEffect(() => { render.current?.(view); }, [view]);
  return <div ref={host} role='img' aria-label={'Fitted shirt size ' + size + ', ' + view.toLowerCase() + ' view'}
    className='relative h-64 min-w-0 overflow-hidden bg-pageBg sm:h-96'>
    {error && <p role='alert' className='p-3 text-micro text-error'>This browser could not display the fitted cloth.</p>}
  </div>;
}
