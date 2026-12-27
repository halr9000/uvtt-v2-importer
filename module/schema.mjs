// JSON Schema draft-07 subset, limited to the keywords the published UVTT v2
// schemas use. Unknown keywords throw instead of silently skipping validation.
export const KEYWORDS = new Set([
  '$schema',
  '$id',
  'title',
  'description',
  'default',
  'format',
  'definitions',
  '$ref',
  'type',
  'properties',
  'required',
  'additionalProperties',
  'items',
  'enum',
  'const',
  'pattern',
  'minimum',
  'maximum',
  'minItems',
  'maxItems',
]);

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const show = (v) => (typeof v === 'string' ? `'${v}'` : JSON.stringify(v));
const patterns = new WeakMap();

function equal(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => equal(v, b[i]));
  }
  if (!isObject(a) || !isObject(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && equal(a[k], b[k]));
}

function matchesType(type, value) {
  switch (type) {
    case 'null':
      return value === null;
    case 'boolean':
      return typeof value === 'boolean';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return Number.isInteger(value);
    case 'string':
      return typeof value === 'string';
    case 'array':
      return Array.isArray(value);
    case 'object':
      return isObject(value);
    default:
      throw new Error(`Unsupported JSON Schema type ${type}`);
  }
}

function resolvePointer(root, ref, stack) {
  if (typeof ref !== 'string' || !ref.startsWith('#/')) throw new Error(`Unsupported $ref ${ref}`);
  if (stack.includes(ref)) throw new Error(`Circular $ref ${ref}`);
  let node = root;
  for (const part of ref.slice(2).split('/')) {
    const key = part.replace(/~1/g, '/').replace(/~0/g, '~');
    if (!isObject(node) || !Object.hasOwn(node, key)) throw new Error(`Unresolved $ref ${ref}`);
    node = node[key];
  }
  return node;
}

function walk(node, value, path, errors, root, refs) {
  if (node === true) return;
  if (node === false) {
    errors.push({ path: path.join('.'), keyword: 'false', message: 'No value is allowed here' });
    return;
  }
  if (!isObject(node)) throw new Error('Invalid JSON Schema node');
  for (const key of Object.keys(node)) {
    if (!KEYWORDS.has(key)) throw new Error(`Unsupported JSON Schema keyword ${key}`);
  }
  const at = path.join('.');
  const fail = (keyword, message) => errors.push({ path: at, keyword, message });

  if ('$ref' in node) {
    walk(resolvePointer(root, node.$ref, refs), value, path, errors, root, [...refs, node.$ref]);
    return;
  }
  if ('type' in node) {
    const types = Array.isArray(node.type) ? node.type : [node.type];
    if (!types.some((type) => matchesType(type, value))) {
      fail('type', `${show(value)} is not of type ${types.map((t) => `'${t}'`).join(', ')}`);
      return;
    }
  }
  if ('const' in node && !equal(node.const, value)) fail('const', `${show(node.const)} was expected`);
  if ('enum' in node && !node.enum.some((v) => equal(v, value)))
    fail('enum', `${show(value)} is not one of [${node.enum.map(show).join(', ')}]`);

  if (typeof value === 'string' && 'pattern' in node) {
    let pattern = patterns.get(node);
    if (!pattern) patterns.set(node, (pattern = new RegExp(node.pattern, 'u')));
    if (!pattern.test(value)) fail('pattern', `${show(value)} does not match ${show(node.pattern)}`);
  }
  if (typeof value === 'number') {
    if ('minimum' in node && value < node.minimum)
      fail('minimum', `${value} is less than the minimum of ${node.minimum}`);
    if ('maximum' in node && value > node.maximum)
      fail('maximum', `${value} is greater than the maximum of ${node.maximum}`);
  }
  if (Array.isArray(value)) {
    if ('minItems' in node && value.length < node.minItems)
      fail('minItems', `Array of ${value.length} items is shorter than minItems ${node.minItems}`);
    if ('maxItems' in node && value.length > node.maxItems)
      fail('maxItems', `Array of ${value.length} items is longer than maxItems ${node.maxItems}`);
    if ('items' in node && isObject(node.items)) {
      for (let i = 0; i < value.length; i++) walk(node.items, value[i], [...path, i], errors, root, refs);
    } else if ('items' in node && node.items !== true) {
      throw new Error('Unsupported JSON Schema items');
    }
  }
  if (isObject(value)) {
    for (const key of node.required ?? []) {
      if (!Object.hasOwn(value, key)) fail('required', `'${key}' is a required property`);
    }
    const properties = isObject(node.properties) ? node.properties : {};
    const extras = [];
    for (const key of Object.keys(value)) {
      const child = Object.hasOwn(properties, key) ? properties[key] : undefined;
      if (child !== undefined) walk(child, value[key], [...path, key], errors, root, refs);
      else if (node.additionalProperties === false) extras.push(key);
      else if (isObject(node.additionalProperties))
        walk(node.additionalProperties, value[key], [...path, key], errors, root, refs);
    }
    if (extras.length) {
      const names = extras.sort().map((key) => `'${key}'`);
      fail(
        'additionalProperties',
        `Additional properties are not allowed (${names.join(', ')} ${names.length === 1 ? 'was' : 'were'} unexpected)`,
      );
    }
  }
}

/** Validate a JSON-compatible value against a draft-07 schema. Return every error found. */
export function validate(schema, value) {
  const errors = [];
  walk(schema, value, [], errors, schema, []);
  return errors;
}
