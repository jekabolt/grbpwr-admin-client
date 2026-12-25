import { describe, expect, it } from 'vitest';
import { dragIntent } from './drag-intent';

const start = { pointerType: 'touch', clientX: 100, clientY: 100 };

describe('landing demo gestures', () => {
  it('only claims native touch movement for a hit on a draggable object', () => {
    expect(dragIntent(start).direct).toBe(false);
    expect(dragIntent(start, true).direct).toBe(true);
  });

  it('ignores jitter without moving a piece or turning a model', () => {
    const intent = dragIntent(start);
    expect(intent({ clientX: 105, clientY: 102 })).toBe('pending');
    expect(intent({ clientX: 98, clientY: 107 })).toBe('pending');
  });

  it.each([
    [3, 12],
    [-11, -10],
    [0, -50],
    [-10, 25],
  ])('keeps a swipe starting with (%i, %i) for scrolling even if it drifts sideways', (x, y) => {
    const intent = dragIntent(start);
    expect(intent({ clientX: 100 + x, clientY: 100 + y })).toBe('scroll');
    expect(intent({ clientX: 160, clientY: 120 })).toBe('scroll');
  });

  it('lets a deliberate horizontal drag continue in either axis', () => {
    const intent = dragIntent(start);
    expect(intent({ clientX: 88, clientY: 101 })).toBe('drag');
    expect(intent({ clientX: 99, clientY: 185 })).toBe('drag');
  });

  it('accepts a short sideways pull on the roll or shirt even at an angle', () => {
    const intent = dragIntent(start);
    expect(intent({ clientX: 108, clientY: 94 })).toBe('drag');
    expect(intent({ clientX: 108, clientY: 120 })).toBe('drag');
  });

  it.each([
    [0, -20],
    [-15, 25],
    [6, 6],
  ])('grabs an object in any direction (%i, %i) without switching to scroll', (x, y) => {
    const intent = dragIntent(start, true);
    expect(intent({ clientX: 100 + x, clientY: 100 + y })).toBe('drag');
    expect(intent(start)).toBe('drag');
  });

  it('lets a grab on an object move vertically from the first movement', () => {
    const intent = dragIntent(start, true);
    expect(intent({ clientX: 100, clientY: 102 })).toBe('pending');
    expect(intent({ clientX: 100, clientY: 105 })).toBe('drag');
    expect(intent({ clientX: 100, clientY: 175 })).toBe('drag');
  });

  it.each(['mouse', 'pen'])('keeps immediate precision movement for %s', (pointerType) => {
    expect(dragIntent({ ...start, pointerType })(start)).toBe('drag');
  });
});
