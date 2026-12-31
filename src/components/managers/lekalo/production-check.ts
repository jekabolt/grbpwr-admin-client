import type { ShirtFixture } from './fixture';
import type { ShirtDxfSource } from './export-project';
import { captureSizeRange } from './grading/size-archive';
import {
  cardDownload,
  prepareCardDxf,
  productionScope,
  verifyCardDxf,
  type CardDxfInput,
  type ShirtCardPatternDxfOptions,
} from './export-pattern';
import {
  ProductionError,
  productionIssue,
  withCheckedPiece,
  type ProductionIssue,
} from './production-issue';

export type ProductionOptions = Pick<
  ShirtCardPatternDxfOptions,
  'fileName' | 'techCardId' | 'scope' | 'geometry'
>;
export type CheckedDxf = Awaited<ReturnType<typeof verifyCardDxf>>;
export type ProductionResult =
  | {
      status: 'passed';
      output: ReturnType<typeof cardDownload>;
      sizes: string[];
      assertCurrent: () => void;
    }
  | {
      status: 'blocked';
      issue: ProductionIssue;
      assertCurrent?: () => void;
    };
export function defaultProduction(f: ShirtFixture): ProductionOptions {
  return {
    techCardId: 920050,
    scope: productionScope(),
    fileName: 'lekalo-' + f.projection.sizeToken + '-production.dxf',
  };
}

export async function checkProduction(
  f: ShirtFixture,
  source: ShirtDxfSource,
  options: ProductionOptions = defaultProduction(f),
  run: (input: CardDxfInput) => Promise<CheckedDxf> = verifyCardDxf,
  signal?: AbortSignal,
): Promise<ProductionResult> {
  let assertCurrent: (() => void) | undefined;
  let input: CardDxfInput | undefined;
  try {
    const sizeSnapshot = await captureSizeRange(f, source, undefined, { signal });
    assertCurrent = sizeSnapshot?.assertCurrent;
    signal?.throwIfAborted();
    const prepared = await prepareCardDxf(f, source, {
      ...options,
      sizeSnapshot,
      explainIncomplete: true,
    });
    if (!prepared)
      throw new ProductionError({ code: 'size', detail: 'Check size coverage before export.' });
    signal?.throwIfAborted();
    input = prepared.input;
    const output = await run(input);
    prepared.assertCurrent();
    return {
      status: 'passed',
      output: cardDownload(output),
      sizes: prepared.input.job.sizes.map((s) => s.token),
      assertCurrent: prepared.assertCurrent,
    };
  } catch (e) {
    return {
      status: 'blocked',
      issue: withCheckedPiece(productionIssue(e), input?.job, f.projection.sizeToken),
      assertCurrent,
    };
  }
}
