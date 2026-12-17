/**
 * Writes docs/database-reference.md from the Mongoose models: every collection with its
 * fields (type, required, enum, reference) and its indexes. Run after changing a model:
 *
 *   npm run docs:db -w server
 *
 * The hand-written overview of how the collections relate is docs/database-design.md.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { loadModels } from '../src/config/models.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const outFile = path.resolve(here, '../../docs/database-reference.md');

function typeOf(schemaType) {
  if (schemaType.instance === 'Array') {
    const inner = schemaType.caster ?? schemaType.embeddedSchemaType;
    if (schemaType.schema) return 'array of objects';
    return `array of ${inner ? typeOf(inner) : 'mixed'}`;
  }
  if (schemaType.schema) return 'object';
  if (schemaType.instance === 'ObjectId') return 'ObjectId';
  return schemaType.instance ?? 'Mixed';
}

function describe(schemaType) {
  const o = schemaType.options ?? {};
  const inner = schemaType.caster?.options ?? {};
  const notes = [];
  const ref = o.ref ?? inner.ref;
  if (ref) notes.push(`→ ${typeof ref === 'function' ? 'dynamic' : ref}`);
  const values = schemaType.enumValues?.length ? schemaType.enumValues : inner.enum;
  if (Array.isArray(values) && values.length) {
    notes.push(values.length > 12 ? `one of ${values.length} values` : values.map((v) => `\`${v}\``).join(', '));
  }
  if (o.select === false) notes.push('hidden by default');
  if (o.immutable) notes.push('immutable');
  return notes.join('; ');
}

function fieldRows(schema, prefix = '') {
  const rows = [];
  schema.eachPath((name, schemaType) => {
    if (name === '__v' || name === '_id') return;
    const full = prefix + name;
    rows.push([full, typeOf(schemaType), schemaType.isRequired ? 'yes' : '', describe(schemaType)]);
    if (schemaType.schema) rows.push(...fieldRows(schemaType.schema, `${full}${schemaType.instance === 'Array' ? '[]' : ''}.`));
  });
  return rows;
}

function indexText([fields, options]) {
  const keys = Object.entries(fields)
    .map(([k, v]) => (v === 1 ? k : `${k} (${v === -1 ? 'desc' : v})`))
    .join(', ');
  const flags = [];
  if (options.unique) flags.push('unique');
  if (options.sparse) flags.push('sparse');
  if (options.partialFilterExpression) flags.push(`partial: \`${JSON.stringify(options.partialFilterExpression)}\``);
  if (options.expireAfterSeconds !== undefined) flags.push(`expires after ${options.expireAfterSeconds}s`);
  return flags.length ? `${keys} — ${flags.join(', ')}` : keys;
}

const escape = (s) => String(s).replace(/\|/g, '\\|');

await loadModels();
const names = Object.keys(mongoose.models).sort();
const out = [
  '# Database reference',
  '',
  'Generated from the Mongoose models by `npm run docs:db -w server`. Do not edit by hand: change',
  'the model and run the script again. For how the collections fit together, see',
  '[database-design.md](database-design.md).',
  '',
  `${names.length} collections. Every collection also has \`_id\`; most have \`createdAt\` and \`updatedAt\`.`,
  '',
];
for (const name of names) {
  const model = mongoose.models[name];
  out.push(`## ${name} (\`${model.collection.collectionName}\`)`, '');
  out.push('| Field | Type | Required | Notes |', '|---|---|---|---|');
  for (const row of fieldRows(model.schema)) out.push(`| ${row.map(escape).join(' | ')} |`);
  out.push('');
  const indexes = model.schema.indexes();
  if (indexes.length) {
    out.push('Indexes:', '');
    for (const index of indexes) out.push(`- ${escape(indexText(index))}`);
    out.push('');
  }
}
await fs.writeFile(outFile, out.join('\n'));
console.log(`Wrote ${path.relative(process.cwd(), outFile)} (${names.length} collections).`);
