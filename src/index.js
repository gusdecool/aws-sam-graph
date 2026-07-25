'use strict';

const { parseTemplate } = require('./parseTemplate');
const { buildGraph } = require('./buildGraph');
const { toMermaid } = require('./toMermaid');

/**
 * Reads a SAM/CloudFormation template file and returns its Mermaid
 * flowchart representation as a string.
 */
function generateMermaid(filePath, options = {}) {
  const template = parseTemplate(filePath);
  const graph = buildGraph(template);
  return toMermaid(graph, options);
}

module.exports = { generateMermaid, parseTemplate, buildGraph, toMermaid };
