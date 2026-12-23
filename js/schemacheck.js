/* A small JSON Schema checker for this repository's data files (no dependencies). Used in the browser by owner
 * mode, which checks every file against its schema before committing it, and by the tests (tests/lib/schema.js).
 * Supports the subset the schemas in schemas/ use: type, enum, const, pattern, minLength, maxLength,
 * minimum, maximum, required, properties, additionalProperties, items, minItems, maxItems, $ref (#/$defs/...), anyOf. */
(function (root) {
  'use strict';
  function typeOf(v) {
    if (v === null) return 'null';
    if (Array.isArray(v)) return 'array';
    if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : 'number';
    return typeof v;
  }
  function matchesType(v, t) {
    const actual = typeOf(v);
    return actual === t || (t === 'number' && actual === 'integer');
  }

  function validate(schema, value, root = schema, path = '$', errors = []) {
    if (schema === true || schema === undefined) return errors;
    if (schema === false) { errors.push(`${path}: not allowed`); return errors; }
    if (schema.$ref) {
      const ref = schema.$ref.replace(/^#\//, '').split('/').reduce((o, k) => o && o[k], root);
      if (!ref) { errors.push(`${path}: unknown $ref ${schema.$ref}`); return errors; }
      return validate(ref, value, root, path, errors);
    }
    if (schema.anyOf) {
      const ok = schema.anyOf.some(s => validate(s, value, root, path, []).length === 0);
      if (!ok) errors.push(`${path}: does not match any allowed form`);
      return errors;
    }
    if (schema.type) {
      const types = Array.isArray(schema.type) ? schema.type : [schema.type];
      if (!types.some(t => matchesType(value, t))) { errors.push(`${path}: expected ${types.join(' or ')}, got ${typeOf(value)}`); return errors; }
    }
    if (schema.const !== undefined && value !== schema.const) errors.push(`${path}: must be ${JSON.stringify(schema.const)}`);
    if (schema.enum && !schema.enum.includes(value)) errors.push(`${path}: ${JSON.stringify(value)} is not one of ${schema.enum.join(', ')}`);
    if (typeof value === 'string') {
      if (schema.pattern && !new RegExp(schema.pattern, 'u').test(value)) errors.push(`${path}: ${JSON.stringify(value.slice(0, 60))} does not match ${schema.pattern}`);
      if (schema.minLength != null && value.length < schema.minLength) errors.push(`${path}: shorter than ${schema.minLength}`);
      if (schema.maxLength != null && value.length > schema.maxLength) errors.push(`${path}: longer than ${schema.maxLength}`);
    }
    if (typeof value === 'number') {
      if (schema.minimum != null && value < schema.minimum) errors.push(`${path}: below ${schema.minimum}`);
      if (schema.maximum != null && value > schema.maximum) errors.push(`${path}: above ${schema.maximum}`);
    }
    if (Array.isArray(value)) {
      if (schema.minItems != null && value.length < schema.minItems) errors.push(`${path}: fewer than ${schema.minItems} items`);
      if (schema.maxItems != null && value.length > schema.maxItems) errors.push(`${path}: more than ${schema.maxItems} items`);
      if (schema.items) value.forEach((v, i) => validate(schema.items, v, root, `${path}[${i}]`, errors));
    }
    if (typeOf(value) === 'object') {
      for (const k of schema.required || []) if (!(k in value)) errors.push(`${path}: missing "${k}"`);
      const props = schema.properties || {};
      for (const [k, v] of Object.entries(value)) {
        if (props[k]) validate(props[k], v, root, `${path}.${k}`, errors);
        else if (schema.additionalProperties === false) errors.push(`${path}: unexpected property "${k}"`);
        else if (typeof schema.additionalProperties === 'object') validate(schema.additionalProperties, v, root, `${path}.${k}`, errors);
      }
    }
    return errors;
  }

  const api = { validate };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SchemaCheck = api;
})(typeof window !== 'undefined' ? window : globalThis);
