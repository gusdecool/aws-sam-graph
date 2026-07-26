# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

The `aws-sam-mermaid` npm package (CLI command `sam-graph`, entry point
`bin/sam-graph.js`) is a Node.js CLI that reads an AWS SAM/CloudFormation
template and generates a Mermaid flowchart of the stack — what triggers what,
and what each Lambda reads/writes. It's a static analysis over the parsed
template, not a simulation.

## Commands

```bash
npm install                              # install deps (only dependency: js-yaml)
npm test                                 # run tests (node's built-in test runner)
node --test test/buildGraph.test.js      # run a single test file
node --test --test-name-pattern="creates an implicit API Gateway node" # run a single test by name
node bin/sam-graph.js examples/order-service.yaml   # run the CLI against the example template
```

There is no build step or linter configured — this is plain CommonJS Node
(`engines.node >= 16`), run directly.

## Architecture

The pipeline is a straight-line data flow through four modules, wired
together in `src/index.js` (`generateMermaid`):

1. **`src/parseTemplate.js`** — loads the template file (YAML or JSON) and
   returns the parsed object. YAML parsing uses a custom js-yaml schema
   (`src/cfnTags.js`) that normalizes CloudFormation's short-form intrinsic
   tags (`!Ref`, `!GetAtt`, `!Sub`, `!If`, ...) into the same long-form shape
   CloudFormation uses in JSON (`{ Ref: ... }`, `{ "Fn::GetAtt": [...] }`).
   This means every downstream module only ever has to handle one
   representation, regardless of which style the source template used.

2. **`src/buildGraph.js`** — turns the parsed template's `Resources` into a
   `{ nodes, edges }` graph (via the internal `GraphBuilder` class, which
   also dedupes edges by `from=>to` key). Three passes:
   - **Pass 1 (explicit function triggers)**: walks each
     `AWS::Serverless::Function`/`AWS::Lambda::Function`'s `Events` block.
     Api/HttpApi events resolve their `RestApiId`/`ApiId` ref, falling back
     to a shared synthetic "implicit" API node (`ServerlessRestApi` /
     `ServerlessHttpApi`) when absent — mirroring what SAM auto-creates.
     S3/SNS/SQS/DynamoDB/Kinesis events resolve the referenced resource as
     the edge source. Schedule/EventBridgeRule events get their own
     synthetic node per event (`${functionId}_${eventId}`) since they aren't
     separate template resources.
   - **Pass 2 (standalone `AWS::Events::Rule` resources)**: distinct from the
     Schedule/EventBridgeRule shorthand in pass 1 — a top-level Rule resource
     with its own `EventPattern`/`Targets`. A synthetic node
     (`${ruleId}_pattern`, via `summarizeEventPattern`) summarizes what the
     rule listens for and feeds into it; each `Targets[].Arn` it resolves to
     gets its own outgoing edge (e.g. to an `AWS::Events::ApiDestination`).
     Anything else a given target references (its invocation `RoleArn`, a
     `DeadLetterConfig` queue, ...) is resolved and wired from *that target's
     resource*, not the rule — a rule can fan out to several targets, each
     with its own role/DLQ, so attributing them to the rule itself would be
     wrong when they differ per target.
   - **Pass 3 (inferred "uses" edges)**: runs `extractRefs` (see below) over
     every resource's whole `Properties` block (a Rule's `Targets` are
     excluded here — pass 2 already scoped their refs per-target above) and
     adds a dashed edge to any resource referenced but not already connected
     by an explicit edge from passes 1–2. Lambda layers and
     `AWS::Lambda::Permission` are always excluded
     (`NOISY_TARGET_PREFIXES`); `AWS::IAM::*` is only excluded when the
     *source* is a Function (its own execution role is boilerplate every
     function has) — an IAM role referenced by anything else is shown, since
     that's a meaningful cross-service permission, not noise. Every "uses"
     edge (here and the per-target ones in pass 2) is labeled with the
     target's own CloudFormation type via `serviceLabel()` (e.g.
     `AWS::SQS::Queue`) rather than a generic "uses" string or the target's
     logical ID — the type is what tells you *what kind* of service is being
     reached at a glance.

3. **`src/refs.js`** (`extractRefs`) — recursively walks any property value
   and collects logical resource IDs referenced via `Ref`, `Fn::GetAtt`, or
   `${LogicalId}`/`${LogicalId.Attr}` tokens inside `Fn::Sub` strings, cross-
   checked against the known set of resource IDs so parameters/pseudo params
   don't get pulled in. This is the mechanism behind both env-var refs and
   SAM policy templates (`DynamoDBCrudPolicy`, `SNSPublishMessagePolicy`,
   etc.) resolving to graph edges — it doesn't special-case policy names, it
   just finds every `Ref`/`GetAtt`/`Sub` anywhere in the properties tree.

4. **`src/resourceTypes.js`** — maps CloudFormation resource `Type` strings
   to a Mermaid node shape + emoji icon (`metaFor`). Unrecognized types fall
   back to a plain rect node so nothing is silently dropped from the
   diagram.

5. **`src/toMermaid.js`** — renders the `{ nodes, edges }` graph as Mermaid
   `flowchart` syntax. `SHAPES` maps the shape names from `resourceTypes.js`
   to Mermaid node syntax; edge style (`solid`/`dashed`) maps to `-->`/`-.->`.

`bin/sam-graph.js` is the CLI entry point: hand-rolled arg parsing (no
dependency), then calls `generateMermaid` and either prints the result
(fenced in `` ```mermaid `` unless `--raw`) or writes it to `-o <file>`
(fenced unless the extension is `.mmd`/`.mermaid`).

## Adding support for a new resource type or event source

- New node shape/icon: add an entry to `TYPE_META` in `src/resourceTypes.js`.
- New explicit trigger (event source): add a `case` in the `switch` inside
  `buildGraph()` in `src/buildGraph.js`, plus a label in `eventLabel()`.
- Inferred "uses" edges require no code changes for new resource types —
  `extractRefs` already walks all properties generically, and the edge label
  (via `serviceLabel()`) is just the target's own `Type` string, so new types
  pick this up automatically. Only add to `NOISY_TARGET_PREFIXES` if a type
  should always be excluded from that pass regardless of source; if it should
  only be excluded when referenced by a Function specifically, add a
  source-type check instead (see the `AWS::IAM::` handling in pass 3).

## Testing

Two fixture templates, one test file each:

- `examples/order-service.yaml` / `test/buildGraph.test.js` — Lambda-centric:
  implicit API events, all event source types, a Schedule event, and policy-
  template refs, so it exercises pass 1 and pass 3 plus the duplicate-edge-
  suppression logic.
- `examples/event-bridge.yml` / `test/eventBridgeRule.test.js` — no Lambda
  functions at all; a standalone `AWS::Events::Rule` fanning out to
  `AWS::Events::ApiDestination` targets, each with its own `Connection`, a
  shared IAM role, DLQs, and a CloudWatch Alarm watching the rule. Exercises
  pass 2 and the non-Function side of pass 3 (IAM roles not suppressed).

Prefer extending one of these fixtures/tests over adding a third, unless
testing something neither can structurally cover (e.g. JSON template
parsing, `Fn::If`).
