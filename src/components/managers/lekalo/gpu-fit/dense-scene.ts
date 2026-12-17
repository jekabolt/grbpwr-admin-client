// ?pack=5k: the dense shirt is built from the scene of the current pattern, not read from a file.
// The same compiled module handles dense-build-clean and the GPU pack.
// the last few results are kept by the SHA-256 of their scene, so Play on an unchanged pattern
// does not build again. After an edit the dense shirt of the last Play keeps its mesh and moves its
// changed panels onto their new cut (dense-same-mesh.ts). Where that spoils the mesh of those
// panels (a triangle turns over, an edge grows too long), the module remeshes just them
// (`remesh-panels`): the other panels keep their vertices, every seam its stations; where it
// cannot, the reason goes to the console and the shirt is built anew. Where the moved mesh is good
// but its edges grew a quarter or more, the module splits them the same way; where it cannot, the
// moved mesh is kept.
import { originalGripAreas } from './grip-area';
import { meshGroups } from '../piece-mesh';
import { denseLimit } from './dense-target';
import { solverModuleOf } from './solver-module';
import { denseSameMeshEdit, type DenseMeshScene, type RemeshCandidate } from './dense-same-mesh';
import type { DenseBuildReply, DenseBuildRequest } from './gpu-fit-shared';

const KEEP = 3;
const built = new Map<string, Promise<unknown>>();
/** the pattern and dense shirt of the last Play, the start of the next edit */
let last: { vertices: number; text: string; result: Promise<unknown> } | undefined;
const sceneSha = new WeakMap<object, Promise<string>>();

