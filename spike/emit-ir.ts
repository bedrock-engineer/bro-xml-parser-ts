#!/usr/bin/env npx tsx
/**
 * Step 1 — emit the IR. Walks a target's XSD (`buildTree`, as codegen-schema.ts
 * does), applies the data-only curation in spike/ir/<target>.curation.json, and
 * writes the IR as JSON Schema 2020-12 plus the `bro:` vocabulary to
 * spike/ir/<target>.schema.json. The IR is compiled with Ajv before writing, so
 * vocabulary misuse fails here.
 *
 * Usage: npx tsx spike/emit-ir.ts [cpt|bhrgt]
 */
import * as fs from "fs";
import * as path from "path";
import Ajv2020 from "ajv/dist/2020.js";
import { BRO_NAMESPACES, adaptNamespacesToDocument } from "../src/namespaces.js";
import {
  loadSchema,
  loadedNamespaces,
  schemaVersion,
  findRegistrationObjectType,
  buildTree,
  buildElementTree,
  enumerationValues,
  fetchText,
  walkNamespaces,
  baseTypeToCombinator,
  type TreeNode,
} from "../scripts/lib/bro-xsd.js";
import { DOMParser } from "@xmldom/xmldom";
import { addBroVocabulary, IR_FORMAT, type Decode } from "./ir/vocabulary.js";
import { PROFILE_PREFIXES, SPIKE, targetFromArgv } from "./targets.js";
import { LATITUDE_FIRST } from "./decoders.js";

type Schema = Record<string, unknown>;
type Presence = "optional" | "required" | "omit";

/**
 * Edits to one generated node, keyed by its field-name path from the root, e.g.
 * `boreholeSampleAnalysis.investigatedInterval`.
 */
interface Patch {
  presence?: Presence;
  /**
   * Replace a SWE `DataArray` (a CSV block) with a columns decoder. Its columns,
   * units and nil values come from the SWE record definition BRO publishes for it;
   * its separators from the array's `TextEncoding`.
   */
  columns?: ColumnsPatch;
  /**
   * The concrete element (`prefix:Name`) that fills an open XSD slot (an abstract,
   * substitutable, `xs:any` or untyped element); its type is walked in place.
   */
  element?: string;
  /** Leaf decode for an untyped (`xs:anyType`) leaf. */
  decode?: Decode;
  /**
   * Read the element's `gml:id` into an `id` field. BRO stores the ids of a few
   * elements as real identifiers (GLD's observation ID); other `gml:id`s are
   * document-local labels and are not read.
   */
  id?: true;
}

interface ColumnsPatch {
  /** URL of the SWE `DataRecord` that defines the block's columns. */
  record: string;
  /** The record's name as documents give it (`swe:elementType/@name`). */
  name: string;
  /** Per-document flags saying which columns carry data (see the `bro:decoder` vocabulary). */
  flags?: { flags: string; includeWhen: string };
  /** Sort rows ascending by this column. */
  sortBy?: string;
}

interface Curation {
  patches?: Record<string, Patch>;
  /**
   * Fields the XSD allows but BRO's documentation says the type does not use (O&M
   * elements CPT inherits from its OGC profile). They are left out of the IR;
   * `source` cites where BRO says so.
   */
  notUsed?: { source: string; fields: Array<string> };
}

/** One column of a SWE record: name, cell type, unit and nil values. */
interface RecordColumn {
  name: string;
  type: "number" | "integer" | "boolean" | "string";
  unit?: string;
  nil?: Array<string>;
}

const SWE = "http://www.opengis.net/swe/2.0";
const CELL_TYPE: Record<string, RecordColumn["type"]> = {
  Quantity: "number",
  Count: "integer",
  Boolean: "boolean",
  Category: "string",
  Text: "string",
};

