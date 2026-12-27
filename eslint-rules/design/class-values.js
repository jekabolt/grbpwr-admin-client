const CLASS_HELPERS = new Set(['cn', 'clsx', 'classNames']);

function unwrap(node) {
  if (
    node &&
    [
      'ChainExpression',
      'TSAsExpression',
      'TSInstantiationExpression',
      'TSNonNullExpression',
      'TSSatisfiesExpression',
      'TSTypeAssertion',
    ].includes(node.type)
  ) {
    return unwrap(node.expression);
  }
  return node;
}

/**
 * Visit every statically visible class fragment accepted by className or the three class helpers
 * used in this repository. Conditional branches and clsx object keys are classes too.
 */
export function visitClassValues(node, visit, onIdentifier) {
  node = unwrap(node);
  if (!node) return;

  switch (node.type) {
    case 'Identifier':
      onIdentifier?.(node);
      return;
    case 'Literal':
      if (typeof node.value === 'string') visit(node.value, node);
      return;
    case 'TemplateLiteral':
      for (const quasi of node.quasis) visit(quasi.value.raw, quasi);
      for (const expression of node.expressions) visitClassValues(expression, visit, onIdentifier);
      return;
    case 'JSXExpressionContainer':
      visitClassValues(node.expression, visit, onIdentifier);
      return;
    case 'ConditionalExpression':
      visitClassValues(node.consequent, visit, onIdentifier);
      visitClassValues(node.alternate, visit, onIdentifier);
      return;
    case 'LogicalExpression':
    case 'BinaryExpression':
      visitClassValues(node.left, visit, onIdentifier);
      visitClassValues(node.right, visit, onIdentifier);
      return;
    case 'ArrayExpression':
      for (const element of node.elements) visitClassValues(element, visit, onIdentifier);
      return;
    case 'ObjectExpression':
      for (const property of node.properties) {
        if (property.type === 'SpreadElement') {
          visitClassValues(property.argument, visit, onIdentifier);
          continue;
        }
        if (property.computed) {
          visitClassValues(property.key, visit, onIdentifier);
        } else if (property.key.type === 'Identifier') {
          visit(property.key.name, property.key);
        } else if (property.key.type === 'Literal' && typeof property.key.value === 'string') {
          visit(property.key.value, property.key);
        }
      }
      return;
    case 'CallExpression':
    case 'NewExpression':
      for (const argument of node.arguments) {
        if (argument.type === 'SpreadElement') visitClassValues(argument.argument, visit, onIdentifier);
        else visitClassValues(argument, visit, onIdentifier);
      }
      return;
    default:
      return;
  }
}

export function classValueVisitors(check, sourceCode) {
  // Follow local constants only when a rule opts in. A class shared by several
  // controls should be checked once, at its declaration.
  const visited = new Set();
  function follow(identifier) {
    for (let scope = sourceCode.getScope(identifier); scope; scope = scope.upper) {
      const binding = scope.set.get(identifier.name);
      if (!binding) continue;
      const def = binding.defs[0];
      if (def?.parent?.kind !== 'const' || def.node.id?.type !== 'Identifier') return;
      if (visited.has(binding)) return;
      visited.add(binding);
      inspect(def.node.init);
      return;
    }
  }

  const seen = new Set();
  const inspect = (node) => {
    visitClassValues(node, (value, valueNode) => {
      check(value, valueNode, (identity, report) => {
        const start =
          valueNode.range?.[0] ?? `${valueNode.loc?.start.line}:${valueNode.loc?.start.column}`;
        const key = `${start}:${identity}`;
        if (seen.has(key)) return;
        seen.add(key);
        report();
      });
    }, sourceCode ? follow : undefined);
  };

  return {
    JSXAttribute(node) {
      if (node.name.type === 'JSXIdentifier' && node.name.name === 'className') inspect(node.value);
    },
    CallExpression(node) {
      if (node.callee.type === 'Identifier' && CLASS_HELPERS.has(node.callee.name)) inspect(node);
    },
  };
}

export function classTokens(value) {
  return value.split(/\s+/u).filter(Boolean);
}
