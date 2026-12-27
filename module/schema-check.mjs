// Check archive layers against the published UVTT v2 schemas. Schema results
// are advisory: an upstream document defect must warn, never block an import.
import { validate } from './schema.mjs';
import { SCHEMA_SNAPSHOTS } from './schema-data.mjs';

export const SNAPSHOTS = SCHEMA_SNAPSHOTS.map(({ id, label, version, ref, commit, source }) => ({
  id,
  label,
  version,
  ref,
  commit,
  source,
}));

const MAX_ERRORS = 3;

// The published master manifest schema is an entities schema: it declares the
// entities $id and entities properties. Either mismatch makes it unusable for a layer.
const ANCHORS = { manifest: 'map_catalog', geometry: 'geometry', entities: 'lights' };

/** Why a schema cannot judge a layer, or null when it can. */
export function layerProblem(layer, schema) {
  const declared = /\/schemas\/[^/]+\/([a-z0-9_-]+)\.schema\.json$/i.exec(schema.$id ?? '')?.[1];
  if (declared && declared.toLowerCase() !== layer) return `declares ${declared.toLowerCase()}.schema.json`;
  const anchor = ANCHORS[layer];
  if (anchor && !(schema.properties && Object.hasOwn(schema.properties, anchor))) return `does not define ${anchor}`;
  return null;
}

const base = (snap) => ({ snapshot: snap.id, version: snap.version, label: snap.label });

/** Validate one document against one layer of every published snapshot. */
export function checkLayer(layer, document) {
  const results = SCHEMA_SNAPSHOTS.map((snap) => {
    const schema = snap.schemas?.[layer];
    if (!schema) return { ...base(snap), status: 'missing', errors: [] };
    const wrong = layerProblem(layer, schema);
    if (wrong) return { ...base(snap), status: 'unusable', reason: wrong, errors: [] };
    try {
      const errors = validate(schema, document);
      return { ...base(snap), status: errors.length ? 'invalid' : 'valid', errors };
    } catch (error) {
      return { ...base(snap), status: 'error', reason: error.message, errors: [] };
    }
  });
  return {
    layer,
    passed: results.filter((result) => result.status === 'valid').map((result) => result.snapshot),
    results,
  };
}

const showError = ({ path, message }) => (path ? `${path}: ${message}` : message);

function summary(result) {
  if (result.status !== 'invalid') {
    if (result.status === 'unusable') return `schema unusable, ${result.reason}`;
    if (result.status === 'missing') return 'no schema published';
    return `validator error, ${result.reason}`;
  }
  const shown = result.errors.slice(0, MAX_ERRORS).map(showError).join('; ');
  const rest = result.errors.length - MAX_ERRORS;
  return rest > 0 ? `${shown} (+${rest} more)` : shown;
}

/**
 * Add one warning when no usable snapshot accepts the document, or name the only one that does.
 * Unusable or missing schemas cannot judge a document, so they only appear in the result.
 */
export function schemaWarnings(file, check, warnings) {
  const usable = check.results.filter((result) => result.status !== 'unusable' && result.status !== 'missing');
  const accepted = usable.filter((result) => result.status === 'valid').map((result) => result.label);
  const failing = usable.filter((result) => result.status !== 'valid');
  if (!failing.length) return;
  const details = failing.map((result) => `${result.label}: ${summary(result)}`).join('; ');
  if (accepted.length) warnings.push(`UVTT schema ${file}: accepted by ${accepted.join(', ')} only; ${details}.`);
  else warnings.push(`UVTT schema ${file}: no published version accepts it (${details}).`);
}