/** The columns of a SWE `DataRecord`, in CSV order. */
async function loadRecord(url: string): Promise<Array<RecordColumn>> {
  const doc = new DOMParser().parseFromString(await fetchText(url), "text/xml");
  const fields = Array.from(doc.getElementsByTagNameNS(SWE, "field"));
  return fields.map((field) => {
    const component = Array.from(field.childNodes).find((n) => n.nodeType === 1) as Element | undefined;
    const type = component ? CELL_TYPE[component.localName] : undefined;
    if (!component || !type) throw new Error(`${url}: unsupported field ${field.getAttribute("name")}`);
    const unit = component.getElementsByTagNameNS(SWE, "uom")[0]?.getAttribute("code");
    const nil = Array.from(component.getElementsByTagNameNS(SWE, "nilValue")).map((n) => n.textContent?.trim() ?? "");
    return {
      name: field.getAttribute("name") ?? "",
      type,
      ...(unit ? { unit } : {}),
      ...(nil.length ? { nil } : {}),
    };
  });
}

/** Every record the curation names, loaded before the walk. */
const records = new Map<string, Array<RecordColumn>>();

const target = targetFromArgv();
const curation = JSON.parse(
  fs.readFileSync(path.join(SPIKE, `ir/${target.key}.curation.json`), "utf-8"),
) as Curation;
const patches = curation.patches ?? {};
const unusedPatches = new Set(Object.keys(patches));
const notUsed = new Set(curation.notUsed?.fields ?? []);
const unmatchedNotUsed = new Set(notUsed);

// ---------------------------------------------------------------------------
// Shared output shapes
// ---------------------------------------------------------------------------

const SHARED_DEFS: Record<string, Schema> = {
  Coded: {
    title: "Coded",
    type: "object",
    properties: { code: { type: "string" }, codeSpace: { type: "string" } },
    required: ["code", "codeSpace"],
    additionalProperties: false,
  },
  Measure: {
    title: "Measure",
    type: "object",
    properties: { value: { type: "number" }, uom: { type: "string" } },
    required: ["value", "uom"],
    additionalProperties: false,
  },
  Location: {
    title: "Location",
    type: "object",
    properties: { x: { type: "number" }, y: { type: "number" }, epsg: { type: "string" } },
    required: ["x", "y", "epsg"],
    additionalProperties: false,
  },
};

const nullableRef = (def: string): Schema => ({
  anyOf: [{ $ref: `#/$defs/${def}` }, { type: "null" }],
});

/** The output schema of a leaf decoder (every leaf is nullable). */
function leafValue(decode: Decode): Schema {
  switch (decode) {
    case "text":
      return { type: ["string", "null"] };
    case "date":
      return { type: ["string", "null"], format: "bro-date" };
    case "number":
    case "integer":
      return { type: [decode, "null"] };
    case "quantity":
      return { type: ["number", "null"] };
    case "boolean":
      return { type: ["boolean", "null"] };
    case "code":
      return nullableRef("Coded");
    case "measure":
      return nullableRef("Measure");
    case "gmlLocation":
      return nullableRef("Location");
  }
}

