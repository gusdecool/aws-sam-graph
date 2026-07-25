'use strict';

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const { CFN_SCHEMA } = require('./cfnTags');

/**
 * Loads a SAM/CloudFormation template (YAML or JSON) from disk and returns
 * its parsed object form, with short-form intrinsic tags normalized to
 * long-form `{ Ref: ... }` / `{ "Fn::*": ... }` shapes.
 */
function parseTemplate(filePath) {
  const absolute = path.resolve(filePath);
  if (!fs.existsSync(absolute)) {
    throw new Error(`Template file not found: ${filePath}`);
  }

  const raw = fs.readFileSync(absolute, 'utf8');
  const ext = path.extname(absolute).toLowerCase();

  let template;
  if (ext === '.json') {
    template = JSON.parse(raw);
  } else {
    template = yaml.load(raw, { schema: CFN_SCHEMA });
  }

  if (!template || typeof template !== 'object') {
    throw new Error(`Could not parse a valid template from: ${filePath}`);
  }

  if (!template.Resources || typeof template.Resources !== 'object') {
    throw new Error(`Template has no top-level "Resources" section: ${filePath}`);
  }

  return template;
}

module.exports = { parseTemplate };
