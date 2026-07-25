#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { generateMermaid } = require('../src/index');
const pkg = require('../package.json');

const HELP = `
sam-mermaid — generate a Mermaid diagram from an AWS SAM/CloudFormation template

Usage:
  sam-mermaid <template.yaml> [options]

Options:
  -o, --output <file>     Write to a file instead of stdout.
                           .mmd/.mermaid extension writes raw Mermaid syntax;
                           any other extension (e.g. .md) wraps it in a
                           \`\`\`mermaid fenced code block.
  -d, --direction <dir>   Flowchart direction: TD, LR, RL, BT (default: LR).
  --raw                   Print raw Mermaid syntax to stdout (no code fence).
  -h, --help              Show this help.
  -v, --version           Show the installed version.

Examples:
  npx sam-mermaid template.yaml
  npx sam-mermaid template.yaml -o ARCHITECTURE.md
  npx sam-mermaid template.yaml --raw -o diagram.mmd
`;

function parseArgs(argv) {
  const args = { direction: 'LR', raw: false, output: null, file: null };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    switch (arg) {
      case '-h':
      case '--help':
        args.help = true;
        break;
      case '-v':
      case '--version':
        args.version = true;
        break;
      case '-o':
      case '--output':
        args.output = argv[++i];
        break;
      case '-d':
      case '--direction':
        args.direction = (argv[++i] || '').toUpperCase();
        break;
      case '--raw':
        args.raw = true;
        break;
      default:
        if (!args.file && !arg.startsWith('-')) {
          args.file = arg;
        } else {
          throw new Error(`Unknown argument: ${arg}`);
        }
    }
  }

  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.help) {
    process.stdout.write(HELP);
    return;
  }

  if (args.version) {
    process.stdout.write(`${pkg.version}\n`);
    return;
  }

  if (!args.file) {
    process.stderr.write('Error: missing <template.yaml> argument.\n');
    process.stdout.write(HELP);
    process.exitCode = 1;
    return;
  }

  const validDirections = new Set(['TD', 'LR', 'RL', 'BT']);
  if (!validDirections.has(args.direction)) {
    process.stderr.write(`Error: --direction must be one of TD, LR, RL, BT (got "${args.direction}").\n`);
    process.exitCode = 1;
    return;
  }

  const mermaid = generateMermaid(args.file, { direction: args.direction });

  if (args.output) {
    const ext = path.extname(args.output).toLowerCase();
    const wrapInFence = !args.raw && ext !== '.mmd' && ext !== '.mermaid';
    const content = wrapInFence ? `\`\`\`mermaid\n${mermaid}\n\`\`\`\n` : `${mermaid}\n`;
    fs.writeFileSync(args.output, content);
    process.stderr.write(`Wrote ${args.output}\n`);
    return;
  }

  if (args.raw) {
    process.stdout.write(`${mermaid}\n`);
  } else {
    process.stdout.write(`\`\`\`mermaid\n${mermaid}\n\`\`\`\n`);
  }
}

try {
  main();
} catch (err) {
  process.stderr.write(`Error: ${err.message}\n`);
  process.exitCode = 1;
}