/** Drop `null` from a value schema (a `required`/`omit` node is never null). */
function nonNull(s: Schema): Schema {
  const out = { ...s };
  if (Array.isArray(out["type"])) {
    const types = (out["type"] as Array<string>).filter((t) => t !== "null");
    out["type"] = types.length === 1 ? types[0] : types;
  }
  if (Array.isArray(out["anyOf"])) {
    const [only, ...rest] = (out["anyOf"] as Array<Schema>).filter((a) => a["type"] !== "null");
    delete out["anyOf"];
    if (rest.length) throw new Error("nonNull: anyOf with several non-null branches");
    Object.assign(out, only);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Walk → IR
// ---------------------------------------------------------------------------

/** A `gml:ReferenceType`/`swe:Reference` leaf: its value is the `xlink:href` attribute. */
function isReference(node: TreeNode): boolean {
  return node.baseType === "ReferenceType" || node.baseType === "Reference";
}

/** Same type rules as codegen-schema.ts `leafCombinator`. */
function leafDecode(node: TreeNode): Decode {
  if (isReference(node)) return "text";
  // A measure whose unit the XSD fixes is a bare number in that unit.
  if (node.unit) return "quantity";
  if (node.domain) return "code";
  if (/^point/i.test(node.baseType ?? "")) return "gmlLocation";
  return baseTypeToCombinator(node.baseType ?? "string") as Decode;
}

function step(node: TreeNode): string {
  return `./${node.qualified}${node.wrapper ? `/${node.wrapper}` : ""}`;
}

function leafSchema(node: TreeNode, at: string | undefined, patch: Patch = {}): Schema {
  const decode = patch.decode ?? leafDecode(node);
  if (isReference(node)) at = at ? `${at}/@xlink:href` : "./@xlink:href";
  // A partial date may give a reason it is unknown instead: `{ voidReason }`.
  const voidable = decode === "date" && node.voidable;
  return {
    ...(voidable
      ? { anyOf: [leafValue("date"), { $ref: "#/$defs/VoidReason" }].map(nonNull).concat({ type: "null" }) }
      : leafValue(decode)),
    ...(voidable ? { "bro:voidReason": "./brocom:voidReason" } : {}),
    ...(at ? { "bro:at": at } : {}),
    "bro:decode": decode,
    ...(node.domain ? { "bro:domain": node.domain } : {}),
    ...(decode === "quantity" ? { "bro:unit": node.unit } : {}),
    "bro:occurs": node.cardinality,
    ...(node.nillable ? { "bro:nillable": true } : {}),
  };
}

function objectSchema(properties: Record<string, Schema>, nullable: boolean): Schema {
  return {
    type: nullable ? ["object", "null"] : "object",
    properties,
    // An `omit` field may be absent; every other key is always written.
    required: Object.keys(properties).filter((k) => properties[k]?.["bro:presence"] !== "omit"),
    additionalProperties: false,
  };
}

function columnsSchema(node: TreeNode, spec: ColumnsPatch): Schema {
  const columns = records.get(spec.record);
  if (!columns) throw new Error(`${node.path}: record ${spec.record} not loaded`);
  rowDefs.set(spec.name, { columns, flagged: spec.flags !== undefined });
  const children = node.children ?? [];
  const isDataArray = children.some((c) => c.local === "encoding");
  // The BRO `values` element (a DataArray also inherits an unused `swe:values`).
  const values = children.filter((c) => c.local === "values").at(-1);
  if (!values || (!isDataArray && children.length !== 1)) {
    throw new Error(`${node.path}: a columns node needs a single values child, or to be a DataArray`);
  }
  const encoding = `${step(node)}/swe:encoding/swe:TextEncoding`;
  return {
    type: "array",
    items: { $ref: `#/$defs/${spec.name}` },
    "bro:decoder": {
      name: "columns",
      values: `${step(node)}/${values.qualified}`,
      record: { href: spec.record, name: spec.name, at: `${step(node)}/swe:elementType/@name` },
      ...(isDataArray
        ? {
            rowSeparator: { attr: `${encoding}/@blockSeparator`, default: ";" },
            colSeparator: { attr: `${encoding}/@tokenSeparator`, default: "," },
            decimalSeparator: { attr: `${encoding}/@decimalSeparator`, default: "." },
            count: `${step(node)}/swe:elementCount/swe:Count/swe:value`,
          }
        : {}),
      columns,
      ...(spec.flags ? { flags: spec.flags } : {}),
      ...(spec.sortBy ? { sortBy: spec.sortBy } : {}),
    },
  };
}

function isGmlPoint(node: TreeNode): boolean {
  return node.kind === "object" && node.children?.length === 1 && node.children[0]?.qualified === "gml:pos";
}

/** Fill an open slot with the walked tree of the concrete element named by the patch. */
function fillSlot(node: TreeNode, qname: string): TreeNode {
  const [prefix, local] = qname.split(":");
  const uri = prefix ? namespaces[prefix] : undefined;
  const filled = uri && local ? buildElementTree({ uri, local }) : null;
  if (!filled) throw new Error(`${node.path}: no global element ${qname}`);
  return { ...node, kind: "object", wrapper: qname, children: filled.children ?? [] };
}

/** Prepend an `id` field reading the element's `gml:id`. */
function withGmlId(object: Schema): Schema {
  const id = { type: ["string", "null"], "bro:at": "./@gml:id", "bro:decode": "text" };
  const properties = { id, ...(object["properties"] as Record<string, Schema>) };
  return { ...object, properties, required: ["id", ...((object["required"] as Array<string>) ?? [])] };
}

/**
 * The XSD documentation as `description`. BRO's (Imvertor-generated) annotations
 * read "Definition: … Explanation: …": the definition is the description and the
 * explanation goes in `bro:explanation`. Other annotations (the OGC profiles') are
 * the description whole.
 */
function documented(node: TreeNode): Schema {
  if (!node.documentation) return {};
  const tidy = (t: string) => t.replace(/\s+/g, " ").trim();
  const [before, definition] = node.documentation.split(/^\s*Definition:/m);
  if (definition === undefined || tidy(before ?? "")) return { description: tidy(node.documentation) };
  // Older XSDs start the explanation on a new line, newer ones (BHR-G 3.2) on the same.
  const [def = "", explanation] = definition.split(/\bExplanation:/);
  return {
    description: tidy(def),
    ...(explanation && tidy(explanation) ? { "bro:explanation": tidy(explanation) } : {}),
  };
}

function nodeSchema(node: TreeNode, namePath: string, patch: Patch): Schema {
  const schema = { ...documented(node), ...nodeSchemaOf(node, namePath, patch) };
  if (!patch.id) return schema;
  return schema["type"] === "array"
    ? { ...schema, items: withGmlId(schema["items"] as Schema) }
    : withGmlId(schema);
}

function nodeSchemaOf(node: TreeNode, namePath: string, patch: Patch): Schema {
  if (patch.columns) return columnsSchema(node, patch.columns);
  if (patch.element) node = fillSlot(node, patch.element);
  // A walked GML point (its only field is `gml:pos`) is a location leaf. Mounted on
  // the property element itself: the decoder finds `srsName` and `pos` on it or on a
  // nested `gml:Point`.
  // An object the walk finds no fields in (an abstract GML feature, such as O&M's
  // `featureOfInterest`) can only carry a link: read it as its `xlink:href`.
  if (node.kind === "object" && (node.children ?? []).length === 0) {
    return leafSchema({ ...node, kind: "leaf", baseType: "ReferenceType" }, `./${node.qualified}`, patch);
  }
  if (isGmlPoint(node)) {
    return leafSchema({ ...node, kind: "leaf", baseType: "PointType" }, `./${node.qualified}`, patch);
  }
  if (node.array) {
    const item =
      node.kind === "leaf"
        ? leafSchema(node, undefined, patch)
        : objectSchema(properties(node.children ?? [], namePath), false);
    return { type: "array", "bro:each": step(node), items: item, "bro:occurs": node.cardinality,
    ...(node.nillable ? { "bro:nillable": true } : {}) };
  }
  if (node.kind === "leaf") return leafSchema(node, step(node), patch);
  return {
    ...objectSchema(properties(node.children ?? [], namePath), true),
    "bro:at": step(node),
    "bro:occurs": node.cardinality,
    ...(node.nillable ? { "bro:nillable": true } : {}),
  };
}

/** Apply a patch's presence to a built schema. */
function withPresence(s: Schema, patch: Patch): Schema {
  let out = s;
  if (patch.presence && patch.presence !== "optional") {
    // An array that may be empty stays an array; only leaves/objects lose `null`.
    out = { ...(out["type"] === "array" ? out : nonNull(out)), "bro:presence": patch.presence };
  }
  return out;
}

/**
 * The output key of a node: its XSD local name in camelCase, with a leading
 * acronym lowercased as a whole (`NITGCode` → `nitgCode`, not `nITGCode`).
 */
function fieldName(node: TreeNode): string {
  const local = node.local.replace(/^[A-Z]+(?=[A-Z][a-z0-9])/, (acronym) => acronym.toLowerCase());
  return local.charAt(0).toLowerCase() + local.slice(1);
}

function properties(nodes: Array<TreeNode>, parentPath: string): Record<string, Schema> {
  const out: Record<string, Schema> = {};
  for (const node of nodes) {
    const key = fieldName(node);
    const namePath = parentPath ? `${parentPath}.${key}` : key;
    if (notUsed.has(namePath)) {
      unmatchedNotUsed.delete(namePath);
      continue;
    }
    const patch = patches[namePath] ?? {};
    if (patches[namePath]) unusedPatches.delete(namePath);
    if (key in out) continue;
    out[key] = withPresence(nodeSchema(node, namePath, patch), patch);
  }
  return out;
}

/** Row shapes, one per record: its columns, each a number in its unit (or null). */
const rowDefs = new Map<string, { columns: Array<RecordColumn>; flagged: boolean }>();

function rowDefSchemas(): Record<string, Schema> {
  const out: Record<string, Schema> = {};
  for (const [name, { columns, flagged }] of rowDefs) {
    out[name] = {
      title: name,
      type: "object",
      properties: Object.fromEntries(
        columns.map((c) => [c.name, { type: [c.type, "null"], ...(c.unit ? { "bro:unit": c.unit } : {}) }]),
      ),
      // A flagged column is keyed only when the document's flags include it.
      ...(flagged ? {} : { required: columns.map((c) => c.name) }),
      additionalProperties: false,
    };
  }
  return out;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

await loadSchema(target.xsd);
// Our prefixes, bound to the namespace versions the XSD declares (`.../dsbhrg/3`
// rather than the library's `/3.1`): the XSD, not our constants, says which version.
const namespaces = adaptNamespacesToDocument(BRO_NAMESPACES, loadedNamespaces());
for (const patch of Object.values(patches)) {
  if (patch.columns && !records.has(patch.columns.record)) {
    records.set(patch.columns.record, await loadRecord(patch.columns.record));
  }
}
walkNamespaces(PROFILE_PREFIXES.map((p) => namespaces[p] ?? p));
const registration = findRegistrationObjectType(target.xsd);
if (!registration) throw new Error(`No ${target.key} registration object`);
const tree = buildTree(registration.type);
// The release, which a major-only namespace (`.../dsbhrg/3`) no longer shows.
const version = schemaVersion(target.xsd);
if (!version) throw new Error(`${target.xsd} has no version attribute`);

const body = objectSchema(properties(tree, ""), false);
if (unmatchedNotUsed.size) throw new Error(`notUsed fields match no XSD node: ${[...unmatchedNotUsed].join(", ")}`);
if (unusedPatches.size) throw new Error(`Patches match no XSD node: ${[...unusedPatches].join(", ")}`);

const ir: Schema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: `urn:bro-xml-parser:ir:${target.key}`,
  title: target.key.toUpperCase(),
  $comment: `GENERATED by spike/emit-ir.ts from the XSD + spike/ir/${target.key}.curation.json — do not edit.`,
  "bro:format": IR_FORMAT,
  "bro:source": { xsd: target.xsd, version, registrationObject: registration.name },
  "bro:namespaces": namespaces,
  "bro:latitudeFirst": [...LATITUDE_FIRST],
  ...body,
};
ir["$defs"] = {
  ...SHARED_DEFS,
  VoidReason: {
    title: "VoidReason",
    type: "object",
    properties: {
      voidReason: { enum: enumerationValues({ uri: namespaces["brocom"]!, local: "VoidReasonEnumeration" }) },
    },
    required: ["voidReason"],
    additionalProperties: false,
  },
  ...rowDefSchemas(),
};

const ajv = addBroVocabulary(new Ajv2020({ strict: true }));
ajv.compile(ir);

const out = path.join(SPIKE, `ir/${target.key}.schema.json`);
fs.writeFileSync(out, JSON.stringify(ir, null, 2) + "\n", "utf-8");
console.log(`IR: wrote ${path.relative(process.cwd(), out)}`);
