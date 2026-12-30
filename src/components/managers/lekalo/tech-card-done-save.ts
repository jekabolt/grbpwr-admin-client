export type LekaloDoneSaveStage =
  | 'card'
  | 'folds'
  | 'operations'
  | 'seams'
  | 'binding'
  | 'attachment';

type SaveStep = () => void | Promise<void>;
export type LekaloDoneSaveSteps = Readonly<{
  saveCurrentCard?: SaveStep;
  saveFolds?: SaveStep;
  applyOperations?: SaveStep;
  saveOperations?: SaveStep;
  saveSeams?: SaveStep;
  bindProject?: SaveStep;
  attachProject?: SaveStep;
}>;
export type LekaloDoneSaveResult =
  | Readonly<{ ok: true }>
  | Readonly<{ ok: false; stage: LekaloDoneSaveStage; reason: unknown }>;

// Keep this cursor in the mounted card form. Never replay a confirmed step,
// especially a local operation edit after its subsequent flush failed.
export function createLekaloDoneSave(steps: LekaloDoneSaveSteps, checkCurrent?: SaveStep) {
  const order: [LekaloDoneSaveStage, SaveStep | undefined][] = [
    ['card', steps.saveCurrentCard],
    ['folds', steps.saveFolds],
    ['operations', steps.applyOperations],
    ['operations', steps.saveOperations],
    ['seams', steps.saveSeams],
    ['binding', steps.bindProject],
    ['attachment', steps.attachProject],
  ];
  let cursor = 0;
  let flight: Promise<LekaloDoneSaveResult> | undefined;
  const completed = new Set<LekaloDoneSaveStage>();
  async function advance(): Promise<LekaloDoneSaveResult> {
    for (; cursor < order.length; cursor++) {
      const [stage, step] = order[cursor]!;
      if (!step) continue;
      try {
        await checkCurrent?.();
        await step();
        if (order[cursor + 1]?.[0] !== stage || !order[cursor + 1]?.[1]) completed.add(stage);
      } catch (reason) {
        return { ok: false, stage, reason };
      }
    }
    return { ok: true };
  }
  return {
    completed: () => [...completed],
    run: () =>
      (flight ??= advance().finally(() => {
        flight = undefined;
      })),
  };
}

export function saveLekaloDoneInOrder(steps: LekaloDoneSaveSteps) {
  return createLekaloDoneSave(steps).run();
}
