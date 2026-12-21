/**
 * A BRO-XML parser driven only by an object schema: bedrock-parsers'
 * `<type>-object.schema.json`, as JSON. It knows nothing about CPT, GMW or any
 * other BRO type; it interprets JSON Schema plus the `bedrock:` and `bro:`
 * keywords, by the rules of bedrock-parsers' `docs/bro-xml/bro-keywords.md`.
 *
 * It is a port of bedrock-parsers' Python `parser.py`, and is kept close to it so
 * that a change to the rules is made the same way in both.
 */

import type { XMLAdapter } from "../types/index.js";
import { BROParseError } from "../types/index.js";
import { namespaceFamily } from "../namespaces.js";
import { parseBoolean, parseDate, toFloat, toInt } from "../decoders/type-decoders.js";

/** The major version of the object schema format (`bedrock:format`) this parser reads. */
const FORMAT_MAJOR = "2";
const WHITESPACE = /\s+/;
const XSI = "http://www.w3.org/2001/XMLSchema-instance";
const CRS_URN = "urn:ogc:def:crs:";
const EASTWARD = new Set(["easting", "longitude"]);

/** A warning's text: in quotes, on one line, and cut off after 60 characters. */
function quoted(text: string): string {
  const oneLine = text.split(/\s+/).filter(Boolean).join(" ");
  const chars = Array.from(oneLine);
  return chars.length <= 60 ? `"${oneLine}"` : `"${chars.slice(0, 60).join("")}…"`;
}

/** A node of an object schema: JSON Schema with the `bedrock:` and `bro:` keywords. */
export type SchemaNode = Readonly<Record<string, unknown>>;

/**
 * What the parser returns for one BRO-XML file: the object, which the object schema
 * describes, and beside it the warnings: what in the file could not be read, or is
 * not in the schema.
 */
export interface Parsed {
  object: unknown;
  warnings: Array<string>;
}

/**
 * The BRO entry in one BRO-XML document as an object, with the warnings. The object
 * always follows the schema: a document without a required value is refused.
 * `findUnread` warns about each text the schema did not read; it is off for a
 * schema that reads only part of an entry on purpose.
 */
export function parse(
  adapter: XMLAdapter,
  schema: SchemaNode,
  doc: Document,
  findUnread = true,
): Parsed {
  return new Parser(adapter, schema, findUnread).parse(doc);
}

interface Separator {
  attr?: string;
  default: string;
}
interface Decoder {
  values: string;
  record: { name: string; at: string };
  rowSeparator?: Separator;
  colSeparator?: Separator;
  decimalSeparator?: Separator;
  count?: string;
  columns: Array<string>;
}
interface Column {
  name: string;
  type: string;
  nil: ReadonlyArray<string>;
  decimal?: string;
}

function isElement(node: Node): node is Element {
  return node.nodeType === 1;
}

function isAttribute(node: Node): node is Attr {
  return node.nodeType === 2;
}

/** An element marked `xsi:nil="true"`: it holds no value. */
function isNil(node: Node): boolean {
  const nil = isElement(node) ? node.getAttributeNS(XSI, "nil") : null;
  return nil === "true" || nil === "1";
}

function types(schema: SchemaNode): Array<unknown> {
  const t = schema["type"];
  return Array.isArray(t) ? t : [t];
}

function allowsNull(schema: SchemaNode): boolean {
  if (types(schema).includes("null")) {
    return true;
  }
  return ((schema["anyOf"] ?? []) as Array<SchemaNode>).some(allowsNull);
}

/**
 * `EPSG:<code>` for an OGC identifier of an EPSG CRS, in its URN form
 * (`urn:ogc:def:crs:EPSG:<version>:<code>`) or its URL form
 * (`http://www.opengis.net/def/crs/EPSG/<version>/<code>`); `null` for anything else.
 */
