import { pieceFoldStep } from 'components/managers/tech-card/components/assembly-folds/fold-step';
import { stepsWithoutFolds } from 'components/managers/tech-card/components/assembly-folds/use-fold-writes';
import {
  inferZone,
  pieceNameTokens,
  zonesFromPieceName,
  type InferenceAlias,
  type InferenceBomLine,
  type InferencePiece,
  type InferencePress,
} from 'components/managers/tech-card/components/operation-inference';
import {
  rowForFold,
  rowFromStep,
  type SkeletonRowContext,
} from 'components/managers/tech-card/components/operations-field';
import type { TechCardFormData } from 'components/managers/tech-card/components/schema';

import type { LekaloFoldSync } from './tech-card-folds';
import type { LekaloSeamPress, LekaloSeamSync } from './tech-card-seams';

type CardOperation = NonNullable<TechCardFormData['operations']>[number];

export type LekaloOperationCard = Readonly<{
  pieces: readonly InferencePiece[];
  bomLines: readonly InferenceBomLine[];
  aliases: readonly InferenceAlias[];
  presses: readonly InferencePress[];
  machines: SkeletonRowContext['machines'];
  defaultSeamClass?: string;
}>;

export type LekaloOperationSync = Readonly<{
  operations: CardOperation[];
  seamLinks: Array<{ step: { historyKey: string }; seamKey: string }>;
  changed: boolean;
}>;

const OTHER_ZONE = 'TECH_CARD_GARMENT_ZONE_OTHER';
const UNKNOWN_MACHINE = 'TECH_CARD_MACHINE_TYPE_UNKNOWN';
const UNKNOWN_TOWARD = 'TECH_CARD_PRESS_TOWARD_UNKNOWN';

function pressToward(press: LekaloSeamPress, pieces: readonly InferencePiece[]): string {
  const piece = pieces.find(({ lineKey }) => lineKey === press.towardPieceLineKey);
  if (!piece) return 'TECH_CARD_PRESS_TOWARD_OTHER';
  const zones = zonesFromPieceName(piece.name);
  const supported = new Map([
    ['TECH_CARD_GARMENT_ZONE_FRONT', 'TECH_CARD_PRESS_TOWARD_FRONT'],
    ['TECH_CARD_GARMENT_ZONE_BACK', 'TECH_CARD_PRESS_TOWARD_BACK'],
    ['TECH_CARD_GARMENT_ZONE_SLEEVE', 'TECH_CARD_PRESS_TOWARD_SLEEVE'],
  ]);
  const hits = [...zones.area, ...zones.fabric].flatMap((zone) =>
    supported.has(zone) ? [supported.get(zone)!] : [],
  );
  if (hits.length === 1) return hits[0]!;
  const tokens = new Set(pieceNameTokens(piece.name));
  if (tokens.has('facing')) return 'TECH_CARD_PRESS_TOWARD_FACING';
  if (tokens.has('shell')) return 'TECH_CARD_PRESS_TOWARD_SHELL';
  if (tokens.has('body')) return 'TECH_CARD_PRESS_TOWARD_BODY';
  if (zones.fabric.includes('TECH_CARD_GARMENT_ZONE_LINING'))
    return 'TECH_CARD_PRESS_TOWARD_LINING';
  return 'TECH_CARD_PRESS_TOWARD_OTHER';
}

function withPress(
  operation: CardOperation,
  press: LekaloSeamPress,
  pieces: readonly InferencePiece[],
): CardOperation {
  return {
    ...operation,
    operationType: press.operationType,
    work: press.work,
    machineType: UNKNOWN_MACHINE,
    pressEquipment: 'TECH_CARD_PRESS_EQUIPMENT_IRON',
    pressProfileKey: '',
    pressAction: press.pressAction,
    pressToward:
      press.pressAction === 'TECH_CARD_PRESS_ACTION_TO_ONE_SIDE'
        ? pressToward(press, pieces)
        : UNKNOWN_TOWARD,
  };
}

