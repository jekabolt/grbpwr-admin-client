import { monster } from 'components/people/monsters';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { nextGuest, PasswordMascot, WorkspaceMascot } from './password-mascot';

it('changes the cut with every shuffle, including when the previous id is zero', () => {
  let guest = 0;
  for (let i = 0; i < 20; i++) {
    const next = nextGuest(guest);
    expect(monster(next).piece).not.toBe(monster(guest).piece);
    guest = next;
  }
});

it('keeps the same guest while peeking, closing both eyes, falling and zipping up', () => {
  const id = nextGuest();
  const peek = renderToStaticMarkup(<PasswordMascot id={id} state='peek' />);
  const closed = renderToStaticMarkup(<PasswordMascot id={id} state='closed' />);
  const scream = renderToStaticMarkup(<PasswordMascot id={id} state='scream' />);
  const workspace = renderToStaticMarkup(<WorkspaceMascot guest={{ id, shuffle: () => {} }} />);
  const sealed = renderToStaticMarkup(<PasswordMascot id={id} state='sealed' />);
  for (const face of [peek, closed, scream, workspace, sealed]) {
    expect(face).toContain(monster(id).piece.cut);
    expect(face).toContain(monster(id).color);
  }
  expect(peek.match(/pattern-pupil/g)).toHaveLength(1);
  expect(closed).not.toContain('pattern-pupil');
  expect(scream.match(/pattern-pupil/g)).toHaveLength(2);
  expect(scream).toContain('<ellipse cy="21"');
  expect(workspace.match(/pattern-pupil/g)).toHaveLength(2);
  expect(workspace).toContain('shuffle monster');
  expect(workspace).not.toContain('lk-zip-pull');
  expect(sealed.match(/pattern-pupil/g)).toHaveLength(2);
  expect(sealed).toContain('lk-zip-pull');
});
