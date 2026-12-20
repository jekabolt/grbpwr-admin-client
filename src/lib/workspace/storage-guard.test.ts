import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';

// Session state belongs to the account layer. The worker receives its database
// name from the page and cannot infer a workspace from its script URL.
const excluded =
  /^(api\/|components\/(auth|login|console)\/|lib\/(auth-cookie|workspace\/storage)\.ts$|legacy-redirect\.ts$)/;
const direct = /\b(localStorage|sessionStorage|indexedDB)\b/;

function unscoped(path: string, source: string): boolean {
  if (!direct.test(source)) return false;
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  function visit(n: ts.Node): boolean {
    if (ts.isIdentifier(n) || (ts.isStringLiteral(n) && ts.isElementAccessExpression(n.parent))) {
      if (n.text === 'indexedDB' && path === 'lib/nesting/worker/parse-cache.ts') {
        return (
          !ts.isTypeOfExpression(n.parent) &&
          n.parent.parent.getText(file) !== 'indexedDB.open(this.databaseName, DB_VERSION)'
        );
      }
      if (direct.test(n.text)) return true;
    }
    return ts.forEachChild(n, (child) => visit(child) || undefined) ?? false;
  }
  return visit(file);
}

it('keeps browser persistence in the scoped adapters', () => {
  expect(unscoped('draft.ts', "localStorage.setItem('x',value)")).toBe(true);
  expect(unscoped('draft.ts', "window['sessionStorage'].clear()")).toBe(true);
  expect(unscoped('draft.ts', "indexedDB.open('draft')")).toBe(true);
  const violations = readdirSync('src', { recursive: true, encoding: 'utf8' })
    .filter(
      (path) => /\.[jt]sx?$/.test(path) && !/\.(test|spec)\./.test(path) && !excluded.test(path),
    )
    .filter((path) => unscoped(path, readFileSync(join('src', path), 'utf8')));
  expect(violations).toEqual([]);
}, 30000);
