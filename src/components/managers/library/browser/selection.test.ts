import { describe, expect, it } from 'vitest';
import {
  longPressTransition,
  marqueeSelection,
  rangeSelection,
  rectsIntersect,
  selectionRect,
  toggleSelection,
  type LongPressState,
} from './selection';

describe('toggleSelection', () => {
  it('adds and removes without mutating the source', () => {
    const source = new Set(['folder:1']);
    expect([...toggleSelection(source, 'item:a')]).toEqual(['folder:1', 'item:a']);
    expect([...toggleSelection(source, 'folder:1')]).toEqual([]);
    expect([...source]).toEqual(['folder:1']);
  });
});

describe('rangeSelection', () => {
  const order = ['folder:1', 'folder:2', 'item:a', 'item:b', 'item:c'];

  it('selects an inclusive range in display order in either direction', () => {
    expect([...rangeSelection(order, 'folder:2', 'item:b')]).toEqual([
      'folder:2',
      'item:a',
      'item:b',
    ]);
    expect([...rangeSelection(order, 'item:b', 'folder:2')]).toEqual([
      'folder:2',
      'item:a',
      'item:b',
    ]);
  });

  it('uses the target alone when there is no usable anchor', () => {
    expect([...rangeSelection(order, null, 'item:a')]).toEqual(['item:a']);
    expect([...rangeSelection(order, 'missing', 'item:a')]).toEqual(['item:a']);
  });

  it('can add the range to an existing selection', () => {
    expect([...rangeSelection(order, 'item:a', 'item:b', new Set(['folder:1']), true)]).toEqual([
      'folder:1',
      'item:a',
      'item:b',
    ]);
  });
});

describe('marquee hit testing', () => {
  const targets = [
    { key: 'a', rect: { left: 0, top: 0, right: 20, bottom: 20 } },
    { key: 'b', rect: { left: 30, top: 30, right: 50, bottom: 50 } },
  ];

  it('normalizes a rectangle and counts an edge touch', () => {
    expect(selectionRect({ x: 40, y: 30 }, { x: 10, y: 5 })).toEqual({
      left: 10,
      top: 5,
      right: 40,
      bottom: 30,
    });
    expect(rectsIntersect(targets[0].rect, { left: 20, top: 5, right: 25, bottom: 10 })).toBe(true);
  });

  it('selects every touched target and preserves an additive base', () => {
    const marquee = { left: 15, top: 15, right: 35, bottom: 35 };
    expect([...marqueeSelection(targets, marquee)]).toEqual(['a', 'b']);
    expect([...marqueeSelection(targets, marquee, new Set(['kept']))]).toEqual(['kept', 'a', 'b']);
  });
});

describe('longPressTransition', () => {
  const start = () =>
    longPressTransition(
      { phase: 'idle' },
      { type: 'start', pointerId: 7, point: { x: 10, y: 10 } },
    );

  it('stays pending within 8px, then fires', () => {
    const pending = longPressTransition(start(), {
      type: 'move',
      pointerId: 7,
      point: { x: 16, y: 15 },
    });
    expect(pending.phase).toBe('pending');
    expect(longPressTransition(pending, { type: 'fire', pointerId: 7 }).phase).toBe('active');
  });

  it('cancels when movement exceeds 8px', () => {
    expect(
      longPressTransition(start(), {
        type: 'move',
        pointerId: 7,
        point: { x: 19, y: 10 },
      }),
    ).toEqual({ phase: 'idle' });
  });

  it('ignores another pointer and resets on cancellation', () => {
    const pending = start();
    expect(
      longPressTransition(pending, {
        type: 'move',
        pointerId: 8,
        point: { x: 100, y: 100 },
      }),
    ).toBe(pending);
    const active = longPressTransition(pending, { type: 'fire', pointerId: 7 });
    expect(longPressTransition(active as LongPressState, { type: 'cancel', pointerId: 7 })).toEqual(
      { phase: 'idle' },
    );
  });
});
