# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

`aws-sam-mermaid` (CLI name `sam-mermaid`) is a Node.js CLI that reads an AWS
SAM/CloudFormation template and generates a Mermaid flowchart of the stack —
what triggers what, and what each Lambda reads/writes. It's a static analysis
over the parsed template, not a simulation.

## Commands

```bash
npm install                              # install deps (only dependency: js-yaml)
npm test                                 # run tests (node's built-in test runner)
node --test test/buildGraph.test.js      # run a single test file
node --test --test-name-pattern="creates an implicit API Gateway node" # run a single test by name
node bin/sam-mermaid.js examples/order-service.yaml   # run the CLI against the example template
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
   also dedupes edges by `from=>to` key). Two passes over
   `AWS::Serverless::Function`/`AWS::Lambda::Function` resources:
   - **Pass 1 (explicit triggers)**: walks each function's `Events` block.
     Api/HttpApi events resolve their `RestApiId`/`ApiId` ref, falling back
     to a shared synthetic "implicit" API node (`ServerlessRestApi` /
     `ServerlessHttpApi`) when absent — mirroring what SAM auto-creates.
     S3/SNS/SQS/DynamoDB/Kinesis events resolve the referenced resource as
     the edge source. Schedule/EventBridgeRule events get their own
     synthetic node per event (`${functionId}_${eventId}`) since they aren't
     separate template resources.
   - **Pass 2 (inferred "uses" edges)**: runs `extractRefs` (see below) over
     each function's whole `Properties` block and adds a dashed edge to any
     resource referenced but not already connected by an explicit trigger
     edge. IAM roles, Lambda layers, and `AWS::Lambda::Permission` are
     excluded (`NOISY_TARGET_PREFIXES`) since they're plumbing, not data
     flow.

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

`bin/sam-mermaid.js` is the CLI entry point: hand-rolled arg parsing (no
dependency), then calls `generateMermaid` and either prints the result
(fenced in `` ```mermaid `` unless `--raw`) or writes it to `-o <file>`
(fenced unless the extension is `.mmd`/`.mermaid`).

## Adding support for a new resource type or event source

- New node shape/icon: add an entry to `TYPE_META` in `src/resourceTypes.js`.
- New explicit trigger (event source): add a `case` in the `switch` inside
  `buildGraph()` in `src/buildGraph.js`, plus a label in `eventLabel()`.
- Inferred "uses" edges require no code changes for new resource types —
  `extractRefs` already walks all properties generically. Only add to
  `NOISY_TARGET_PREFIXES` if a type should be excluded from that pass.

## Testing

`test/buildGraph.test.js` is the only test file, driven entirely against the
fixture template `examples/order-service.yaml` (which is intentionally rich:
implicit API events, all event source types, a Schedule event, and policy-
template refs, so it exercises both graph-building passes plus the
duplicate-edge-suppression logic). Prefer extending this fixture and its
tests over adding a second fixture, unless testing something the current
fixture structurally can't cover (e.g. JSON template parsing, `Fn::If`).
