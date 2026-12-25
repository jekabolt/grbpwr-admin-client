// SectionHeader carries a bottom margin in normal flow. Grid and column gaps add to it.
const classes = (node) => {
  const prop = node.attributes.find(
    (a) => a.type === 'JSXAttribute' && a.name.name === 'className',
  );
  const value = prop?.value;
  const literal = value?.type === 'JSXExpressionContainer' ? value.expression : value;
  return literal?.type === 'Literal' && typeof literal.value === 'string'
    ? literal.value.split(/\s+/)
    : [];
};

export default {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      doubled: 'The parent already sets a row gap. Set mb-0 on SectionHeader to use that gap once.',
    },
  },
  create(context) {
    const headers = new Set();
    return {
      ImportDeclaration(node) {
        if (node.source.value !== 'ui') return;
        for (const spec of node.specifiers)
          if (spec.type === 'ImportSpecifier' && spec.imported.name === 'SectionHeader')
            headers.add(spec.local.name);
      },
      JSXOpeningElement(node) {
        if (!headers.has(node.name.name) || classes(node).includes('mb-0')) return;
        const parent = node.parent.parent;
        if (parent.type !== 'JSXElement') return;
        const layout = classes(parent.openingElement);
        if (!layout.includes('grid') && !layout.includes('flex-col')) return;
        if (
          layout.some((c) => /^gap-(?:y-)?(?:stack|block|gutter|px|[1-9]\d*(?:\.5)?|0\.5)$/.test(c))
        )
          context.report({ node, messageId: 'doubled' });
      },
    };
  },
};
