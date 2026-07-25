'use strict';

const yaml = require('js-yaml');

/**
 * CloudFormation/SAM templates use short-form YAML tags (!Ref, !GetAtt, !Sub, ...)
 * that plain js-yaml doesn't understand. This builds a custom schema that resolves
 * each short tag to the same object shape as its long-form `Fn::*` / `Ref` equivalent,
 * so the rest of the codebase only ever has to deal with one representation.
 */

function scalarType(tagName, fnName, transform) {
  return new yaml.Type(`!${tagName}`, {
    kind: 'scalar',
    construct(data) {
      const value = transform ? transform(data) : data;
      return fnName === 'Ref' ? { Ref: value } : { [`Fn::${fnName}`]: value };
    },
  });
}

function sequenceType(tagName, fnName) {
  return new yaml.Type(`!${tagName}`, {
    kind: 'sequence',
    construct(data) {
      return { [`Fn::${fnName}`]: data };
    },
  });
}

function mappingType(tagName, fnName) {
  return new yaml.Type(`!${tagName}`, {
    kind: 'mapping',
    construct(data) {
      return { [`Fn::${fnName}`]: data };
    },
  });
}

const types = [
  scalarType('Ref', 'Ref'),
  scalarType('GetAtt', 'GetAtt', (data) => data.split('.')),
  sequenceType('GetAtt', 'GetAtt'),
  scalarType('Sub', 'Sub'),
  sequenceType('Sub', 'Sub'),
  sequenceType('Join', 'Join'),
  sequenceType('Select', 'Select'),
  sequenceType('Split', 'Split'),
  sequenceType('FindInMap', 'FindInMap'),
  scalarType('ImportValue', 'ImportValue'),
  mappingType('ImportValue', 'ImportValue'),
  scalarType('Base64', 'Base64'),
  mappingType('Base64', 'Base64'),
  sequenceType('Cidr', 'Cidr'),
  sequenceType('If', 'If'),
  sequenceType('Not', 'Not'),
  sequenceType('Equals', 'Equals'),
  sequenceType('And', 'And'),
  sequenceType('Or', 'Or'),
  scalarType('Condition', 'Condition'),
  scalarType('GetAZs', 'GetAZs'),
  sequenceType('Transform', 'Transform'),
];

const CFN_SCHEMA = yaml.DEFAULT_SCHEMA.extend(types);

module.exports = { CFN_SCHEMA };