function epsg(srsName: string): string | null {
  const name = srsName.trim();
  let parts: Array<string>;
  if (name.toLowerCase().startsWith(CRS_URN)) {
    parts = name.slice(CRS_URN.length).split(":");
  } else {
    const url = /^https?:\/\/www\.opengis\.net\/def\/crs\/([^?#]*)/.exec(name);
    if (!url?.[1]) {
      return null;
    }
    parts = url[1].replace(/\/+$/, "").split("/");
  }
  const [authority, , code] = parts;
  return parts.length === 3 && authority?.toUpperCase() === "EPSG" && code && /^\d+$/.test(code)
    ? `EPSG:${code}`
    : null;
}

function isNilCell(raw: string, column: Column): boolean {
  const text = raw.trim();
  if (column.nil.includes(text)) {
    return true;
  }
  if (column.type !== "number" && column.type !== "integer") {
    return false;
  }
  const number = toFloat(text);
  return number !== null && column.nil.some((v) => toFloat(v) === number);
}

const CELLS: Record<string, (raw: string) => unknown> = {
  number: toFloat,
  integer: toInt,
  string: (raw) => raw.trim() || null,
  boolean: parseBoolean,
};

/**
 * Split CSV text into rows and cells, and read each column's cell by position: the
 * rows, and each problem with a row or cell, as `[problem, which one]`.
 */
function decodeRows(
  text: string | null,
  columns: Array<Column>,
  rowSeparator: string | RegExp,
  columnSeparator: string,
): [Array<Record<string, unknown>>, Array<[string, string]>] {
  if (!text || text.trim() === "") {
    return [[], []];
  }
  const out: Array<Record<string, unknown>> = [];
  const problems: Array<[string, string]> = [];
  const rows = text
    .trim()
    .split(rowSeparator)
    .filter((row) => row.trim() !== "");
  rows.forEach((row, index) => {
    const number = index + 1;
    const cells = row.split(columnSeparator);
    if (cells.length < columns.length) {
      problems.push([`CSV row with fewer than ${columns.length} cells, left out`, `row ${number}`]);
      return;
    }
    if (cells.slice(columns.length).some((cell) => cell.trim())) {
      problems.push([
        `CSV row with more than ${columns.length} cells, the rest left out`,
        `row ${number}`,
      ]);
    }
    const record: Record<string, unknown> = {};
    columns.forEach((column, i) => {
      const raw = cells[i] ?? "";
      const cell = column.decimal ? raw.replaceAll(column.decimal, ".") : raw;
      const nil = isNilCell(cell, column);
      const value = nil ? null : (CELLS[column.type]?.(cell) ?? null);
      if (value === null && cell.trim() && !nil) {
        problems.push([
          `Cell in CSV column "${column.name}" not of type ${column.type}`,
          `${quoted(raw.trim())} in row ${number}`,
        ]);
      }
      record[column.name] = value;
    });
    out.push(record);
  });
  return [out, problems];
}

/** Parses the BRO-XML files of one BRO type with that type's object schema. */
class Parser {
  private readonly crs: Record<string, { pos: Array<string> }>;
  private namespaces: Record<string, string> = {};
  // The element that holds the BRO entry. Paths in warnings start below it.
  private start: Node | null = null;
  // What could not be read: how often, and the text and node of the first one, by
  // problem and path without positions.
  private problems = new Map<
    string,
    { problem: string; times: number; example: string; node: Node }
  >();
  // The required fields without a value: how often, and the path of the first one.
  private missing = new Map<string, { times: number; first: string }>();
  // The elements of the file whose text was read, and those a schema node is at.
  private read = new Set<Node>();
  private reached = new Set<Node>();

  constructor(
    private readonly adapter: XMLAdapter,
    private readonly schema: SchemaNode,
    private readonly findUnreadText: boolean,
  ) {
    const format = schema["bedrock:format"];
    const version = typeof format === "string" ? format : "";
    if (version.split(".")[0] !== FORMAT_MAJOR) {
      throw new Error(
        `Object schema format ${version || "unknown"}: this parser reads ${FORMAT_MAJOR}.x`,
      );
    }
    this.crs = (schema["bedrock:crs"] ?? {}) as Record<string, { pos: Array<string> }>;
  }

  parse(doc: Document): Parsed {
    const declared = new Map<string, string>();
    const attributes = doc.documentElement.attributes;
    for (let i = 0; i < attributes.length; i++) {
      const a = attributes.item(i);
      if (a && (a.name === "xmlns" || a.name.startsWith("xmlns:"))) {
        declared.set(namespaceFamily(a.value), a.value);
      }
    }
    this.namespaces = Object.fromEntries(
      Object.entries(this.schema["bedrock:namespaces"] as Record<string, string>).map(
        ([prefix, uri]) => [prefix, declared.get(namespaceFamily(uri)) ?? uri],
      ),
    );
    const start = this.all(doc, "//*[local-name()='dispatchDocument']/*");
    const first = start[0];
    if (!first || !isElement(first)) {
      throw new BROParseError("Root element not found: dispatchDocument", { code: "MISSING_ROOT" });
    }
    const expected = (this.schema["bro:registrationObjects"] ?? []) as Array<string>;
    if (expected.length && !expected.includes(first.localName)) {
      throw new BROParseError(
        `The document holds ${first.localName}, not ${expected.join(" or ")}`,
        {
          code: "NOT_THE_REGISTRATION_OBJECT",
          found: first.localName,
          expected,
        },
      );
    }
    this.start = first;
    this.problems = new Map();
    this.missing = new Map();
    this.read = new Set();
    this.reached = new Set();
    const [value] = this.object(first, this.schema);
    if (this.findUnreadText) {
      this.findUnread(first);
    }
    const warnings = this.warnings();
    if (start.length > 1) {
      warnings.unshift(`The document holds ${start.length} BRO entries, only the first was read`);
    }
    if (this.missing.size) {
      const missing = [...this.missing.values()].map(({ times, first }) =>
        times > 1 ? `${first} (${times} times)` : first,
      );
      throw new BROParseError(`Required value missing: ${missing.join(", ")}`, {
        code: "MISSING_REQUIRED_FIELD",
        missing,
        warnings,
      });
    }
    return { object: value, warnings };
  }

  // Paths

  /**
   * The path from the start to an element or attribute, by local names. With
   * `positions`, an element that occurs more than once in its parent has its number,
   * from 1: `dissipationTest[2]/disResult`.
   */
  private steps(node: Node, positions: boolean): string {
    const names: Array<string> = [];
    let current: Node | null = node;
    if (isAttribute(current)) {
      names.push(`@${current.localName}`);
      current = current.ownerElement;
    }
    while (current && current !== this.start && isElement(current)) {
      let name = current.localName;
      if (positions) {
        const same = (s: Node | null): s is Element =>
          !!s &&
          isElement(s) &&
          s.localName === name &&
          s.namespaceURI === (current as Element).namespaceURI;
        let before = 0;
        for (let s = current.previousSibling; s; s = s.previousSibling) {
          if (same(s)) {
            before++;
          }
        }
        let after = false;
        for (let s = current.nextSibling; s && !after; s = s.nextSibling) {
          after = same(s);
        }
        if (before || after) {
          name += `[${before + 1}]`;
        }
      }
      names.push(name);
      current = current.parentNode;
    }
    return names.reverse().join("/") || (this.start as Element).localName;
  }

  // Required values

  /**
   * Record that a field has no value although its schema requires one: it is null,
   * or a list with too few items. `node` is the element that the field is in.
   */
  private require(value: unknown, schema: SchemaNode, node: Node, name: string): void {
    if (Array.isArray(value)) {
      if (value.length >= ((schema["minItems"] as number | undefined) ?? 0)) {
        return;
      }
    } else if (value !== null || allowsNull(schema)) {
      return;
    }
    const inside = (positions: boolean) =>
      node === this.start ? "" : `${this.steps(node, positions)}/`;
    const key = inside(false) + name;
    const seen = this.missing.get(key);
    if (seen) {
      seen.times++;
    } else {
      this.missing.set(key, { times: 1, first: inside(true) + name });
    }
  }

  // Warnings

  /** Record that something at `node` could not be read. `example` is its text. */
  private warn(problem: string, example: string, node: Node): void {
    const key = `${problem}\u0000${this.steps(node, false)}`;
    const seen = this.problems.get(key);
    if (seen) {
      seen.times++;
    } else {
      this.problems.set(key, { problem, times: 1, example, node });
    }
  }

  /** One warning for each problem at each path, with the place of the first one. */
  private warnings(): Array<string> {
    return [...this.problems.values()].map(
      ({ problem, times, example, node }) =>
        `${problem}: ${times > 1 ? `${times} times, the first is ` : ""}${example} at ${this.steps(node, true)}`,
    );
  }

  /**
   * Warn about each text in `element` that was not read: of an element that is not
   * in the schema, or that occurs more often than the schema says. An element in
   * which nothing was read counts once, with all the text inside it.
   */
  private findUnread(element: Element): void {
    if (this.read.has(element)) {
      return;
    }
    let own = "";
    for (let c = element.firstChild; c && !isElement(c); c = c.nextSibling) {
      own += c.nodeValue ?? "";
    }
    if (own.trim()) {
      this.warn("Text not read", quoted(own.trim()), element);
    }
    for (let child = element.firstChild; child; child = child.nextSibling) {
      if (!isElement(child)) {
        continue;
      }
      if (this.touched(child)) {
        this.findUnread(child);
      } else {
        const text = child.textContent.split(WHITESPACE).filter(Boolean).join(" ");
        if (text) {
          this.warn("Element not read", quoted(text), child);
        }
      }
    }
  }

  private touched(element: Element): boolean {
    if (this.read.has(element) || this.reached.has(element)) {
      return true;
    }
    for (let c = element.firstChild; c; c = c.nextSibling) {
      if (isElement(c) && this.touched(c)) {
        return true;
      }
    }
    return false;
  }

  // XPath

  private all(node: Node, query: string): Array<Node> {
    return this.adapter.evaluateXPathAll(node, query, (prefix) =>
      prefix ? (this.namespaces[prefix] ?? null) : null,
    );
  }

  private first(node: Node, query: string): Node | null {
    return this.adapter.evaluateXPath(node, query, (prefix) =>
      prefix ? (this.namespaces[prefix] ?? null) : null,
    );
  }

  /** A node's string value, trimmed; `null` when empty. An attribute's value. */
  private text(node: Node | null): string | null {
    if (!node) {
      return null;
    }
    if (isElement(node)) {
      this.read.add(node);
    }
    const text = node.textContent?.trim() ?? "";
    return text === "" ? null : text;
  }

  private textAt(node: Node, query: string): string | null {
    return this.text(this.first(node, query));
  }

  // Schema nodes

  /** One schema node against its enclosing node: `[value, found]`. */
  private run(node: Node, schema: SchemaNode): [unknown, boolean] {
    if (schema["bedrock:decoder"]) {
      return [
        this.columns(node, schema["bedrock:decoder"] as Decoder, schema["items"] as SchemaNode),
        true,
      ];
    }
    const at = schema["bedrock:at"] as string | undefined;
    const own = at ? this.first(node, at) : node;
    if (!own) {
      return [types(schema).includes("array") ? [] : null, false];
    }
    if (isElement(own)) {
      this.reached.add(own);
    }
    if (isNil(own) && schema["properties"]) {
      return [null, true];
    }
    if (schema["bedrock:decode"]) {
      return this.leaf(own, schema);
    }
    if (types(schema).includes("array")) {
      return this.array(own, schema);
    }
    return this.object(own, schema);
  }

  /** Every property, read or not: one missing is null, or [] for an array. */
  private object(node: Node, schema: SchemaNode): [unknown, boolean] {
    const out: Record<string, unknown> = {};
    for (const [key, field] of Object.entries(schema["properties"] as Record<string, SchemaNode>)) {
      [out[key]] = this.run(node, field);
      this.require(out[key], field, node, key);
    }
    return [out, true];
  }

  private array(node: Node, schema: SchemaNode): [unknown, boolean] {
    const items = this.all(node, schema["bedrock:each"] as string);
    const item = schema["items"] as SchemaNode;
    const out: Array<unknown> = [];
    for (const itemNode of items) {
      const [value, found] = this.run(itemNode, item);
      if (found) {
        this.require(value, item, node, (itemNode as Partial<Element>).localName ?? "");
        out.push(value);
      }
    }
    return [out, items.length > 0];
  }

  private leaf(node: Node, schema: SchemaNode): [unknown, boolean] {
    const decode = schema["bedrock:decode"];
    if (decode === "gmlLocation") {
      return [this.location(node), true];
    }
    if (decode === "elementName") {
      return [(node as Element).localName, true];
    }
    const raw = this.text(node);
    const found = raw !== null;
    switch (decode) {
      case "text":
        return [raw, found];
      case "date": {
        const voidReasonAt = schema["bro:voidReason"] as string | undefined;
        if (voidReasonAt) {
          const reason = this.textAt(node, voidReasonAt);
          return [reason !== null ? { voidReason: reason } : this.date(raw, node), true];
        }
        return [this.date(raw, node), found];
      }
      case "number":
        return [this.number(raw, toFloat, "float", node), found];
      case "integer":
        return [this.number(raw, toInt, "integer", node), found];
      case "boolean": {
        const value = parseBoolean(raw);
        if (found && value === null) {
          this.warn("Failed to parse boolean value", quoted(raw), node);
        }
        return [value, found];
      }
      case "code": {
        if (raw === null) {
          return [null, false];
        }
        const codeSpace = this.textAt(node, "@codeSpace");
        if (codeSpace === null) {
          this.warn("Code without a codeSpace attribute", quoted(raw), node);
          return [null, true];
        }
        return [{ code: raw, codeSpace }, true];
      }
      case "measure":
      case "quantity": {
        const value = this.number(raw, toFloat, "float", node);
        const uom = this.textAt(node, "@uom");
        if (value === null || raw === null) {
          return [null, found];
        }
        if (decode === "measure") {
          if (uom === null) {
            this.warn("Number without a uom attribute", quoted(raw), node);
            return [null, found];
          }
          return [{ value, uom }, found];
        }
        const unit = schema["bedrock:unit"] as string;
        if (uom !== unit) {
          const foundUnit = uom === null ? "no unit" : `unit "${uom}"`;
          this.warn(`Number with ${foundUnit} instead of "${unit}"`, quoted(raw), node);
          return [null, found];
        }
        return [value, found];
      }
      default:
        throw new Error(`Unknown decode: ${String(decode)}`);
    }
  }

  private number(
    raw: string | null,
    parse: (t: string) => number | null,
    kind: string,
    node: Node,
  ): number | null {
    if (raw === null) {
      return null;
    }
    const value = parse(raw);
    if (value === null) {
      this.warn(`Failed to parse ${kind} value`, quoted(raw), node);
    }
    return value;
  }

  private date(raw: string | null, node: Node): string | null {
    const value = parseDate(raw);
    if (raw !== null && value === null) {
      this.warn("Failed to parse date value", quoted(raw), node);
    }
    return value;
  }

  /** GML point → `{ x, y, epsg }`; x is the easting or longitude whatever the order of the CRS's axes. */
  private location(node: Node): { x: number; y: number; epsg: string } | null {
    const srs = this.textAt(node, "./@srsName") ?? this.textAt(node, ".//gml:Point/@srsName");
    const position = this.textAt(node, ".//gml:pos");
    if (!srs) {
      if (position !== null) {
        this.warn("Location without a srsName", quoted(position), node);
      }
      return null;
    }
    const code = epsg(srs);
    const crs = code === null ? undefined : this.crs[code];
    if (code === null || !crs) {
      this.warn("Location in a CRS that BRO does not allow", quoted(srs), node);
      return null;
    }
    if (position === null) {
      return null;
    }
    const coordinates = position.split(WHITESPACE).map(toFloat);
    const [first, second] = coordinates;
    if (first == null || second == null) {
      this.warn("Location that is not two coordinates", quoted(position), node);
      return null;
    }
    if (coordinates.length > 2) {
      this.warn(
        "Location of which only the first two coordinates were read",
        quoted(position),
        node,
      );
    }
    return EASTWARD.has(crs.pos[0] ?? "")
      ? { x: first, y: second, epsg: code }
      : { x: second, y: first, epsg: code };
  }

  // CSV blocks

  private separator(node: Node, spec: Separator | undefined): string | RegExp | undefined {
    if (!spec) {
      return undefined;
    }
    if (spec.attr) {
      const value = this.textAt(node, spec.attr);
      if (value) {
        return value;
      }
      if (this.all(node, spec.attr).length) {
        return WHITESPACE;
      } // a whitespace separator reads back empty
    }
    return spec.default;
  }

  /** A `$ref` to the schema's own `$defs`, followed. */
  private resolve(schema: SchemaNode): SchemaNode {
    const ref = schema["$ref"] as string | undefined;
    if (!ref) {
      return schema;
    }
    return (
      (this.schema["$defs"] as Record<string, SchemaNode>)[ref.split("/").pop() ?? ""] ?? schema
    );
  }

  private columns(node: Node, spec: Decoder, items: SchemaNode): Array<Record<string, unknown>> {
    const values = this.first(node, spec.values);
    const block = values ?? node;
    const declared = this.textAt(node, spec.record.at);
    if (declared !== null && declared !== spec.record.name) {
      this.warn(
        `CSV block with another record than "${spec.record.name}"`,
        quoted(declared),
        block,
      );
    }
    const cells = this.resolve(items)["properties"] as Record<string, SchemaNode>;
    const decimal = this.separator(node, spec.decimalSeparator);
    const columns: Array<Column> = spec.columns.map((name) => {
      const cell = cells[name] ?? {};
      const type = String(types(cell).find((t) => t !== "null"));
      const numeric = type === "number" || type === "integer";
      return {
        name,
        type,
        nil: (cell["bedrock:nil"] ?? []) as Array<string>,
        ...(numeric && typeof decimal === "string" && decimal !== "." ? { decimal } : {}),
      };
    });
    const rowSeparator = this.separator(node, spec.rowSeparator);
    const columnSeparator = this.separator(node, spec.colSeparator);
    const [rows, problems] = decodeRows(
      this.text(values),
      columns,
      rowSeparator ?? WHITESPACE,
      typeof columnSeparator === "string" ? columnSeparator : ",",
    );
    for (const [problem, example] of problems) {
      this.warn(problem, example, block);
    }
    for (const name of spec.columns) {
      const cell = cells[name] ?? {};
      if (!allowsNull(cell)) {
        for (const row of rows) {
          this.require(row[name], cell, block, name);
        }
      }
    }
    const stated = spec.count ? this.textAt(node, spec.count) : null;
    if (stated !== null && toInt(stated) !== rows.length) {
      this.warn(
        "CSV block with another number of rows",
        `${rows.length} instead of ${quoted(stated)}`,
        block,
      );
    }
    return rows;
  }
}
