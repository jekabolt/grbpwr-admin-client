import { classTokens, classValueVisitors } from './class-values.js';

const KEEP = new Set(['outline-none', 'outline-hidden', 'ring-0']);

// The utility is what follows the last variant colon outside brackets.
function split(token) {
  let depth = 0;
  let cut = -1;
  for (let i = 0; i < token.length; i += 1) {
    const ch = token[i];
    if (ch === '[' || ch === '(') depth += 1;
    else if (ch === ']' || ch === ')') depth -= 1;
    else if (ch === ':' && depth === 0) cut = i;
  }
  return cut < 0 ? ['', token] : [token.slice(0, cut), token.slice(cut + 1)];
}

function prohibited(token) {
  const [variants, raw] = split(token);
  const utility = raw.replace(/^!/u, '').replace(/!$/u, '');
  if (!variants || KEEP.has(utility)) return false;
  const frame = /^-?(?:outline|ring)(?:-.+)?$/u.test(utility);
  // Tailwind also accepts arbitrary CSS declarations, including important overrides.
  const customFrame = /^\[(?:outline(?:-\w+)?|box-shadow):/u.test(utility);
  if (!frame && !customFrame) return false;
  // `data-[focused=true]:outline` is a state the screen owns, not the keyboard's focus
  const plain = variants.replace(/(?:data|aria)-\[[^\]]*\]/gu, '');
  return /(?<![\w=])focus(?:-visible|-within)?(?![\w=-])/u.test(plain);
}

export default {
  meta: {
    type: 'suggestion',
    docs: { description: 'No frame around a focused control (owner, 20.12.26).' },
    schema: [],
  },
  create(context) {
    return classValueVisitors((value, node, reportOnce) => {
      for (const token of classTokens(value)) {
        if (!prohibited(token)) continue;
        reportOnce(token, () => {
          context.report({
            node,
            message: `Remove "${token}": a focused control draws no frame (DESIGN.md).`,
          });
        });
      }
    }, context.sourceCode);
  },
};
