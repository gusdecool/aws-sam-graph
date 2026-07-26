'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { parseTemplate } = require('../src/parseTemplate');
const { buildGraph } = require('../src/buildGraph');
const { toMermaid } = require('../src/toMermaid');

// Structurally different from order-service.yaml: no Lambda functions at all —
// a standalone AWS::Events::Rule fanning out to AWS::Events::ApiDestination
// targets, each with its own Connection, a shared IAM role, DLQs, and a
// CloudWatch Alarm watching the rule. Exercises graph-building paths that
// only trigger for non-Function resources.
const EXAMPLE = path.join(__dirname, '..', 'examples', 'event-bridge.yml');

function edge(edges, from, to) {
  return edges.find((e) => e.from === from && e.to === to);
}

test('creates a synthetic node summarizing the Rule EventPattern', () => {
  const { nodes, edges } = buildGraph(parseTemplate(EXAMPLE));
  assert.ok(nodes.has('PartnerDataTransferRule_pattern'));
  const e = edge(edges, 'PartnerDataTransferRule_pattern', 'PartnerDataTransferRule');
  assert.ok(e);
  assert.equal(e.label, 'confirmed, modified, cancelled');
});

test('wires a Rule to each Target it invokes', () => {
  const { edges } = buildGraph(parseTemplate(EXAMPLE));
  const toInternal = edge(edges, 'PartnerDataTransferRule', 'InternalApiDestination');
  const toPartner = edge(edges, 'PartnerDataTransferRule', 'PartnerApiDestination');
  assert.ok(toInternal);
  assert.equal(toInternal.style, 'solid');
  assert.equal(toInternal.label, 'AWS::Events::ApiDestination');
  assert.ok(toPartner);
});

test('wires an ApiDestination to the Connection it uses, labeled with the target service type', () => {
  const { edges } = buildGraph(parseTemplate(EXAMPLE));
  const toInternalConn = edge(edges, 'InternalApiDestination', 'InternalAuthConnection');
  assert.ok(toInternalConn);
  assert.equal(toInternalConn.label, 'AWS::Events::Connection');
  assert.ok(edge(edges, 'PartnerApiDestination', 'PartnerAuthConnection'));
});

test('wires each ApiDestination to the IAM role its target assumes, not the rule', () => {
  const { edges } = buildGraph(parseTemplate(EXAMPLE));
  const internal = edge(edges, 'InternalApiDestination', 'ApiRole');
  const partner = edge(edges, 'PartnerApiDestination', 'ApiRole');
  assert.ok(internal, 'IAM roles should not be suppressed for non-Function sources');
  assert.equal(internal.style, 'dashed');
  assert.equal(internal.label, 'AWS::IAM::Role');
  assert.ok(partner);
  assert.ok(!edge(edges, 'PartnerDataTransferRule', 'ApiRole'), 'role is scoped to the target, not the rule');
});

test('wires each ApiDestination to its own target DLQ, not the rule', () => {
  const { edges } = buildGraph(parseTemplate(EXAMPLE));
  const toInternalDlq = edge(edges, 'InternalApiDestination', 'InternalDLQ');
  assert.ok(toInternalDlq);
  assert.equal(toInternalDlq.label, 'AWS::SQS::Queue');
  assert.ok(edge(edges, 'PartnerApiDestination', 'PartnerDLQ'));
  assert.ok(!edge(edges, 'PartnerDataTransferRule', 'InternalDLQ'), 'DLQ is scoped to the target, not the rule');
  assert.ok(!edge(edges, 'PartnerDataTransferRule', 'PartnerDLQ'), 'DLQ is scoped to the target, not the rule');
});

test('wires a CloudWatch Alarm to the Rule it monitors', () => {
  const { edges } = buildGraph(parseTemplate(EXAMPLE));
  const toRule = edge(edges, 'PartnerDataTransferRuleAlarm', 'PartnerDataTransferRule');
  assert.ok(toRule);
  assert.equal(toRule.label, 'AWS::Events::Rule');
});

test('renders valid mermaid flowchart syntax', () => {
  const graph = buildGraph(parseTemplate(EXAMPLE));
  const mermaid = toMermaid(graph, { direction: 'TD' });
  assert.match(mermaid, /^flowchart TD/);
  assert.match(mermaid, /PartnerDataTransferRule\("⏰ PartnerDataTransferRule"\)/);
  assert.match(mermaid, /InternalApiDestination\(\["🎯 InternalApiDestination"\]\)/);
  assert.match(mermaid, /-->\|"AWS::Events::ApiDestination"\| InternalApiDestination/);
  assert.match(mermaid, /InternalApiDestination -\.->\|"AWS::IAM::Role"\| ApiRole/);
});
