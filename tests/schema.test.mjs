import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validate, KEYWORDS } from '../module/schema.mjs';
import { checkLayer, layerProblem, schemaWarnings, SNAPSHOTS } from '../module/schema-check.mjs';
import { SCHEMA_SNAPSHOTS } from '../module/schema-data.mjs';
import { renderSchemaData } from '../tools/build-schema-data.mjs';

const fixture = (path) => JSON.parse(readFileSync(new URL(`./fixtures/${path}`, import.meta.url), 'utf8'));
const layerResult = (check, snapshot) => check.results.find((entry) => entry.snapshot === snapshot);

test('validates the draft-07 keywords used by the published schemas', () => {
  const schema = {
    $schema: 'http://json-schema.org/draft-07/schema#',
    type: 'object',
    required: ['id', 'kind', 'items'],
    additionalProperties: false,
    properties: {
      id: { type: 'integer', minimum: 1, maximum: 3 },
      kind: { const: 'map' },
      mode: { enum: ['on', 'off'] },
      label: { type: ['string', 'null'], pattern: '^x+$' },
      items: { type: 'array', minItems: 1, maxItems: 2, items: { $ref: '#/definitions/item' } },
    },
    definitions: { item: { type: 'object', required: ['x'], properties: { x: { type: 'number' } } } },
  };
  const valid = { id: 2, kind: 'map', mode: 'on', label: 'xxx', items: [{ x: 1.5 }] };
  assert.deepEqual(validate(schema, valid), []);

  const errors = validate(schema, {
    id: 0,
    kind: 'other',
    mode: 'maybe',
    label: 'abc',
    extra: true,
    items: [{}, { x: 'no' }, { x: 1 }],
  });
  assert.deepEqual(
    errors.map((error) => [error.path, error.keyword, error.message]),
    [
      ['id', 'minimum', '0 is less than the minimum of 1'],
      ['kind', 'const', "'map' was expected"],
      ['mode', 'enum', "'maybe' is not one of ['on', 'off']"],
      ['label', 'pattern', "'abc' does not match '^x+$'"],
      ['items', 'maxItems', 'Array of 3 items is longer than maxItems 2'],
      ['items.0', 'required', "'x' is a required property"],
      ['items.1.x', 'type', "'no' is not of type 'number'"],
      ['', 'additionalProperties', "Additional properties are not allowed ('extra' was unexpected)"],
    ],
  );
  assert.deepEqual(
    validate(schema, {}).map((error) => error.message),
    ["'id' is a required property", "'kind' is a required property", "'items' is a required property"],
  );
  assert.equal(
    validate(schema, { ...valid, id: 9 })[0].message,
    '9 is greater than the maximum of 3',
  );
  assert.equal(
    validate(schema, { ...valid, label: 5 })[0].message,
    "5 is not of type 'string', 'null'",
  );
  assert.equal(
    validate(schema, { ...valid, items: [] })[0].message,
    'Array of 0 items is shorter than minItems 1',
  );
});

test('refuses keywords and references it cannot enforce', () => {
  assert.throws(() => validate({ type: 'object', anyOf: [] }, {}), /Unsupported JSON Schema keyword anyOf/);
  assert.throws(() => validate({ type: 'array', items: [{ type: 'string' }] }, ['a']), /items/);
  assert.throws(() => validate({ $ref: '#/definitions/missing' }, {}), /Unresolved \$ref/);
  const circular = { $ref: '#/definitions/self', definitions: {} };
  circular.definitions.self = { $ref: '#/definitions/self' };
  assert.throws(() => validate(circular, {}), /Circular \$ref/);
});

test('every keyword in the published schemas is implemented', () => {
  const keywords = new Set();
  const walk = (node) => {
    for (const [key, value] of Object.entries(node)) {
      keywords.add(key);
      if (key === 'properties' || key === 'definitions') Object.values(value).forEach(walk);
      else if (key === 'items' || (key === 'additionalProperties' && typeof value === 'object')) walk(value);
    }
  };
  SCHEMA_SNAPSHOTS.forEach((snapshot) => Object.values(snapshot.schemas).forEach(walk));
  assert.deepEqual([...keywords].filter((key) => !KEYWORDS.has(key)), []);
  for (const key of ['$ref', 'additionalProperties', 'const', 'definitions', 'items', 'pattern', 'required'])
    assert.ok(keywords.has(key), key);
});

test('only schemas that define their own layer can judge it', () => {
  for (const snapshot of SCHEMA_SNAPSHOTS) {
    for (const [layer, schema] of Object.entries(snapshot.schemas)) {
      const expected = snapshot.id === 'master' && layer === 'manifest' ? 'declares entities.schema.json' : null;
      assert.equal(layerProblem(layer, schema), expected, `${snapshot.id} ${layer}`);
    }
  }
  const entities = SCHEMA_SNAPSHOTS.find((snapshot) => snapshot.id === 'master').schemas.entities;
  assert.equal(layerProblem('manifest', entities), 'does not define map_catalog');
  assert.equal(layerProblem('geometry', { properties: { walls: {} } }), 'does not define geometry');
});

test('module schema data is generated from the copied upstream snapshots', () => {
  const bundled = readFileSync(new URL('../module/schema-data.mjs', import.meta.url), 'utf8');
  assert.equal(bundled, renderSchemaData());
  assert.deepEqual(
    SNAPSHOTS.map(({ id, version, ref }) => [id, version, ref]),
    [
      ['v2.0.0', '2.0.0', 'v2.0.0'],
      ['master', '2.0.0-rc2', 'master'],
    ],
  );
  for (const snapshot of SNAPSHOTS) assert.match(snapshot.commit, /^[0-9a-f]{40}$/);
});

