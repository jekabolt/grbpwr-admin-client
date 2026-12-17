// Archive payload only. Play uses the project's finishing operations.
export type FashionCraftPlacketForming = Readonly<{
  support: readonly [number, number, number];
  supportLocal: number;
  buttonIds: readonly string[];
  delayedButtonId?: string;
  finishLowerButtonsEarly?: boolean;
  samples: readonly Readonly<{
    vertex: number;
    interval: number;
    proportion: number;
    foldedXM: number;
    rawWidthM: number;
    over: boolean;
  }>[];
}>;
