/**
 * Parsing the BRO entry in one BRO-XML document with the object schema of its BRO
 * type: the function behind every parse function in `parser.ts`, which give it
 * this runtime's XML adapter. Tests give it an adapter of their own.
 *
 * With `select`, the schema is pruned to the mask and read by the same rules as a
 * whole entry: a selected field that is required and has no value refuses the
 * document. Only what is left unread on purpose is not warned about.
 */

import type { BROType, EntryData, ParseMeta, XMLAdapter } from "../types/index.js";
import { parse, type SchemaNode } from "./reader.js";
import type { ObjectOf, ObjectSchema } from "./schema.js";
import type { Exact, Mask, Selected } from "./select.js";
import { detectAndValidateVersion } from "./version.js";

/** Options of a `parse*` method. */
export interface SelectOptions<T, M> {
  /**
   * Read only the fields this mask selects, in the shape of the type: `true` takes
   * a field whole, an object some of its fields (of each item, for an array).
   */
  select: M & Exact<T, M>;
}

/** What a `parse*` method returns for a selection: the selected fields, plus `broType` and `meta`. */
export type SelectedData<K extends BROType, T, M> = Selected<T, M> & {
  broType: K;
  meta: ParseMeta;
};

/** The parsed entry of the BRO type that schema `S` reads. */
export type DataOf<S> = S extends ObjectSchema<infer K, infer T> ? EntryData<K, T> : never;

/** The parsed selection of the BRO type that schema `S` reads. */
export type SelectedOf<S, M> =
  S extends ObjectSchema<infer K, infer T> ? SelectedData<K, T, M> : never;

type MaskNode = true | { readonly [field: string]: MaskNode };

function properties(node: SchemaNode): Record<string, SchemaNode> | undefined {
  return node["properties"] as Record<string, SchemaNode> | undefined;
}

/** The schema node, with only the fields the mask selects. */
function prune(node: SchemaNode, mask: MaskNode, path: string): SchemaNode {
  if (mask === true) {
    return node;
  }
  if (node["bedrock:decoder"]) {
    // A CSV block is read whole; its columns are picked from the rows afterwards.
    return node;
  }
  const items = node["items"] as SchemaNode | undefined;
  if (items && !node["bedrock:decode"]) {
    return { ...node, items: prune(items, mask, path) };
  }
  const fields = properties(node);
  if (!fields || node["bedrock:decode"]) {
    throw new Error(`select: ${path || "the entry"} is read whole; select it with true`);
  }
  const kept: Record<string, SchemaNode> = {};
  for (const [name, inner] of Object.entries(mask)) {
    const field = fields[name];
    if (!field) {
      throw new Error(`select: ${path ? `${path}.` : ""}${name} is not a field`);
    }
    kept[name] = prune(field, inner, path ? `${path}.${name}` : name);
  }
  return { ...node, properties: kept };
}

/** The value with only the fields the mask selects: for the columns of CSV rows. */
function trim(value: unknown, mask: MaskNode): unknown {
  if (mask === true || value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => trim(item, mask));
  }
  const record = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries(mask).map(([name, inner]) => [name, trim(record[name], inner)]),
  );
}

/**
 * Parse the BRO entry in a BRO-XML document of the BRO type that `schema` reads.
 * Every warning, about the version or the content, is in `meta.warnings`; nothing
 * is logged.
 *
 * @throws {BROParseError} for a document the schema does not read, of another
 *   major version, or without a value its schema requires
 */
export function parseEntry<S extends ObjectSchema>(
  adapter: XMLAdapter,
  schema: S,
  xml: string | Document,
): DataOf<S>;
/** Parse only the fields of the BRO entry that `select` names. */
export function parseEntry<S extends ObjectSchema, const M extends Mask<ObjectOf<S>>>(
  adapter: XMLAdapter,
  schema: S,
  xml: string | Document,
  options: SelectOptions<ObjectOf<S>, M>,
): SelectedOf<S, M>;
export function parseEntry(
  adapter: XMLAdapter,
  schema: ObjectSchema,
  xml: string | Document,
  options?: { select: object },
): unknown {
  const doc = typeof xml === "string" ? adapter.parseXML(xml) : xml;
  const version = detectAndValidateVersion(doc, schema);
  const mask = options?.select as MaskNode | undefined;
  const { object, warnings } = mask
    ? parse(adapter, prune(schema.node, mask, ""), doc, false)
    : parse(adapter, schema.node, doc);
  const meta: ParseMeta = {
    schemaVersion: version.version,
    schemaNamespace: version.namespace,
    warnings: [...version.warnings, ...warnings],
  };
  return {
    broType: schema.broType,
    meta,
    ...((mask ? trim(object, mask) : object) as object),
  };
}
