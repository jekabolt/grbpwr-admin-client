import { describe, expect, it } from 'vitest';
import { fabrics, features, patternFor, pieces } from './patterns';

describe('pattern avatars', () => {
  it('keeps the same face when a handle is formatted for display', () => {
    expect(patternFor('  @МИРА ')).toEqual(patternFor('мира'));
    expect(patternFor('Sofie\u0301')).toEqual(patternFor('sofié'));
  });

  it('keeps the assignment stable across releases', () => {
    expect(patternFor('anna')).toMatchObject({
      piece: { key: 'skirt' },
      color: '#4934dc',
      eyes: 'wink',
      brows: 'angry',
      mouth: 'wavy',
    });
  });

  it('uses the entire palette, pattern library and set of expressions', () => {
    const samples = Array.from({ length: 256 }, (_, i) => patternFor('member-' + i));
    expect(new Set(samples.map((s) => s.piece))).toEqual(new Set(pieces));
    expect(new Set(samples.map((s) => s.color))).toEqual(new Set(fabrics));
    for (const key of ['eyes', 'brows', 'mouth'] as const) {
      expect(new Set(samples.map((s) => s[key]))).toEqual(
        new Set(features[key] as readonly string[]),
      );
    }
  });
});
