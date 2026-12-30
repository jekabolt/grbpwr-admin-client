import {
  buildModelOpenReferenceBetaShapeRuntimeV1,
  buildModelOpenReferenceProxyRuntimeV1,
  type ModelOpenReferencePreviewBuildDependenciesV1,
} from 'components/managers/lekalo/vendor/components/managers/model/components/model-open-reference-preview';
import { createMakeHumanFullBodyLiveFkSessionV5 } from 'lib/cloth/body/makehuman-full-body-live-fk-session-v5';
import { createMeasurementOpenReferenceFullBodyLocalFkRuntimeV4 } from 'lib/cloth/body/makehuman-full-body-local-fk-runtime-v4';
import type { MeasurementBodyFrameV2 } from 'lib/cloth/body/measurement-body-frame-v2';
import { createMeasurementOpenReferenceUniformHeightDisplayV1 } from 'lib/cloth/body/measurement-open-reference-display-v1';
import type { MeasurementSurfaceMeshV1 } from 'lib/cloth/body/measurement-watertight-surface-v1';
import { createMeasurementWatertightSurfaceInWorkerV1 } from 'lib/cloth/body/measurement-watertight-surface-worker-v1';

export type BodyBuildStep = 'height' | 'waist' | 'shape' | 'pose';
type Dependencies = Pick<
  ModelOpenReferencePreviewBuildDependenciesV1,
  | 'createUniformHeightDisplay'
  | 'buildProxyRuntime'
  | 'buildBetaShapeRuntime'
  | 'buildFullBodyLocalFkDisplayV4'
  | 'buildFullBodyLiveFkSessionV5'
  | 'buildAnalyticalSurface'
>;

/** One mannequin being built: the body as each finished step left it. */
export type BodyBuildState = Readonly<{
  run: number;
  startedAt: number;
  frame: MeasurementBodyFrameV2;
  steps: Partial<Record<BodyBuildStep, Readonly<{ at: number; mesh: MeasurementSurfaceMeshV1 }>>>;
  failed: boolean;
  /** When the 3D view first drew the finished body. */
  shownAt: number | null;
}>;

const defaults: Dependencies = {
  createUniformHeightDisplay: createMeasurementOpenReferenceUniformHeightDisplayV1,
  buildProxyRuntime: buildModelOpenReferenceProxyRuntimeV1,
  buildBetaShapeRuntime: buildModelOpenReferenceBetaShapeRuntimeV1,
  buildFullBodyLocalFkDisplayV4: createMeasurementOpenReferenceFullBodyLocalFkRuntimeV4,
  buildFullBodyLiveFkSessionV5: createMakeHumanFullBodyLiveFkSessionV5,
  buildAnalyticalSurface: createMeasurementWatertightSurfaceInWorkerV1,
};

/**
 * Reports the body after every finished build step. The steps run unchanged: this only looks at
 * what they return, and a build that was replaced by a newer one is no longer reported.
 */
export function createBodyBuild(build: Dependencies = defaults, now = () => performance.now()) {
  let state: BodyBuildState | null = null;
  let runs = 0;
  const listeners = new Set<() => void>();
  const publish = (next: BodyBuildState) => {
    state = next;
    for (const listener of listeners) listener();
  };
  /** Notes a failed step, so nothing stays drawn over the error. */
  const guard = async <T>(result: Promise<T>): Promise<T> => {
    const run = runs;
    try {
      return await result;
    } catch (reason) {
      if (state?.run === run) publish({ ...state, failed: true });
      throw reason;
    }
  };
  const watch = async <T>(
    step: BodyBuildStep,
    result: Promise<T>,
    mesh: (value: T) => MeasurementSurfaceMeshV1,
  ): Promise<T> => {
    const run = runs;
    const value = await guard(result);
    if (state?.run === run)
      publish({ ...state, steps: { ...state.steps, [step]: { at: now(), mesh: mesh(value) } } });
    return value;
  };
  const dependencies: Dependencies = {
    createUniformHeightDisplay: (options) => {
      runs += 1;
      const startedAt = now();
      const display = build.createUniformHeightDisplay(options);
      publish({
        run: runs,
        startedAt,
        frame: options.frame,
        steps: { height: { at: now(), mesh: display.mesh } },
        failed: false,
        shownAt: null,
      });
      return display;
    },
    buildProxyRuntime: (options) =>
      watch('waist', build.buildProxyRuntime(options), ({ displayMesh }) => displayMesh),
    buildBetaShapeRuntime: (options) =>
      watch(
        'shape',
        build.buildBetaShapeRuntime(options),
        (value) => (value?.fkProxyRuntime ?? options.waistHipRuntime).displayMesh,
      ),
    buildFullBodyLocalFkDisplayV4: (options) =>
      watch('pose', build.buildFullBodyLocalFkDisplayV4(options), ({ displayMesh }) => displayMesh),
    buildFullBodyLiveFkSessionV5: (options) => guard(build.buildFullBodyLiveFkSessionV5(options)),
    buildAnalyticalSurface: (...options) => guard(build.buildAnalyticalSurface(...options)),
  };
  return {
    dependencies,
    /** The view calls this for every body it draws first; only the end of a build counts. */
    shown: () => {
      if (state && state.steps.pose && state.shownAt === null)
        publish({ ...state, shownAt: now() });
    },
    read: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export type BodyBuild = ReturnType<typeof createBodyBuild>;
