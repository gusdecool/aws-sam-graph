'use strict';

const SUB_TOKEN = /\$\{([^}!]+)\}/g;

/**
 * Deeply walks a CloudFormation property value (already normalized so that
 * short-form YAML tags look like `{ Ref: ... }` / `{ "Fn::*": ... }`) and
 * collects every logical resource ID it references, via `Ref`, `Fn::GetAtt`,
 * or `${LogicalId}` / `${LogicalId.Attr}` tokens inside `Fn::Sub`.
 *
 * Only IDs present in `resourceIds` are returned — this filters out
 * Parameters, pseudo params (AWS::Region, ...), and Fn::Sub template
 * variables that don't refer to a resource.
 */
function extractRefs(value, resourceIds, found = new Set()) {
  if (value === null || value === undefined) return found;

  if (Array.isArray(value)) {
    for (const item of value) extractRefs(item, resourceIds, found);
    return found;
  }

  if (typeof value !== 'object') return found;

  if (typeof value.Ref === 'string') {
    if (resourceIds.has(value.Ref)) found.add(value.Ref);
  }

  const getAtt = value['Fn::GetAtt'];
  if (getAtt !== undefined) {
    const id = Array.isArray(getAtt) ? getAtt[0] : String(getAtt).split('.')[0];
    if (typeof id === 'string' && resourceIds.has(id)) found.add(id);
  }

  const sub = value['Fn::Sub'];
  if (sub !== undefined) {
    const template = Array.isArray(sub) ? sub[0] : sub;
    if (typeof template === 'string') {
      for (const match of template.matchAll(SUB_TOKEN)) {
        const id = match[1].split('.')[0].trim();
        if (resourceIds.has(id)) found.add(id);
      }
    }
    if (Array.isArray(sub) && sub[1]) {
      extractRefs(sub[1], resourceIds, found);
    }
  }

  for (const [key, val] of Object.entries(value)) {
    if (key === 'Ref' || key === 'Fn::GetAtt' || key === 'Fn::Sub') continue;
    extractRefs(val, resourceIds, found);
  }

  return found;
}

module.exports = { extractRefs };
