/**
 * What the parse functions of each entry point are made of: one per BRO type, and
 * `parse` for a document of any of them. Each reads with bedrock-parsers' object
 * schema of its BRO type, through {@link parseEntry}, with the XML adapter of its
 * entry point (`browser.ts` or `xmldom.ts`).
 *
 * Each entry exports each function on its own, so a bundler keeps only the schemas
 * of the functions you import; `parse` needs all five.
 */

import {
  parseEntry,
  type DataOf,
  type SelectOptions,
  type SelectedOf,
} from "./object-schema/entry.js";
import type { ObjectOf, ObjectSchema } from "./object-schema/schema.js";
import type { Mask } from "./object-schema/select.js";
import { detectSchema, documentNamespace as namespaceOf } from "./object-schema/version.js";
import { CPT_SCHEMA } from "./object-schema/generated/cpt.js";
import { GMW_SCHEMA } from "./object-schema/generated/gmw.js";
import { BHRGT_SCHEMA } from "./object-schema/generated/bhrgt.js";
import { BHRG_SCHEMA } from "./object-schema/generated/bhrg.js";
import { GLD_SCHEMA } from "./object-schema/generated/gld.js";
import type { BROData, BROType, XMLAdapter } from "./types/index.js";
import { BROParseError } from "./types/index.js";

/** The object schema of every BRO type the library reads. */
export const SCHEMAS = [CPT_SCHEMA, BHRGT_SCHEMA, BHRG_SCHEMA, GMW_SCHEMA, GLD_SCHEMA] as const;

function version(schema: ObjectSchema): { namespace: string; release: string } {
  return { namespace: schema.namespace, release: schema.release };
}

/** The version of each BRO type's schema that the library reads, from its object schema. */
export const SUPPORTED_VERSIONS: Record<BROType, { namespace: string; release: string }> = {
  CPT: /*#__PURE__*/ version(CPT_SCHEMA),
  "BHR-GT": /*#__PURE__*/ version(BHRGT_SCHEMA),
  "BHR-G": /*#__PURE__*/ version(BHRG_SCHEMA),
  GMW: /*#__PURE__*/ version(GMW_SCHEMA),
  GLD: /*#__PURE__*/ version(GLD_SCHEMA),
};

/**
 * A parse function of one BRO type: the whole entry, or with `select` only the
 * fields it names. It throws a {@link BROParseError} for a document without a
 * namespace (`MISSING_NAMESPACE`), of another BRO type (`WRONG_BRO_TYPE`), of
 * another major version (`INCOMPATIBLE_VERSION`), or without a value its schema
 * requires (`MISSING_REQUIRED_FIELD`).
 *
 * @example
 * ```typescript
 * const cpt = parseCPT(xmlString, {
 *   select: { broId: true, conePenetrometerSurvey: { trajectory: { finalDepth: true } } },
 * });
 * cpt.conePenetrometerSurvey.trajectory.finalDepth; // number
 * ```
 */
export interface ParseMethod<S extends ObjectSchema> {
  (xmlText: string): DataOf<S>;
  <const M extends Mask<ObjectOf<S>>>(
    xmlText: string,
    options: SelectOptions<ObjectOf<S>, M>,
  ): SelectedOf<S, M>;
}

/** An entry point's adapter, made on first use. */
type Adapter = () => XMLAdapter;

/** The parse function of the BRO type that `schema` reads, with `adapter`. */
export function bind<S extends ObjectSchema>(adapter: Adapter, schema: S): ParseMethod<S> {
  return ((xmlText: string, options?: { select: never }) =>
    options
      ? parseEntry(adapter(), schema, xmlText, options)
      : parseEntry(adapter(), schema, xmlText)) as ParseMethod<S>;
}

/**
 * The function that parses a BRO-XML document of any BRO type the library reads,
 * detecting its BRO type from its namespace, with `adapter`.
 */
export function detecting(adapter: Adapter): (xmlText: string) => BROData {
  return (xmlText) => {
    const doc = adapter().parseXML(xmlText);
    const schema = detectSchema(doc, SCHEMAS);
    if (!schema) {
      const namespace = namespaceOf(doc);
      throw new BROParseError(`Not a document of a BRO type this library reads: ${namespace}`, {
        code: "UNKNOWN_BRO_TYPE",
        namespace,
        hint: `The library reads ${SCHEMAS.map((s) => s.broType).join(", ")}.`,
      });
    }
    return parseEntry(adapter(), schema, doc);
  };
}
