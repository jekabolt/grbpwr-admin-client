import type { ModelDisplayedTriangleBodyOwnedInputV1 } from 'components/cloth-simulation-spike/model-displayed-triangle-body-input-v1';
import { comparisonSeams } from './size-range';
import { playLocalShirtFitting } from './fashioncraft-fitting';
import { initialShirtPlacements, type ShirtClothFrame } from './simulation';
import type { ShirtFixture } from './fixture';

export type SizeFitSnapshot = {
  positionsM: Float32Array;
  normals?: Float32Array;
  patternPositionsMm?: Float32Array;
  frame: number;
  strain?: Float32Array;
  maximumSeamGapMm: number;
  buttonGapMm?: number;
  skippedNotches: string[];
  pieces: { id: string; start: number; count: number }[];
};

import { comparisonChart, comparisonStrain } from './grading/fit-readings';

export async function fitShirtSizeForComparison(
  fixture: ShirtFixture,
  body: ModelDisplayedTriangleBodyOwnedInputV1,
  signal: AbortSignal,
  options: {
    cotton: string;
    materialId: string;
    buttoned: boolean;
    unfastened?: readonly string[];
    useDefaultTorso: boolean;
  },
  onStatus: (status: string) => void,
) {
  const { flagged, prepared } = comparisonSeams(fixture);
  const fit = (gradedSleeveClearanceM: number) =>
    new Promise<SizeFitSnapshot>((resolve, reject) => {
      const run = new AbortController();
      let completed = false;
      let latest: ShirtClothFrame | undefined;
      let buttonGapMm: number | undefined;
      void playLocalShirtFitting(
        prepared,
        initialShirtPlacements(prepared),
        body,
        AbortSignal.any([signal, run.signal]),
        (frame, detail) => {
          latest = frame;
          const buttonGap = detail.match(/ · buttons ([0-9.]+) mm/);
          buttonGapMm = buttonGap ? Number(buttonGap[1]) : undefined;
          onStatus(detail.split(' · ', 1)[0]!);
        },
        {
          engine: 'fashioncraft',
          materialId: options.materialId,
          drapeFabric: options.cotton,
          gradedSleeveClearanceM,
          useDefaultTorso: options.useDefaultTorso,
          useReferenceMannequin: options.useDefaultTorso,
          supportFrontDuringAssembly: fixture.gradedShirt && options.useDefaultTorso,
          buttoned: options.buttoned,
          unfastened: options.unfastened,
          onFitReady: () => {
            if (!latest) return;
            completed = true;
            resolve({
              positionsM: latest.positionsM.slice(),
              normals: latest.normals?.slice(),
              frame: latest.frameNumber,
              strain: comparisonStrain(latest),
              patternPositionsMm: comparisonChart(latest),
              maximumSeamGapMm: latest.maximumSeamGapMm,
              buttonGapMm,
              pieces: latest.ranges.flatMap((r) => {
                const id = r.patternPieceId ?? r.sourcePiece?.pieceId;
                return id ? [{ id, start: r.triangleOffset, count: r.triangleCount }] : [];
              }),
              skippedNotches: flagged.map(({ seam }) => seam.name),
            });
            run.abort();
          },
        },
      )
        .then(() => {
          if (!completed) reject(new Error('The fitting ended without a final cloth frame.'));
        })
        .catch((reason) => {
          if (!completed) reject(reason);
        });
    });
  try {
    return await fit(0);
  } catch (reason) {
    if (
      signal.aborted ||
      !fixture.gradedShirt ||
      !options.useDefaultTorso ||
      !(reason instanceof Error) ||
      !/Cannot start sewing operation 10.*OGC initial intersection/.test(reason.message)
    )
      throw reason;
    onStatus('Rearranging sleeves…');
    return fit(0.11);
  }
}