test('untouched v2.0.0 samples pass the v2.0.0 schemas', () => {
  for (const layer of ['manifest', 'geometry', 'entities']) {
    const check = checkLayer(layer, fixture(`upstream/v2.0.0/sample-${layer}.json`));
    assert.equal(layerResult(check, 'v2.0.0').status, 'valid', layer);
    assert.ok(check.passed.includes('v2.0.0'), layer);
  }
});

// Master's manifest schema is a copy of the entities schema, so the manifest layer
// has no usable master document; the table covers the other layers there.
const layerCases = [
  [
    'manifest',
    'v2.0.0',
    'upstream/v2.0.0/sample-manifest.json',
    'upstream/master/sample-manifest.json',
    "extensions.environment: 'version' is a required property",
  ],
  [
    'geometry',
    'v2.0.0',
    'upstream/v2.0.0/sample-geometry.json',
    'demo/willowcross-cellar-geometry.json',
    "geometry.portals.0: 'line' is a required property",
  ],
  [
    'geometry',
    'master',
    'demo/willowcross-cellar-geometry.json',
    'upstream/master/sample-geometry.json',
    "geometry.portals.0: 'path' is a required property",
  ],
  [
    'entities',
    'v2.0.0',
    'upstream/v2.0.0/sample-entities.json',
    'demo/ravine-entities.json',
    "landing_zones.0: 'heading_degrees' is a required property",
  ],
  [
    'entities',
    'master',
    'upstream/master/sample-entities.json',
    'demo/ravine-entities.json',
    "landing_zones.0: 'heading_degrees' is a required property",
  ],
];

test('one valid and one invalid document per layer per usable snapshot', () => {
  for (const [layer, snapshot, validFile, invalidFile, expected] of layerCases) {
    const valid = checkLayer(layer, fixture(validFile));
    assert.equal(layerResult(valid, snapshot).status, 'valid', `${layer} ${snapshot} ${validFile}`);
    assert.ok(valid.passed.includes(snapshot), `${layer} ${snapshot} ${validFile}`);

    const invalid = checkLayer(layer, fixture(invalidFile));
    assert.equal(layerResult(invalid, snapshot).status, 'invalid', `${layer} ${snapshot} ${invalidFile}`);
    assert.ok(!invalid.passed.includes(snapshot), `${layer} ${snapshot} ${invalidFile}`);
    assert.ok(
      layerResult(invalid, snapshot).errors.some((e) => `${e.path}: ${e.message}` === expected),
      `${layer} ${snapshot} ${invalidFile}: ${expected}`,
    );
  }
});

test('untouched master geometry sample fails the master schema with its exact field errors', () => {
  const geometry = checkLayer('geometry', fixture('upstream/master/sample-geometry.json'));
  assert.deepEqual(geometry.passed, ['v2.0.0']);
  assert.deepEqual(layerResult(geometry, 'master').errors, [
    { path: 'geometry.portals.0', keyword: 'required', message: "'path' is a required property" },
    {
      path: 'geometry.portals.0',
      keyword: 'additionalProperties',
      message: "Additional properties are not allowed ('line' was unexpected)",
    },
  ]);
  assert.deepEqual(checkLayer('entities', fixture('upstream/master/sample-entities.json')).passed, [
    'v2.0.0',
    'master',
  ]);
});

test('the master manifest schema is skipped as an upstream defect, not enforced', () => {
  for (const file of ['upstream/v2.0.0/sample-manifest.json', 'upstream/master/sample-manifest.json']) {
    const check = checkLayer('manifest', fixture(file));
    assert.notEqual(layerResult(check, 'v2.0.0').status, 'unusable', file);
    assert.deepEqual(layerResult(check, 'master'), {
      snapshot: 'master',
      version: '2.0.0-rc2',
      label: '2.0.0-rc2',
      status: 'unusable',
      reason: 'declares entities.schema.json',
      errors: [],
    });
  }
  assert.deepEqual(checkLayer('manifest', fixture('upstream/v2.0.0/sample-manifest.json')).passed, ['v2.0.0']);
  assert.deepEqual(checkLayer('manifest', fixture('upstream/master/sample-manifest.json')).passed, []);
});

test('warnings name the accepting snapshot or the exact upstream errors', () => {
  const lines = (check, file = 'doc.json') => {
    const warnings = [];
    schemaWarnings(file, check, warnings);
    return warnings;
  };
  assert.deepEqual(lines(checkLayer('manifest', fixture('upstream/v2.0.0/sample-manifest.json'))), []);
  assert.deepEqual(lines(checkLayer('entities', fixture('upstream/v2.0.0/sample-entities.json'))), []);
  assert.deepEqual(lines(checkLayer('manifest', fixture('upstream/master/sample-manifest.json')), 'manifest.json'), [
    "UVTT schema manifest.json: no published version accepts it (v2.0.0: extensions.environment: 'version' is a required property).",
  ]);
  assert.deepEqual(
    lines(checkLayer('geometry', fixture('upstream/master/sample-geometry.json')), 'maps/tavern/geometry.json'),
    [
      "UVTT schema maps/tavern/geometry.json: accepted by v2.0.0 only; 2.0.0-rc2: geometry.portals.0: 'path' is a required property; geometry.portals.0: Additional properties are not allowed ('line' was unexpected).",
    ],
  );
  assert.deepEqual(lines(checkLayer('entities', fixture('demo/ravine-entities.json')), 'entities.json'), [
    "UVTT schema entities.json: no published version accepts it (v2.0.0: landing_zones.0: 'heading_degrees' is a required property; 2.0.0-rc2: landing_zones.0: 'heading_degrees' is a required property).",
  ]);
});