function inferredZone(
  operations: readonly CardOperation[],
  operation: CardOperation,
  card: LekaloOperationCard,
): string {
  const steps = [...operations, operation];
  return (
    inferZone(
      {
        pieces: [...card.pieces],
        bomLines: [...card.bomLines],
        aliases: [...card.aliases],
        presses: [...card.presses],
        steps,
        defaultSeamClass: card.defaultSeamClass,
      },
      steps.length - 1,
    ).value ?? OTHER_ZONE
  );
}

function newJoinOperation(
  join: LekaloSeamSync['operations'][number],
  current: readonly CardOperation[],
  card: LekaloOperationCard,
): CardOperation {
  const operationType = join.press
    ? join.press.operationType === 'TECH_CARD_OPERATION_TYPE_PRESS_OPEN'
      ? 'PRESS_OPEN'
      : 'PRESS'
    : 'MACHINE';
  const park: SkeletonRowContext = {
    machines: card.machines,
    presses: card.presses,
    defaultSeamClass: card.defaultSeamClass,
    bomLines: card.bomLines,
  };
  let operation = rowFromStep(
    {
      inputs: [...new Set(join.pieceLineKeys)],
      outputUnitKey: '',
      outputUnitName: '',
      operationType,
      zone: 'OTHER',
      seams: [],
      confidence: 1,
      reason: 'editor join',
      source: 'geometry',
    },
    park,
  ) as CardOperation;
  operation = {
    ...operation,
    historyKey: join.operationHistoryKey,
    zone: inferredZone(current, operation, card),
  };
  return join.press ? withPress(operation, join.press, card.pieces) : operation;
}

export function syncLekaloOperations(
  current: readonly CardOperation[],
  seamSync: LekaloSeamSync,
  foldSync: LekaloFoldSync,
  card: LekaloOperationCard,
): LekaloOperationSync {
  let operations = current.map((operation) => ({ ...operation }));
  const seamLinks: Array<{ step: { historyKey: string }; seamKey: string }> = [];

  for (const join of seamSync.operations) {
    let index = operations.findIndex((candidate) =>
      (candidate.seamKeys ?? []).includes(join.seamKey),
    );
    if (index < 0 && join.operationNumber)
      index = operations.findIndex(
        (candidate) => candidate.operationNumber === join.operationNumber,
      );
    if (index < 0)
      index = operations.findIndex(
        (candidate) => candidate.historyKey === join.operationHistoryKey,
      );
    if (index < 0) {
      operations.push(newJoinOperation(join, operations, card));
      index = operations.length - 1;
    } else if (join.press) {
      operations[index] = withPress(operations[index]!, join.press, card.pieces);
    }
    const operation = operations[index]!;
    const historyKey = operation.historyKey || join.operationHistoryKey;
    if (!operation.historyKey) operations[index] = { ...operation, historyKey };
    seamLinks.push({ step: { historyKey }, seamKey: join.seamKey });
  }

  for (const { index, foldKeys } of stepsWithoutFolds(operations, foldSync.delete))
    operations[index] = { ...operations[index]!, foldKeys };

  const pieceFoldKeys = new Map<string, Set<string>>();
  for (const { foldKey, pieceLineKey } of foldSync.links) {
    const keys = pieceFoldKeys.get(pieceLineKey) ?? new Set<string>();
    keys.add(foldKey);
    pieceFoldKeys.set(pieceLineKey, keys);
  }
  for (const { foldKey, pieceLineKey } of foldSync.links) {
    if (operations.some((operation) => (operation.foldKeys ?? []).includes(foldKey))) continue;
    const step = pieceFoldStep(operations, pieceLineKey, pieceFoldKeys.get(pieceLineKey)!);
    if (step === null) {
      const fold = rowForFold(pieceLineKey, [foldKey]) as CardOperation;
      operations.push({ ...fold, zone: inferredZone(operations, fold, card) });
      continue;
    }
    operations[step] = {
      ...operations[step]!,
      foldKeys: [...new Set([...(operations[step]!.foldKeys ?? []), foldKey])],
    };
  }

  return {
    operations,
    seamLinks,
    changed: JSON.stringify(operations) !== JSON.stringify(current),
  };
}
