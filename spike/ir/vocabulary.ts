/**
 * The `bro:` vocabulary — the keywords the IR adds to JSON Schema 2020-12.
 *
 * JSON Schema describes the produced value (the document model). These keywords
 * describe the source: where each value sits in the BRO/XML and how its text is
 * decoded. Each keyword carries a meta-schema, so Ajv validates keyword values
 * when it compiles an IR, and strict mode rejects unknown (misspelled) keywords.
 */
import type Ajv from "ajv/dist/2020.js";

/**
 * The version of the IR format itself (not of BRO's schema). A new major means a
 * reader built for the old one would read an IR wrongly; a new minor only adds
 * what a reader may ignore.
 */
export const IR_FORMAT = "1.0";

/** Leaf decoders: text → value. Every runtime implements exactly these. */
export const DECODES = [
  "text",
  "date",
  "number",
  "integer",
  "boolean",
  "code",
  "measure",
  "quantity",
  "gmlLocation",
] as const;
export type Decode = (typeof DECODES)[number];

/** Cell types a columns decoder can produce. */
const CELL_TYPES = ["number", "integer", "string", "boolean"] as const;

/** A separator read from an attribute, with a fallback. */
const SEPARATOR = {
  type: "object",
  required: ["default"],
  properties: { attr: { type: "string" }, default: { type: "string" } },
  additionalProperties: false,
};

/**
 * `bro:decoder` — a named, parameterised decoder for subtrees the leaf decoders
 * can't express. Only `columns` (BRO's CSV-in-XML blocks) exists so far.
 */
const DECODER = {
  type: "object",
  required: ["name", "values", "record", "columns"],
  properties: {
    name: { const: "columns" },
    /** XPath (relative to the mount node) of the CSV text. */
    values: { type: "string" },
    /**
     * The SWE `DataRecord` BRO publishes for this block, which the columns are
     * taken from. `at` is the document's own `swe:elementType/@name`; a reader
     * warns when it is not `name`.
     */
    record: {
      type: "object",
      required: ["href", "name", "at"],
      properties: { href: { type: "string" }, name: { type: "string" }, at: { type: "string" } },
      additionalProperties: false,
    },
    rowSeparator: SEPARATOR,
    colSeparator: SEPARATOR,
    /** The decimal mark in number cells; one other than `.` is read as `.`. */
    decimalSeparator: SEPARATOR,
    /** XPath of the row count the document states; a different number of decoded rows warns. */
    count: { type: "string" },
    /** The record's columns, in CSV order. */
    columns: {
      type: "array",
      items: {
        type: "object",
        required: ["name", "type"],
        properties: {
          name: { type: "string" },
          type: { enum: CELL_TYPES },
          /** Unit of measure (`swe:uom/@code`). */
          unit: { type: "string" },
          /** Cell texts that mean "no value" (`swe:nilValue`). */
          nil: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    },
    /**
     * Per-document flags saying which columns carry data: each node `flags`
     * selects names a column by its local name, and a flag whose text is not
     * `includeWhen` leaves that column out of the rows.
     */
    flags: {
      type: "object",
      required: ["flags", "includeWhen"],
      properties: { flags: { type: "string" }, includeWhen: { type: "string" } },
      additionalProperties: false,
    },
    /** Sort rows ascending by this column. */
    sortBy: { type: "string" },
  },
  additionalProperties: false,
};

/** Keyword → meta-schema for its value. */
export const BRO_KEYWORDS: Record<string, object> = {
  /** Root: the IR format version (`major.minor`), see {@link IR_FORMAT}. */
  "bro:format": { type: "string", pattern: "^\\d+\\.\\d+$" },
  /** The explanation that follows the definition in the XSD documentation. */
  "bro:explanation": { type: "string" },
  /**
   * Root: which XSD and registration object this IR was generated from, and the
   * XSD's release (its `version` attribute), which picks the codelist versions.
   */
  "bro:source": {
    type: "object",
    required: ["xsd", "version", "registrationObject"],
    properties: { xsd: { type: "string" }, version: { type: "string" }, registrationObject: { type: "string" } },
    additionalProperties: false,
  },
  /** Root: prefix → namespace URI for every XPath in the IR. */
  "bro:namespaces": { type: "object", additionalProperties: { type: "string" } },
  /**
   * Root: CRSs (`EPSG:n`) whose `gml:pos` is latitude first. `gmlLocation` swaps
   * those, so its `x` is always easting/longitude and `y` northing/latitude.
   */
  "bro:latitudeFirst": { type: "array", items: { type: "string", pattern: "^EPSG:\\d+$" } },
  /** Relative XPath from the enclosing node to this node. */
  "bro:at": { type: "string" },
  /** Arrays: relative XPath selecting each item node. */
  "bro:each": { type: "string" },
  /** Leaves: how the node's text becomes a value. */
  "bro:decode": { enum: DECODES },
  /**
   * `date` leaves that are a BRO partial date: the XPath of the `voidReason` that
   * may stand in for the date. When present, the value is `{ voidReason }`.
   */
  "bro:voidReason": { type: "string" },
  /** Coded leaves: the codelist (`codeSpace`) the XSD fixes. */
  "bro:domain": { type: "string" },
  /**
   * `quantity` leaves: the unit of measure the XSD fixes (`uom`). The value is a
   * bare number in this unit; a document carrying another `uom` is rejected.
   */
  "bro:unit": { type: "string" },
  /** XSD occurrence (`min..max`), kept because the output model nulls everything. */
  "bro:occurs": { type: "string", pattern: "^\\d+\\.\\.(\\d+|\\*)$" },
  /** The XSD element is `nillable`: even when mandatory, it may be sent empty (`xsi:nil`). */
  "bro:nillable": { const: true },
  /**
   * What a missing node does to the output (default `optional`: null, or `[]` for
   * arrays). `required` nulls the enclosing object; `omit` drops the key.
   */
  "bro:presence": { enum: ["optional", "required", "omit"] },
  "bro:decoder": DECODER,
};

/** Precision-preserving ISO date: `YYYY`, `YYYY-MM`, `YYYY-MM-DD` or a dateTime. */
export const BRO_DATE =
  /^\d{4}(-\d{2}(-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})?)?)?)?$/;

/** Register the vocabulary (and the `bro-date` format) on an Ajv 2020 instance. */
export function addBroVocabulary(ajv: Ajv): Ajv {
  for (const [keyword, metaSchema] of Object.entries(BRO_KEYWORDS)) {
    ajv.addKeyword({ keyword, metaSchema });
  }
  ajv.addFormat("bro-date", BRO_DATE);
  return ajv;
}
