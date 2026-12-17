export type LekaloDoneSaveStage = 'card' | 'folds' | 'operations' | 'seams';

type SaveStep = () => void | Promise<void>;

export type LekaloDoneSaveSteps = Readonly<{
  saveCurrentCard?: SaveStep;
  saveFolds?: SaveStep;
  applyOperations?: SaveStep;
  saveOperations?: SaveStep;
  saveSeams?: SaveStep;
}>;

export type LekaloDoneSaveResult =
  | Readonly<{ ok: true }>
  | Readonly<{ ok: false; stage: LekaloDoneSaveStage; reason: unknown }>;

async function run(stage: LekaloDoneSaveStage, step: SaveStep | undefined) {
  if (!step) return;
  try {
    await step();
  } catch (reason) {
    return { ok: false, stage, reason } as const;
  }
}

/**
 * Fold keys are foreign keys from operations. Store their rows before exposing those keys to the
 * card form, then flush the card before a seam write asks the same form bridge for its operation.
 */
export async function saveLekaloDoneInOrder(
  steps: LekaloDoneSaveSteps,
): Promise<LekaloDoneSaveResult> {
  const card = await run('card', steps.saveCurrentCard);
  if (card) return card;
  const folds = await run('folds', steps.saveFolds);
  if (folds) return folds;
  const operations = await run('operations', async () => {
    await steps.applyOperations?.();
    await steps.saveOperations?.();
  });
  if (operations) return operations;
  const seams = await run('seams', steps.saveSeams);
  return seams ?? { ok: true };
}
