'use strict';

const SHAPES = {
  rect: (id, text) => `${id}["${text}"]`,
  rounded: (id, text) => `${id}("${text}")`,
  stadium: (id, text) => `${id}(["${text}"])`,
  subroutine: (id, text) => `${id}[["${text}"]]`,
  cylinder: (id, text) => `${id}[("${text}")]`,
  rhombus: (id, text) => `${id}{"${text}"}`,
  hexagon: (id, text) => `${id}{{"${text}"}}`,
};

function escapeText(text) {
  return String(text).replace(/"/g, "'").replace(/\n/g, ' ');
}

function renderNode(node) {
  const shapeFn = SHAPES[node.shape] || SHAPES.rect;
  const text = escapeText(node.icon ? `${node.icon} ${node.label}` : node.label);
  return `    ${shapeFn(node.id, text)}`;
}

function renderEdge(edge) {
  const arrow = edge.style === 'dashed' ? '-.->' : '-->';
  const label = edge.label ? `|"${escapeText(edge.label).replace(/\|/g, '/')}"|` : '';
  return `    ${edge.from} ${arrow}${label} ${edge.to}`;
}

/**
 * Renders a { nodes, edges } graph (see buildGraph.js) as Mermaid
 * `flowchart` syntax.
 */
function toMermaid({ nodes, edges }, { direction = 'TD' } = {}) {
  const lines = [`flowchart ${direction}`];

  for (const node of nodes.values()) {
    lines.push(renderNode(node));
  }

  if (edges.length > 0) lines.push('');
  for (const edge of edges) {
    lines.push(renderEdge(edge));
  }

  return lines.join('\n');
}

module.exports = { toMermaid, SHAPES };
