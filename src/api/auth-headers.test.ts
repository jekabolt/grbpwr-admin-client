import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

it('keeps the browser token keys private to auth-headers', () => {
  const offenders = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((file) => {
    if (!/\.tsx?$/.test(file) || /\.test\.|proto-http\/|^api\/auth-headers\.ts$/.test(file))
      return false;
    const source = readFileSync(join('src', file), 'utf8');
    return source
      .split('\n')
      .some(
        (line) =>
          !/^\s*(?:\/\/|\*)/.test(line) &&
          /['"` ]authToken(?:\.|['"`])|localStorage\.authToken\b/.test(line),
      );
  });
  expect(offenders).toEqual([]);
});
