'use strict';

const { metaFor } = require('./resourceTypes');
const { extractRefs } = require('./refs');

const IMPLICIT_REST_API_ID = 'ServerlessRestApi';
const IMPLICIT_HTTP_API_ID = 'ServerlessHttpApi';

// Resource types that represent permissions/plumbing rather than data flow —
// excluded from the generic "function uses X" pass to keep the diagram readable.
const NOISY_TARGET_PREFIXES = ['AWS::IAM::', 'AWS::Serverless::LayerVersion', 'AWS::Lambda::Permission'];

class GraphBuilder {
  constructor() {
    this.nodes = new Map();
    this.edges = [];
    this._edgeKeys = new Set();
  }

  addNode(id, label, type) {
    if (this.nodes.has(id)) return id;
    const meta = metaFor(type);
    this.nodes.set(id, { id, label, shape: meta.shape, icon: meta.icon, type: type || null });
    return id;
  }

  addEdge(from, to, label, style = 'solid') {
    if (!from || !to || from === to) return;
    const key = `${from}=>${to}`;
    if (this._edgeKeys.has(key)) return;
    this._edgeKeys.add(key);
    this.edges.push({ from, to, label, style });
  }

  hasEdgeBetween(from, to) {
    return this._edgeKeys.has(`${from}=>${to}`) || this._edgeKeys.has(`${to}=>${from}`);
  }
}

function shorten(text, max = 40) {
  if (typeof text !== 'string') return text;
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function resolveSingleRef(value, resourceIds) {
  const refs = extractRefs(value, resourceIds);
  return refs.size > 0 ? [...refs][0] : null;
}

function eventLabel(type, props) {
  switch (type) {
    case 'Api':
      return `${(props.Method || 'ANY').toString().toUpperCase()} ${props.Path || ''}`.trim();
    case 'HttpApi':
      return `${(props.Method || 'ANY').toString().toUpperCase()} ${props.Path || ''}`.trim();
    case 'S3': {
      const evt = Array.isArray(props.Events) ? props.Events.join(', ') : props.Events;
      return `S3: ${evt || 'event'}`;
    }
    case 'SNS':
      return 'SNS message';
    case 'SQS':
      return 'SQS message';
    case 'DynamoDB':
      return 'DynamoDB Stream';
    case 'Kinesis':
      return 'Kinesis record';
    case 'Schedule':
      return shorten(props.Schedule || 'schedule');
    case 'ScheduleV2':
      return shorten(props.ScheduleExpression || 'schedule');
    case 'CloudWatchEvent':
    case 'EventBridgeRule':
      return shorten(props.RuleName || 'event pattern');
    default:
      return type;
  }
}

/**
 * Builds a graph of { nodes, edges } describing a SAM/CloudFormation template:
 * every resource becomes a node, and edges represent either an explicit
 * trigger (Function `Events`) or an inferred "uses" relationship (a Ref/
 * GetAtt/Sub found inside a Function's Properties pointing at another
 * resource).
 */
function buildGraph(template) {
  const resources = template.Resources;
  const resourceIds = new Set(Object.keys(resources));
  const g = new GraphBuilder();

  for (const [id, resource] of Object.entries(resources)) {
    if (!resource || typeof resource !== 'object') continue;
    g.addNode(id, id, resource.Type);
  }

  for (const [id, resource] of Object.entries(resources)) {
    if (!resource || typeof resource !== 'object') continue;
    const type = resource.Type;
    if (type !== 'AWS::Serverless::Function' && type !== 'AWS::Lambda::Function') continue;

    const props = resource.Properties || {};
    const events = props.Events || {};

    for (const [eventId, event] of Object.entries(events)) {
      if (!event || typeof event !== 'object') continue;
      const eventType = event.Type;
      const eventProps = event.Properties || {};
      const label = eventLabel(eventType, eventProps);

      let sourceId = null;

      switch (eventType) {
        case 'Api':
          sourceId = resolveSingleRef(eventProps.RestApiId, resourceIds) || IMPLICIT_REST_API_ID;
          g.addNode(sourceId, sourceId === IMPLICIT_REST_API_ID ? 'API Gateway (implicit)' : sourceId, 'AWS::Serverless::Api');
          break;
        case 'HttpApi':
          sourceId = resolveSingleRef(eventProps.ApiId, resourceIds) || IMPLICIT_HTTP_API_ID;
          g.addNode(sourceId, sourceId === IMPLICIT_HTTP_API_ID ? 'HTTP API (implicit)' : sourceId, 'AWS::Serverless::HttpApi');
          break;
        case 'S3':
          sourceId = resolveSingleRef(eventProps.Bucket, resourceIds);
          break;
        case 'SNS':
          sourceId = resolveSingleRef(eventProps.Topic, resourceIds);
          break;
        case 'SQS':
          sourceId = resolveSingleRef(eventProps.Queue, resourceIds);
          break;
        case 'DynamoDB':
          sourceId = resolveSingleRef(eventProps.Stream, resourceIds);
          break;
        case 'Kinesis':
          sourceId = resolveSingleRef(eventProps.Stream, resourceIds);
          break;
        case 'Schedule':
        case 'ScheduleV2':
        case 'CloudWatchEvent':
        case 'EventBridgeRule': {
          sourceId = `${id}_${eventId}`;
          g.addNode(sourceId, label, 'AWS::Events::Rule');
          break;
        }
        default: {
          sourceId = `${id}_${eventId}`;
          g.addNode(sourceId, `${eventType || eventId}`, null);
        }
      }

      if (sourceId) {
        g.addEdge(sourceId, id, label, 'solid');
      }
    }
  }

  // Second pass: infer "uses" relationships from anything a function's
  // Properties reference (env vars, SAM policy templates, destinations, ...).
  for (const [id, resource] of Object.entries(resources)) {
    if (!resource || typeof resource !== 'object') continue;
    const type = resource.Type;
    if (type !== 'AWS::Serverless::Function' && type !== 'AWS::Lambda::Function') continue;

    const props = resource.Properties || {};
    const refs = extractRefs(props, resourceIds);

    for (const targetId of refs) {
      if (targetId === id) continue;
      const targetType = resources[targetId] && resources[targetId].Type;
      if (targetType && NOISY_TARGET_PREFIXES.some((p) => targetType.startsWith(p))) continue;
      if (g.hasEdgeBetween(id, targetId)) continue;
      g.addEdge(id, targetId, 'uses', 'dashed');
    }
  }

  return { nodes: g.nodes, edges: g.edges };
}

module.exports = { buildGraph, IMPLICIT_REST_API_ID, IMPLICIT_HTTP_API_ID };
