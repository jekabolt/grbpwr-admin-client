import { describe, expect, it } from 'vitest';
import { typeKeypadKeyV1 } from './number-keypad';

const type = (start: string, keys: string[]) =>
  keys.reduce(
    ({ text, fresh }, key) => {
      const next = typeKeypadKeyV1(text, key, fresh);
      return next === null ? { text, fresh } : { text: next, fresh: false };
    },
    { text: start, fresh: true },
  ).text;

describe('digit pad shared by the contour editor and the model form', () => {
  it('replaces a fresh value and appends after that', () => {
    expect(type('735', ['7', '4', '2'])).toBe('742');
    expect(type('735', ['⌫'])).toBe('');
    expect(type('735', ['7', '4', '⌫'])).toBe('7');
  });
  it('steps from the shown value without float tails', () => {
    expect(type('735', ['+1', '+1', '−1'])).toBe('736');
    expect(type('0.2', ['+0.1'])).toBe('0.3');
    expect(type('37,2', ['−0.1'])).toBe('37.1');
    expect(type('', ['−0.1'])).toBe('-0.1');
  });
  it('takes one point and turns the sign', () => {
    expect(type('12', ['.', '5'])).toBe('0.5');
    expect(type('12', ['1', '.', '.', '5'])).toBe('1.5');
    expect(type('12', ['±'])).toBe('-12');
    expect(type('', ['±', '.', '4'])).toBe('-0.4');
    expect(type('', ['±', '7'])).toBe('-7');
  });
});
