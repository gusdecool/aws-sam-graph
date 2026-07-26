'use strict';

const { metaFor } = require('./resourceTypes');
const { extractRefs } = require('./refs');

const IMPLICIT_REST_API_ID = 'ServerlessRestApi';
const IMPLICIT_HTTP_API_ID = 'ServerlessHttpApi';

// Resource types that represent permissions/plumbing rather than data flow —
// excluded from the generic "uses" pass to keep the diagram readable.
const NOISY_TARGET_PREFIXES = ['AWS::Serverless::LayerVersion', 'AWS::Lambda::Permission'];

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

// Edge label for a resource-to-resource connection: the target's own
// CloudFormation type (e.g. "AWS::SQS::Queue") reads more usefully than a
// generic "uses" or a repeat of the target node's own logical ID.
function serviceLabel(targetId, resources, fallback) {
  const type = resources[targetId] && resources[targetId].Type;
  return type || fallback;
}

function withoutTargets(props) {
  const { Targets, ...rest } = props;
  return rest;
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
 * Summarizes an `AWS::Events::Rule` EventPattern into a short label — the
 * detail-type(s) if present (the common case for app-generated events),
 * falling back to source(s), then a generic placeholder.
 */
function summarizeEventPattern(pattern) {
  if (!pattern || typeof pattern !== 'object') return 'event pattern';

  const detailType = pattern['detail-type'];
  if (Array.isArray(detailType) && detailType.length > 0) return shorten(detailType.join(', '));
  if (typeof detailType === 'string') return shorten(detailType);

  const source = pattern.source;
  if (Array.isArray(source) && source.length > 0) return shorten(source.join(', '));
  if (typeof source === 'string') return shorten(source);

  return 'event pattern';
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

  // Second pass: standalone AWS::Events::Rule resources (as opposed to the
  // EventBridgeRule/Schedule shorthand under a Function's own Events block,
  // handled above). A synthetic node summarizes what the rule listens for,
  // feeding into the rule; each Target it invokes (resolved from `Arn`) gets
  // its own edge out of the rule. Anything else a target references (its
  // invocation role, a DeadLetterConfig queue, ...) is scoped to that specific
  // target's resource, not the rule as a whole, since a rule can fan out to
  // multiple targets each with their own role/DLQ.
  for (const [id, resource] of Object.entries(resources)) {
    if (!resource || typeof resource !== 'object') continue;
    if (resource.Type !== 'AWS::Events::Rule') continue;

    const props = resource.Properties || {};

    if (props.EventPattern) {
      const patternId = `${id}_pattern`;
      const label = summarizeEventPattern(props.EventPattern);
      g.addNode(patternId, label, null);
      g.addEdge(patternId, id, label, 'solid');
    }

    const targets = Array.isArray(props.Targets) ? props.Targets : [];
    for (const target of targets) {
      if (!target || typeof target !== 'object') continue;
      const targetId = resolveSingleRef(target.Arn, resourceIds);
      if (!targetId) continue;

      g.addEdge(id, targetId, serviceLabel(targetId, resources, target.Id ? String(target.Id) : 'target'), 'solid');

      const targetIsFunction =
        resources[targetId] &&
        (resources[targetId].Type === 'AWS::Serverless::Function' || resources[targetId].Type === 'AWS::Lambda::Function');

      for (const refId of extractRefs(target, resourceIds)) {
        if (refId === targetId) continue;
        const refType = resources[refId] && resources[refId].Type;
        if (refType) {
          if (NOISY_TARGET_PREFIXES.some((p) => refType.startsWith(p))) continue;
          if (targetIsFunction && refType.startsWith('AWS::IAM::')) continue;
        }
        if (g.hasEdgeBetween(targetId, refId)) continue;
        g.addEdge(targetId, refId, serviceLabel(refId, resources, 'uses'), 'dashed');
      }
    }
  }

  // Third pass: infer "uses" relationships from anything a resource's
  // Properties reference (env vars, SAM policy templates, destinations,
  // ApiDestination connections, alarm dimensions, ...) that isn't already
  // wired up by an explicit edge above.
  for (const [id, resource] of Object.entries(resources)) {
    if (!resource || typeof resource !== 'object') continue;
    const type = resource.Type;
    const isFunction = type === 'AWS::Serverless::Function' || type === 'AWS::Lambda::Function';

    const props = resource.Properties || {};
    // Rule.Targets is scoped to each target's own resource in pass 2 above
    // (a rule can fan out to several targets, each with its own role/DLQ) —
    // excluded here so it isn't also attributed to the rule itself.
    const scanProps = type === 'AWS::Events::Rule' ? withoutTargets(props) : props;
    const refs = extractRefs(scanProps, resourceIds);

    for (const targetId of refs) {
      if (targetId === id) continue;
      const targetType = resources[targetId] && resources[targetId].Type;
      if (targetType) {
        if (NOISY_TARGET_PREFIXES.some((p) => targetType.startsWith(p))) continue;
        // A function's own execution role is boilerplate every function has;
        // an IAM role referenced by anything else (e.g. an EventBridge Rule
        // target invoking an API destination) is a meaningful permission
        // worth showing.
        if (isFunction && targetType.startsWith('AWS::IAM::')) continue;
      }
      if (g.hasEdgeBetween(id, targetId)) continue;
      g.addEdge(id, targetId, serviceLabel(targetId, resources, 'uses'), 'dashed');
    }
  }

  return { nodes: g.nodes, edges: g.edges };
}

module.exports = { buildGraph, IMPLICIT_REST_API_ID, IMPLICIT_HTTP_API_ID };
