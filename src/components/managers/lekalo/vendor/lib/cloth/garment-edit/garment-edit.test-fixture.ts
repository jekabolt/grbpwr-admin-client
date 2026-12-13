import golden from './shirt-golden.fixture.json';
import type { EditorProjection } from './from-editor';
import type { GarmentEditClock, GarmentEditTransport } from './link';
import type { GarmentPartMap } from './part-map';
import type { FitStatus, GarmentEdit } from './protocol';
import type { GarmentPanelSnapshot, GarmentSnapshot } from './snapshot';

/**
 * The owner's M shirt, the wave's golden case: the outer boundary of each of its 9 panels in the
 * packed scene, in flat metres, and its 20 seams with a fingerprint of their stitch pairs
 * (generated from `tmp/cloth-seed/scenes/shirt-golden.scene.json`).
 */
export function goldenShirt(): GarmentSnapshot {
  return {
    panels: golden.panels.map((panel) => ({
      id: panel.id,
      fabric: panel.fabric,
      outline: panel.outline.map(([x, y]) => [x, y] as const),
    })),
    seams: golden.seams.map((seam) => ({ ...seam })),
    darts: [...golden.darts],
    closures: [...golden.closures],
  };
}

export function withPanel(
  snapshot: GarmentSnapshot,
  id: string,
  change: (panel: GarmentPanelSnapshot) => GarmentPanelSnapshot,
): GarmentSnapshot {
  return {
    ...snapshot,
    panels: snapshot.panels.map((panel) => (panel.id === id ? change(panel) : panel)),
  };
}

/** Moves one outline point of one panel by (dx, dy) metres. */
export function movePoint(
  snapshot: GarmentSnapshot,
  id: string,
  index: number,
  dx: number,
  dy: number,
): GarmentSnapshot {
  return withPanel(snapshot, id, (panel) => ({
    ...panel,
    outline: panel.outline.map(([x, y], at) => (at === index ? [x + dx, y + dy] : [x, y])),
  }));
}

export type ManualClock = GarmentEditClock & {
  advance(ms: number): void;
  pending(): number;
};

/** Time moves only when the test says so; due timers run in order. */
export function manualClock(): ManualClock {
  let now = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; callback: () => void }>();
  return {
    now: () => now,
    setTimeout: (callback, ms) => {
      const id = nextId++;
      timers.set(id, { at: now + ms, callback });
      return id;
    },
    clearTimeout: (handle) => {
      timers.delete(handle as number);
    },
    advance: (ms) => {
      const end = now + ms;
      for (;;) {
        const due = [...timers.entries()]
          .filter(([, timer]) => timer.at <= end)
          .sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].callback();
      }
      now = end;
    },
    pending: () => timers.size,
  };
}

export type StubTransport = GarmentEditTransport & {
  sent: GarmentEdit[];
  /** The next `count` sends throw. */
  failNext(count?: number): void;
  answer(status: Omit<FitStatus, 'type' | 'garment'> & { garment?: string }): void;
  emit(value: unknown): void;
  /** Called inside `send`, after the edit is recorded. */
  onSend?: (edit: GarmentEdit) => void;
  listeners(): number;
};

export function stubTransport(garment: string): StubTransport {
  const listeners = new Set<(status: unknown) => void>();
  let failures = 0;
  const transport: StubTransport = {
    sent: [],
    send: (edit) => {
      if (failures > 0) {
        failures--;
        throw new Error('port closed');
      }
      // Structured clone, as postMessage does: the link must not rely on shared references.
      transport.sent.push(structuredClone(edit));
      transport.onSend?.(edit);
    },
    onStatus: (callback) => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
    failNext: (count = 1) => {
      failures = count;
    },
    answer: (status) => transport.emit({ type: 'fit-status', garment, ...status }),
    emit: (value) => {
      for (const listener of [...listeners]) listener(value);
    },
    listeners: () => listeners.size,
  };
  return transport;
}

/** Mirrored copy → the panel whose editor piece it shares. */
export const STUB_MIRRORS: Readonly<Record<string, string>> = { SL_L: 'SL_R', FP_L: 'FP_R' };

const IDENTITY = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 } as const;
/** Reflection across x = 1 m: where the stub puts the left copy of a right piece. */
const MIRROR_AT_1M = { a: -1, b: 0, c: 0, d: 1, e: 1, f: 0 } as const;

const stubPieceId = (panel: string) => `stub-piece-${panel}`;

/**
 * STUB for the mirror path (rule 11): the golden shirt in size M, editor piece ids invented, the two
 * left panels mirrored copies of the right ones. The real map has neither (`shirt-golden.map.json`):
 * every panel is its own DXF piece and the left ones are drawn mirrored already.
 */
export function stubShirtPartMap(): GarmentPartMap {
  const shirt = goldenShirt();
  return {
    garment: 'shirt-golden',
    size: 'M',
    source: 'reconstructed',
    panels: shirt.panels.map((panel) => {
      const mirrorOf = STUB_MIRRORS[panel.id];
      return {
        panel: panel.id,
        pieceId: stubPieceId(mirrorOf ?? panel.id),
        pieceLineKey: `stub-line-${mirrorOf ?? panel.id}`,
        contour: 'cut-boundary',
        fabric: panel.fabric,
        placement: mirrorOf ? MIRROR_AT_1M : IDENTITY,
      };
    }),
    seams: shirt.seams,
    darts: shirt.darts,
    closures: shirt.closures,
  };
}

/** STUB editor side to match: one piece per right or single panel, its golden outline in mm. */
export function stubShirtProjection(sizeToken = 'M'): EditorProjection {
  return {
    sizeToken,
    pieces: goldenShirt()
      .panels.filter((panel) => !STUB_MIRRORS[panel.id])
      .map((panel) => ({
        pieceId: stubPieceId(panel.id),
        pieceLineKey: `stub-line-${panel.id}`,
        contours: [
          {
            contourId: `${panel.id}-cut`,
            role: 'cut-boundary',
            closed: true,
            vertices: panel.outline.map(([x, y], ordinal) => ({
              ordinal,
              vertexId: `${panel.id}-v${ordinal}`,
              normalizedArc: ordinal / panel.outline.length,
              pointMm: { x: x * 1000, y: y * 1000 },
            })),
          },
        ],
      })),
  };
}
