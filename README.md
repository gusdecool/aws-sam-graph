# aws-sam-mermaid

Generate a [Mermaid](https://mermaid.js.org/) flowchart from an AWS SAM (or plain
CloudFormation) template, so you can see what a stack actually does without
re-reading the whole YAML file.

It reads the `Resources` section, figures out what triggers what (API Gateway
routes, S3/SNS/SQS/DynamoDB/Kinesis event sources, EventBridge schedules) and
what each Lambda function reads/writes (via `Environment` variables and SAM
policy templates like `DynamoDBCrudPolicy`), and renders it as a flowchart.

> **Note:** not published to npm yet. Until then, run it from a clone of this
> repo with `npx .` (or `node bin/sam-mermaid.js ...`) instead of
> `npx aws-sam-mermaid`, or `npm link` to install the `sam-mermaid` command
> globally.

## Usage

```bash
npx aws-sam-mermaid template.yaml
```

This prints a ` ```mermaid ` fenced block to stdout — paste it straight into
a GitHub README, a Notion page, or the [Mermaid Live Editor](https://mermaid.live).

```bash
# Write straight into a docs file (fenced automatically because of the .md extension)
npx aws-sam-mermaid template.yaml -o ARCHITECTURE.md

# Write raw Mermaid syntax (no fence) to a .mmd file, e.g. for mermaid-cli
npx aws-sam-mermaid template.yaml --raw -o diagram.mmd

# Top-down instead of the default left-to-right layout
npx aws-sam-mermaid template.yaml -d TD
```

```
Usage:
  sam-mermaid <template.yaml> [options]

Options:
  -o, --output <file>     Write to a file instead of stdout.
                           .mmd/.mermaid extension writes raw Mermaid syntax;
                           any other extension (e.g. .md) wraps it in a
                           ```mermaid fenced code block.
  -d, --direction <dir>   Flowchart direction: TD, LR, RL, BT (default: LR).
  --raw                   Print raw Mermaid syntax to stdout (no code fence).
  -h, --help              Show help.
  -v, --version           Show the installed version.
```

## What it draws

- **Nodes**: every resource in `Resources`, shaped/iconed by type (λ Lambda,
  🌐 API Gateway, 🗄️ DynamoDB/RDS, 🪣 S3, 📢 SNS, 📥 SQS, ⏰ schedules/rules, 🔀
  Step Functions, ...). Unrecognized types still get a plain node so nothing
  is silently dropped.
- **Solid edges**: explicit triggers, taken from each function's `Events`
  block — API routes (with method + path), S3/SNS/SQS/DynamoDB
  Stream/Kinesis event sources, and `Schedule`/`EventBridgeRule` events (which
  get their own synthetic node per event, since they aren't separate
  resources).
- **Dashed "uses" edges**: inferred from `Ref` / `Fn::GetAtt` / `Fn::Sub`
  references inside a function's `Properties` (env vars, SAM policy
  templates like `DynamoDBCrudPolicy`/`SNSPublishMessagePolicy`, destination
  configs, ...) that aren't already covered by an explicit trigger edge.
  IAM roles and Lambda layers are excluded from this pass — they're
  plumbing, not data flow.
- API Gateway/HTTP API events without an explicit `RestApiId`/`ApiId` are
  drawn against a shared "implicit" API node (`ServerlessRestApi` /
  `ServerlessHttpApi`), matching what SAM auto-creates for you.

Both short-form YAML tags (`!Ref`, `!GetAtt`, `!Sub`, ...) and long-form
(`Fn::Ref`, `{"Fn::GetAtt": [...]}`) are supported — the parser normalizes
short-form tags before graph-building, so both templates produce the same
diagram.

## Try it on the example template

```bash
node bin/sam-mermaid.js examples/order-service.yaml
```

## Local development

```bash
npm install
npm test
```

## Limitations

This is a static analysis, not a simulation — it won't resolve values that
depend on `Fn::If`/conditions, nested stacks, or CDK-synthesized templates
with generated logical IDs. Deeply parameterized `Fn::Sub` strings only
resolve `${LogicalId}` / `${LogicalId.Attribute}` tokens; arbitrary string
concatenation is not evaluated.

## License

MIT
