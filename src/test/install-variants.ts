/**
 * Reads the schema of each install variant for the adapter tests (#29):
 * pb_schema.json, and the snapshots of the two retired setup scripts, which
 * list the fields each script declared. Every variant gets PocketBase's
 * built-in `users` collection, and every collection gets `ROW_FIELDS` from
 * storage.ts, whose comment says where each installer's autodates come from.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { INSTALL_VARIANT_SOURCES, ROW_FIELDS, type InstallVariant } from '@/lib/domain/storage';
import { REPO_ROOT } from './source-files';

export interface VariantField {
  readonly name: string;
  readonly type: string;
  /** A select field's values, in declared order. */
  readonly values?: readonly string[];
}

/** Collection name to its fields by name. */
export type VariantSchema = ReadonlyMap<string, ReadonlyMap<string, VariantField>>;

type MutableSchema = Map<string, Map<string, VariantField>>;

function withRowFields(schema: MutableSchema): VariantSchema {
  if (!schema.has('users')) schema.set('users', new Map());
  for (const fields of schema.values()) {
    for (const name of ROW_FIELDS) if (!fields.has(name)) fields.set(name, { name, type: name === 'id' ? 'text' : 'autodate' });
  }
  return schema;
}

interface JsonField {
  readonly name: string;
  readonly type: string;
  readonly values?: readonly string[];
  readonly options?: { readonly values?: readonly string[] };
}

interface JsonCollection {
  readonly name: string;
  readonly schema?: readonly JsonField[];
  readonly fields?: readonly JsonField[];
}

function fromJson(text: string): VariantSchema {
  const schema: MutableSchema = new Map();
  for (const collection of JSON.parse(text) as JsonCollection[]) {
    const fields = new Map<string, VariantField>();
    for (const field of collection.schema ?? collection.fields ?? []) {
      const values = field.values ?? field.options?.values;
      fields.set(field.name, values ? { name: field.name, type: field.type, values } : { name: field.name, type: field.type });
    }
    schema.set(collection.name, fields);
  }
  return withRowFields(schema);
}

/** The schema an install variant creates. */
export function readInstallVariant(variant: InstallVariant): VariantSchema {
  return fromJson(readFileSync(path.join(REPO_ROOT, INSTALL_VARIANT_SOURCES[variant]), 'utf8'));
}
