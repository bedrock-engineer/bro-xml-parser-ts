/**
 * Type definitions for BRO/XML parser
 */

// The parsed types are the interfaces generated from the object schemas
// (`import type` only: erased at runtime).
import type { CPTObject } from "../object-schema/generated/cpt.js";
import type { GMWObject } from "../object-schema/generated/gmw.js";
import type { BHRGTObject } from "../object-schema/generated/bhrgt.js";
import type { BHRGObject } from "../object-schema/generated/bhrg.js";
import type { GLDObject } from "../object-schema/generated/gld.js";

/** About the parsed document: its schema version, and what was warned about. */
export interface ParseMeta {
  /** The version in the document's namespace, such as `1.1`, or a bare major such as `3`. */
  schemaVersion: string;

  /** The namespace of the document. */
  schemaNamespace: string;

  /**
   * What the reader warns about, each with where in the document it is: a value
   * it could not read (which is then `null`), an element or text the schema does
   * not read, and a document of another minor version than the schema's.
   */
  warnings: Array<string>;
}

/**
 * XML adapter interface for cross-runtime compatibility
 */
export interface XMLAdapter {
  /** @throws {BROParseError} `MALFORMED_XML` for text that is not well-formed XML */
  parseXML(xmlText: string): Document;
  evaluateXPath(
    doc: Document | Node,
    query: string,
    namespaceResolver: (prefix: string | null) => string | null,
  ): Node | null;
  evaluateXPathAll(
    doc: Document | Node,
    query: string,
    namespaceResolver: (prefix: string | null) => string | null,
  ): Array<Node>;
}

/**
 * A parsed BRO entry of type `K`: the object its schema reads (`T`), plus
 * `broType` and `meta` (parse metadata).
 */
export type EntryData<K extends BROType, T> = { broType: K; meta: ParseMeta } & T;

/** A parsed CPT. {@link CPTObject} is generated from bedrock-parsers' CPT object schema. */
export type CPTData = EntryData<"CPT", CPTObject>;

/**
 * A parsed BHR-GT (geotechnical borehole): the borehole, its sample description and
 * its laboratory analysis. {@link BHRGTObject} is generated from its object schema.
 */
export type BHRGTData = EntryData<"BHR-GT", BHRGTObject>;

/** The BRO registration history; the `brocom:*` block is the same in every registration type. */
export type RegistrationHistory = BHRGTObject["registrationHistory"];

/** A parsed BHR-G (geological borehole). {@link BHRGObject} is generated from its object schema. */
export type BHRGData = EntryData<"BHR-G", BHRGObject>;

/**
 * A parsed GMW (groundwater monitoring well). {@link GMWObject} is generated from its
 * object schema.
 */
export type GMWData = EntryData<"GMW", GMWObject>;

/**
 * A parsed GLD (groundwater level research). {@link GLDObject} is generated from its
 * object schema.
 */
export type GLDData = EntryData<"GLD", GLDObject>;

/** The BRO types the library reads. */
export type BROType = "CPT" | "BHR-GT" | "BHR-G" | "GMW" | "GLD";

/**
 * Maps each {@link BROType} to its parsed `*Data` type. The single source of
 * truth for the type↔data correspondence: {@link BROData} derives from it.
 */
interface DataByType {
  CPT: CPTData;
  "BHR-GT": BHRGTData;
  "BHR-G": BHRGData;
  GMW: GMWData;
  GLD: GLDData;
}

/**
 * Union type for all BRO data types.
 *
 * Discriminated on the top-level `broType` field:
 * ```typescript
 * const data = parser.parse(xmlText);
 * if (data.broType === 'CPT') {
 *   // data is narrowed to CPTData
 * }
 * ```
 */
export type BROData = DataByType[BROType];

/**
 * What is wrong with a document that {@link BROParseError} refuses:
 *
 * - `MALFORMED_XML`: it is not well-formed XML (`details.line`, `details.column`
 *   where the parser gives them).
 * - `MISSING_NAMESPACE`: its root element has no namespace.
 * - `UNKNOWN_BRO_TYPE`: `parse` knows no BRO type of its namespace (`details.namespace`).
 * - `WRONG_BRO_TYPE`: it is not of the BRO type that was asked for
 *   (`details.expected`, `details.namespace`).
 * - `INCOMPATIBLE_VERSION`: it is of another major version than the library reads
 *   (`details.detectedVersion`, `details.supportedVersion`).
 * - `MISSING_ROOT`: it has no dispatch document.
 * - `NOT_THE_REGISTRATION_OBJECT`: its dispatch document holds another object
 *   than the type's registration objects (`details.found`, `details.expected`).
 * - `MISSING_REQUIRED_FIELD`: it lacks a value BRO requires (`details.missing`,
 *   and `details.warnings` of what was read).
 */
export type BROParseErrorCode =
  | "MALFORMED_XML"
  | "MISSING_NAMESPACE"
  | "UNKNOWN_BRO_TYPE"
  | "WRONG_BRO_TYPE"
  | "INCOMPATIBLE_VERSION"
  | "MISSING_ROOT"
  | "NOT_THE_REGISTRATION_OBJECT"
  | "MISSING_REQUIRED_FIELD";

/**
 * A document the library refuses: what is wrong with it is in `code`. Other
 * errors are not about the document but about how the library was called (a
 * `select` mask with a field the type does not have) or the library itself (an
 * XPath its engine cannot evaluate); they are plain `Error`s.
 */
export class BROParseError extends Error {
  public readonly code: BROParseErrorCode;
  public readonly details: Record<string, unknown>;

  constructor(message: string, details: { code: BROParseErrorCode; [key: string]: unknown }) {
    super(message);
    this.name = "BROParseError";
    this.code = details.code;
    this.details = details;
  }
}
