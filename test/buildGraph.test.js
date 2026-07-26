'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { parseTemplate } = require('../src/parseTemplate');
const { buildGraph } = require('../src/buildGraph');
const { toMermaid } = require('../src/toMermaid');

const EXAMPLE = path.join(__dirname, '..', 'examples', 'order-service.yaml');

function edge(edges, from, to) {
  return edges.find((e) => e.from === from && e.to === to);
}

test('parses short-form intrinsic tags into Ref/Fn:: shapes', () => {
  const template = parseTemplate(EXAMPLE);
  const props = template.Resources.CreateOrderFunction.Properties;
  assert.deepEqual(props.Environment.Variables.TABLE_NAME, { Ref: 'OrdersTable' });
  assert.deepEqual(props.Policies[1].SNSPublishMessagePolicy.TopicName, {
    'Fn::GetAtt': ['OrderEventsTopic', 'TopicName'],
  });
});

test('builds a node for every resource', () => {
  const { nodes } = buildGraph(parseTemplate(EXAMPLE));
  for (const id of [
    'OrdersTable',
    'OrderEventsTopic',
    'OrderNotificationsQueue',
    'UploadsBucket',
    'CreateOrderFunction',
    'GetOrderFunction',
    'StreamProcessorFunction',
    'NotifyFunction',
    'ProcessUploadFunction',
    'CleanupFunction',
  ]) {
    assert.ok(nodes.has(id), `expected node ${id}`);
  }
});

test('creates an implicit API Gateway node for Api events without RestApiId', () => {
  const { nodes, edges } = buildGraph(parseTemplate(EXAMPLE));
  assert.ok(nodes.has('ServerlessRestApi'));
  assert.ok(edge(edges, 'ServerlessRestApi', 'CreateOrderFunction'));
  assert.equal(edge(edges, 'ServerlessRestApi', 'CreateOrderFunction').label, 'POST /orders');
});

test('wires explicit event sources to their function', () => {
  const { edges } = buildGraph(parseTemplate(EXAMPLE));
  assert.ok(edge(edges, 'OrdersTable', 'StreamProcessorFunction'));
  assert.ok(edge(edges, 'OrderEventsTopic', 'NotifyFunction'));
  assert.ok(edge(edges, 'OrderNotificationsQueue', 'NotifyFunction'));
  assert.ok(edge(edges, 'UploadsBucket', 'ProcessUploadFunction'));
});

test('creates a synthetic node per Schedule event', () => {
  const { nodes, edges } = buildGraph(parseTemplate(EXAMPLE));
  assert.ok(nodes.has('CleanupFunction_Nightly'));
  assert.ok(edge(edges, 'CleanupFunction_Nightly', 'CleanupFunction'));
});

test('infers dashed "uses" edges from Policies/Environment refs not already wired by an event, labeled with the target service type', () => {
  const { edges } = buildGraph(parseTemplate(EXAMPLE));
  const usesTable = edge(edges, 'CreateOrderFunction', 'OrdersTable');
  assert.ok(usesTable);
  assert.equal(usesTable.style, 'dashed');
  assert.equal(usesTable.label, 'AWS::DynamoDB::Table');
  assert.ok(edge(edges, 'CreateOrderFunction', 'OrderEventsTopic'));
  assert.ok(edge(edges, 'CleanupFunction', 'OrdersTable'));
});

test('does not duplicate an edge already created by an explicit event', () => {
  const { edges } = buildGraph(parseTemplate(EXAMPLE));
  // StreamProcessorFunction both consumes OrdersTable's stream (event) and
  // sends to OrderNotificationsQueue (policy ref) — only one edge per pair.
  const pairs = edges.filter(
    (e) =>
      (e.from === 'OrdersTable' && e.to === 'StreamProcessorFunction') ||
      (e.from === 'StreamProcessorFunction' && e.to === 'OrdersTable')
  );
  assert.equal(pairs.length, 1);
});

test('renders valid mermaid flowchart syntax', () => {
  const graph = buildGraph(parseTemplate(EXAMPLE));
  const mermaid = toMermaid(graph, { direction: 'LR' });
  assert.match(mermaid, /^flowchart LR/);
  assert.match(mermaid, /CreateOrderFunction\("λ CreateOrderFunction"\)/);
  assert.match(mermaid, /OrdersTable\[\("🗄️ OrdersTable"\)\]/);
  assert.match(mermaid, /-->\|"POST \/orders"\| CreateOrderFunction/);
  assert.match(mermaid, /-\.->\|"AWS::DynamoDB::Table"\| OrdersTable/);
});