async function sceneKey(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** The SHA-256 of a dense shirt as JSON, once per result: node checks the same bytes. */
function shaOf(scene: object) {
  let sha = sceneSha.get(scene);
  if (!sha) sceneSha.set(scene, (sha = sceneKey(JSON.stringify(scene))));
  return sha;
}

/** The dense shirt of the last Play moved onto the edited pattern, or undefined (the reason logged). */
async function moveLast(text: string, vertices: number, signal?: AbortSignal): Promise<unknown> {
  const from = last;
  if (!from || from.vertices !== vertices) return undefined;
  const before = await from.result.catch(() => undefined);
  if (!before) return undefined;
  const started = performance.now();
  const edit = denseSameMeshEdit(JSON.parse(from.text), JSON.parse(text), before as DenseMeshScene);
  const ms = (performance.now() - started).toFixed(0);
  if (!edit.ok && edit.candidate) {
    console.info(`[dense] remesh: ${edit.reason} (moved in ${ms} ms)`);
    const remeshed = await remesh(edit.candidate, signal);
    if ('scene' in remeshed) return remeshed.scene;
    console.info(`[dense] full rebuild: ${remeshed.reason}`);
    return undefined;
  }
  if (!edit.ok) {
    console.info(`[dense] full rebuild: ${edit.reason} (${ms} ms)`);
    return undefined;
  }
  console.info(
    `[dense] same mesh: ${edit.changed.join(', ') || 'no panel'} moved onto the new cut in ${ms} ms, ` +
      `edges up to x${edit.longestStretch.toFixed(2)}, cut within ${edit.offCutMm.toFixed(3)} mm`,
  );
  if (!edit.refine) return edit.scene;
  const refined = await remesh(edit.refine, signal);
  if ('scene' in refined) return refined.scene;
  console.info(`[dense] the moved mesh kept: ${refined.reason}`);
  return edit.scene;
}

type RemeshAnswer =
  | { path: 'same-mesh' }
  | {
      path: 'remesh';
      mesh: { panels: { panel: string; vertices: number; previousVertices: number }[] };
      scene: unknown;
    }
  | { path: 'needs-rebuild'; reason: string };

/** The moved shirt with the given panels remeshed in place by the module, or why not. */
async function remesh(
  candidate: RemeshCandidate,
  signal?: AbortSignal,
  refineFasteningFaces = false,
): Promise<{ scene: unknown } | { reason: string }> {
  const edge = String(candidate.edgeMm);
  let reply: { scene: ArrayBuffer; ms: number };
  try {
    reply = await runModule(
      JSON.stringify(
        refineFasteningFaces ? { ...candidate.scene, refineFasteningFaces } : candidate.scene,
      ),
      ['remesh-panels', '/work/scene.json', edge, '/work/out.json', ...candidate.changed],
      signal,
    );
  } catch (error) {
    if (signal?.aborted) throw error;
    return { reason: `no local remesh (${String(error)})` };
  }
  const answer = JSON.parse(new TextDecoder().decode(reply.scene)) as RemeshAnswer;
  const ms = reply.ms.toFixed(0);
  if (answer.path === 'needs-rebuild') return { reason: `${answer.reason} (${ms} ms)` };
  if (answer.path === 'same-mesh') {
    console.info(`[dense] remesh: nothing to split or repair at ${edge} mm, the moved mesh kept`);
    return { scene: candidate.scene };
  }
  const grew = answer.mesh.panels
    .map(({ panel, previousVertices, vertices }) => `${panel} ${previousVertices} → ${vertices}`)
    .join(', ');
  console.info(`[dense] remesh: ${grew} vertices, edges up to ${edge} mm, in ${ms} ms`);
  return { scene: answer.scene };
}

// The mesher keeps the original stations, but its API rejects the solver's
// global elastic indices. Keep them outside the mesh cache and resolve each
// one on the same pattern piece, including after a neighbouring piece grows.
type ElasticMesh = Pick<
  import('../fashioncraft-input').FashionCraftInput,
  'vertices' | 'panels' | 'elasticLines' | 'fabric'
> & {
  triangles?: readonly (readonly number[])[];
  originalGripAreaM2?: readonly number[];
  originalGripPeak?: readonly number[];
};

function meshInput<T extends ElasticMesh>(scene: T): T {
  if (!scene.elasticLines?.length && !scene.originalGripAreaM2) return scene;
  const { elasticLines: _, originalGripAreaM2: _area, originalGripPeak: _peak, ...mesh } = scene;
  return mesh as T;
}

function restoreFeatures<T extends ElasticMesh>(source: T, mesh: T): T {
  // Derived grab data never enters the mesher, its cache or the WASM pack.
  if (source.fabric?.sourcePanelVertices && source.triangles) {
    const grip = originalGripAreas({ ...source, triangles: source.triangles }, mesh);
    if (grip) mesh = { ...mesh, ...grip };
  }
  if (!source.elasticLines?.length) return mesh;
  const owns = (p: T['panels'][number], v: number) =>
    v >= p.vertexStart && v < p.vertexStart + p.vertexCount;
  const elasticLines = source.elasticLines.map((line) => {
    const from = source.panels.find((p) => owns(p, line.vertices[0]!));
    const to = mesh.panels.find((p) => p.id === from?.id);
    if (!from || !to) throw Error('Missing elastic panel');
    const vertices = line.vertices.map((v) => {
      if (!owns(from, v)) throw Error(`Elastic leaves panel ${from.id}`);
      const [x, y] = source.vertices[v]!.flat;
      const matches = (i: number) => {
        const [u, w] = mesh.vertices[i]!.flat;
        // Match the material length tolerance in mesh_edit::remap_fold_lines.
        return Math.hypot(u - x, w - y) <= 1e-9;
      };
      const kept = to.vertexStart + (v - from.vertexStart);
      if (owns(to, kept) && matches(kept)) return kept;
      // The core can merge coincident contour points before adding vertices.
      for (let i = to.vertexStart; i < to.vertexStart + to.vertexCount; i++)
        if (matches(i)) return i;
      throw Error(`Missing elastic station on ${to.id} at ${x}, ${y} m`);
    });
    return { ...line, vertices };
  });
  return { ...mesh, elasticLines };
}

// The core locks sewn edges, preserves attachment points and checks
// every seam station against the original order after reindexing.
export async function refinePieces<T extends ElasticMesh>(
  base: T,
  sizes: ReadonlyMap<string, number>,
  signal?: AbortSignal,
  refineFasteningFaces = false,
): Promise<T> {
  let scene = meshInput(base);
  for (const [edgeMm, changed] of meshGroups(base.panels, sizes)) {
    const result = await remesh(
      { scene: scene as unknown as DenseMeshScene, changed, edgeMm },
      signal,
      refineFasteningFaces,
    );
    if ('reason' in result) {
      console.warn('[dense]', result.reason);
      throw new Error('increase cell size');
    }
    const next = result.scene as T;
    if (next.vertices.length > denseLimit) throw new Error('increase cell size');
    scene = next;
  }
  return restoreFeatures(base, scene);
}

async function build(scene: string, vertices: number, signal?: AbortSignal): Promise<unknown> {
  const reply = await runModule(
    scene,
    // every sewn edge is a seam along its whole contour (the module's --sewn-contours)
    [
      'dense-build-clean',
      '/work/scene.json',
      String(vertices),
      '/work/out.json',
      '--sewn-contours',
    ],
    signal,
  );
  console.info(
    `[dense] ${vertices}-vertex shirt built from the pattern in ${reply.ms.toFixed(0)} ms`,
  );
  return JSON.parse(new TextDecoder().decode(reply.scene));
}

/** One run of the cloth module in a worker: its answer file and how long it took. */
async function runModule(
  scene: string,
  args: readonly string[],
  signal?: AbortSignal,
): Promise<{ scene: ArrayBuffer; ms: number }> {
  signal?.throwIfAborted();
  const module = await solverModuleOf();
  const worker = new Worker(new URL('./dense-build.worker.ts', import.meta.url), {
    type: 'module',
  });
  return new Promise((resolve, reject) => {
    const stop = () => {
      worker.terminate();
      reject(new DOMException('The dense shirt build was cancelled.', 'AbortError'));
    };
    signal?.addEventListener('abort', stop, { once: true });
    worker.onmessage = ({ data }: MessageEvent<DenseBuildReply>) => {
      signal?.removeEventListener('abort', stop);
      worker.terminate();
      if (!data.ok) return reject(new Error(data.message));
      resolve({ scene: data.scene, ms: data.ms });
    };
    worker.onerror = (event) => {
      signal?.removeEventListener('abort', stop);
      worker.terminate();
      reject(new Error(event.message || 'The cloth module stopped.'));
    };
    const request: DenseBuildRequest = { module, scene, args };
    worker.postMessage(request);
  });
}

export async function denseSceneOf<T extends ElasticMesh>(
  scene: T,
  vertices: number,
  signal?: AbortSignal,
): Promise<T> {
  const text = JSON.stringify(meshInput(scene));
  const pattern = await sceneKey(text);
  // A harmonic move preserves seams but can move interior elastic stations.
  // Cache exact builds separately so changing only the ratio reuses the mesh.
  const exact = Boolean(scene.elasticLines?.length);
  const key = `${vertices}:${pattern}:${exact}`;
  let result = built.get(key);
  if (result) {
    console.info('[dense] same pattern as a recent build, reused');
  } else {
    result = (exact ? Promise.resolve(undefined) : moveLast(text, vertices, signal))
      .catch((error: unknown) => {
        if (signal?.aborted) throw error;
        console.warn(`[dense] full rebuild: the move failed (${String(error)})`);
      })
      .then((moved) => moved ?? build(text, vertices, signal));
    built.set(key, result);
    result.catch(() => built.delete(key));
    while (built.size > KEEP) built.delete(built.keys().next().value!);
  }
  last = { vertices, text, result };
  const dense = (await result) as object;
  console.info(
    `[dense] pattern ${pattern.slice(0, 16)} → scene ${(await shaOf(dense)).slice(0, 16)}`,
  );
  // a copy: the fitting rewrites its scene's options
  return restoreFeatures(scene, structuredClone(dense) as T);
}
