import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { SignupProgress } from './signup-progress';

const stages = ['account', 'workspace', 'verify', 'profile'] as const;

it.each(stages)('marks only %s as current in registration order', (current) => {
  const html = renderToStaticMarkup(<SignupProgress current={current} />);
  expect(html).toContain('aria-label="registration progress"');
  expect(html.match(/aria-current="step"/g)).toHaveLength(1);
  expect(html).toMatch(new RegExp(`aria-current="step"[^>]*>${current}</li>`));
  expect([...html.matchAll(/<li[^>]*>([^<]*)<\/li>/g)].map((match) => match[1])).toEqual(stages);
});
