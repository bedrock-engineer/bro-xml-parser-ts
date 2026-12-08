/**
 * The TS runtime for the IR's `bro:decoder` specs. One generic implementation
 * replaces the hand-written CPT measurement and dissipation producers in
 * src/schemas/cpt-curation.ts; every other language would implement the same spec.
 */
import {
  custom,
  scalar,
  type CustomProducer,
  type Measure,
  type MeasureProducer,
  type NodeLens,
  type Presence,
  type ScalarProducer,
} from "../src/core/producer.js";
import { parseDate } from "../src/decoders/type-decoders.js";
import type { Location } from "../src/types/index.js";
import { col, decodeColumns, type ColumnParser, type ColumnSpec } from "../src/core/columns.js";

type CellType = "number" | "integer" | "string" | "boolean";

interface Separator {
  attr?: string;
  default: string;
}

export interface ColumnsDecoderSpec {
  name: "columns";
  values: string;
  record: { href: string; name: string; at: string };
  rowSeparator?: Separator;
  colSeparator?: Separator;
  decimalSeparator?: Separator;
  count?: string;
  columns: Array<{ name: string; type: CellType; unit?: string; nil?: Array<string> }>;
  flags?: { flags: string; includeWhen: string };
  sortBy?: string;
}

type WarnSink = (message: string) => void;

/** The `xs:decimal`/`xs:double` and `xs:integer` lexical forms. */
const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const INTEGER = /^[+-]?\d+$/;

/** A number only when the whole text is one (`12abc` is not 12). */
function toNumber(text: string, form: RegExp): number | null {
  const t = text.trim();
  return form.test(t) ? Number(t) : null;
}

/**
 * A number leaf's decoder (READER.md, Numbers): empty text, the sentinel −999999
 * and `NaN` are `null`; other text that is not wholly a number warns and is `null`.
 */
function numberDecoder(form: RegExp, kind: "float" | "integer") {
  return (raw: string | null, warn?: WarnSink): number | null => {
    if (raw === null || raw.trim() === "" || raw === "-999999" || raw.trim().toLowerCase() === "nan") return null;
    const n = toNumber(raw, form);
    if (n === null) (warn ?? console.warn)(`Failed to parse ${kind} value: "${raw}"`);
    return n;
  };
}

const readFloat = numberDecoder(DECIMAL, "float");
const readInteger = numberDecoder(INTEGER, "integer");

/** Decimal number (`number | null`). */
export function number<P extends Presence = "optional">(
  at?: string,
  opts: { presence?: P } = {},
): ScalarProducer<number | null, P> {
  return scalar<number | null, P>({ decode: readFloat, ...(at !== undefined ? { at } : {}), ...opts });
}

/** Integer (`number | null`). */
export function integer<P extends Presence = "optional">(
  at?: string,
  opts: { presence?: P } = {},
): ScalarProducer<number | null, P> {
  return scalar<number | null, P>({ decode: readInteger, ...(at !== undefined ? { at } : {}), ...opts });
}

/** `{ value, uom }`; a number without a `uom` warns and is `null`. */
export function measure<P extends Presence = "optional">(
  at?: string,
  opts: { presence?: P } = {},
): MeasureProducer<Measure | null, P> {
  return {
    kind: "measure",
    decode: (text, uom, warn) => {
      const value = readFloat(text, warn);
      if (value === null) return null;
      if (uom === null) {
        warn?.(`Measured value "${text}" has no uom attribute`);
        return null;
      }
      return { value, uom };
    },
    ...(at !== undefined ? { at } : {}),
    ...opts,
  };
}

const CELL: Record<CellType, ColumnParser<unknown>> = {
  number: (raw) => toNumber(raw, DECIMAL),
  integer: (raw) => toNumber(raw, INTEGER),
  string: col.str,
  boolean: col.bool,
};

/**
 * A cell is nil when its text is one of the column's nil values, or, in a numeric
 * column, a number equal to one.
 */
function isNil(raw: string, type: CellType, nils: Array<string>): boolean {
  const text = raw.trim();
  if (nils.includes(text)) return true;
  if (type !== "number" && type !== "integer") return false;
  const n = toNumber(text, DECIMAL);
  return n !== null && nils.some((v) => toNumber(v, DECIMAL) === n);
}

function cellParser(type: CellType, nils: Array<string>, decimal: string): ColumnParser<unknown> {
  const parse = CELL[type];
  const numeric = type === "number" || type === "integer";
  return (raw) => {
    const cell = decimal !== "." && numeric ? raw.replaceAll(decimal, ".") : raw;
    return isNil(cell, type, nils) ? null : parse(cell);
  };
}

/**
 * A separator from its attribute, else the default. A whitespace separator (BHR-GT
 * declares `blockSeparator=" "`) reads back empty, since attribute text is trimmed;
 * an attribute that is present but empty therefore means "any run of whitespace".
 */
function separator(lens: NodeLens, sep: Separator | undefined): string | RegExp | undefined {
  if (!sep) return undefined;
  if (sep.attr) {
    const value = lens.attr(sep.attr);
    if (value) return value;
    if (lens.all(sep.attr).length > 0) return /\s+/;
  }
  return sep.default;
}

function columnSpec(
  lens: NodeLens,
  spec: ColumnsDecoderSpec,
  decimal: string,
): Array<ColumnSpec | null> {
  const cells = spec.columns.map((c) => ({ name: c.name, parse: cellParser(c.type, c.nil ?? [], decimal) }));
  const flags = spec.flags;
  if (!flags) return cells;
  // A flag names its column; one that is not `includeWhen` leaves its position out.
  const byName = new Map(cells.map((c) => [c.name, c]));
  return lens.all(flags.flags).map((flag) => {
    const included = (flag.text() ?? "").toLowerCase() === flags.includeWhen;
    return included ? (byName.get(flag.name() ?? "") ?? null) : null;
  });
}

/** A producer that decodes one CSV-in-XML block as described by `spec`. */
export function columnsDecoder<Row>(spec: ColumnsDecoderSpec): CustomProducer<Array<Row>> {
  return custom<Array<Row>>({
    produce: (lens) => {
      const declared = lens.attr(spec.record.at);
      if (declared !== null && declared !== spec.record.name) {
        // Custom producers have no warning sink yet (see FINDINGS), so this goes to the console.
        console.warn(`CSV block declares record "${declared}", expected "${spec.record.name}"`);
      }
      const decimal = separator(lens, spec.decimalSeparator);
      const rowSeparator = separator(lens, spec.rowSeparator);
      const colSeparator = separator(lens, spec.colSeparator);
      let rows = decodeColumns<Record<string, unknown>>(
        lens.textAt(spec.values),
        columnSpec(lens, spec, typeof decimal === "string" ? decimal : "."),
        {
          ...(rowSeparator !== undefined ? { rowSeparator } : {}),
          ...(typeof colSeparator === "string" ? { colSeparator } : {}),
        },
      );
      const stated = spec.count ? lens.textAt(spec.count) : null;
      if (stated !== null && Number(stated) !== rows.length) {
        console.warn(`CSV block states ${stated} rows, decoded ${rows.length}`);
      }
      if (spec.sortBy) {
        const key = spec.sortBy;
        rows = rows.sort((a, b) => (a[key] as number) - (b[key] as number));
      }
      return rows as Array<Row>;
    },
  });
}


declare const unitBrand: unique symbol;

/**
 * A number in a known unit of measure. At runtime it is a plain `number`; the unit
 * lives in the type, so it shows on hover and `Quantity<"m">` is not assignable to
 * `Quantity<"kPa">`. Arithmetic on it yields a plain `number`.
 */
export type Quantity<U extends string> = number & { readonly [unitBrand]: U };

/**
 * A measure whose unit the XSD fixes: decodes to a bare number in `unit`. A value
 * carrying a different (or no) `uom` warns and yields `null`, so a number is never
 * returned in a unit other than the one its type names.
 */
export function quantity<const U extends string, P extends Presence = "optional">(
  at: string | undefined,
  unit: U,
  opts: { presence?: P } = {},
): MeasureProducer<Quantity<U> | null, P> {
  return {
    kind: "measure",
    decode: (text, uom, warn) => {
      const value = readFloat(text, warn);
      if (value === null) return null;
      if (uom !== unit) {
        warn?.(`Expected unit "${unit}" but found ${uom === null ? "none" : `"${uom}"`} for value "${text}"`);
        return null;
      }
      return value as Quantity<U>;
    },
    ...(at !== undefined ? { at } : {}),
    ...opts,
  };
}

/**
 * Coordinate systems whose axis order is latitude first (EPSG:4258 ETRS89, the CRS
 * of every BRO `standardizedLocation`; EPSG:4326 WGS 84; EPSG:4289 Amersfoort).
 * Their `gml:pos` is swapped so `x` is always easting/longitude, as in GeoJSON and
 * PostGIS. Written into every IR as `bro:latitudeFirst`.
 */
export const LATITUDE_FIRST: ReadonlySet<string> = new Set(["EPSG:4258", "EPSG:4326", "EPSG:4289"]);

/**
 * A GML `Point` location → `{ x, y, epsg }`, with `x` easting/longitude and `y`
 * northing/latitude whatever the CRS's own axis order. The EPSG code is read from
 * `srsName` (on the element or a nested `gml:Point`); null when it or the
 * coordinates are absent or unparseable.
 */
export function gmlLocation(at: string): CustomProducer<Location | null> {
  return custom<Location | null>({
    at,
    produce: (lens) => {
      const srsName = lens.attr("./@srsName") ?? lens.attr(".//gml:Point/@srsName");
      if (!srsName) return null;
      const epsgMatch = /EPSG::?(\d+)/i.exec(srsName);
      const epsg = epsgMatch?.[1] ? `EPSG:${epsgMatch[1]}` : srsName;

      const [first, second] = (lens.textAt(".//gml:pos") ?? "").split(/\s+/).map((t) => toNumber(t, DECIMAL));
      if (first == null || second == null) return null;
      return LATITUDE_FIRST.has(epsg)
        ? { x: second, y: first, epsg }
        : { x: first, y: second, epsg };
    },
  });
}

/** A BRO partial date that gives a reason it is unknown instead of a date. */
export interface VoidReason<R extends string> {
  voidReason: R;
}

/**
 * A BRO partial date: a precision-preserving ISO string (`YYYY`, `YYYY-MM`,
 * `YYYY-MM-DD` or a dateTime), or `{ voidReason }` when BRO states the date is
 * unknown (`onbekend`), or `null` when the element is absent.
 */
export function partialDate<R extends string>(
  at: string,
  voidReasonAt: string,
): CustomProducer<string | VoidReason<R> | null> {
  return custom<string | VoidReason<R> | null>({
    at,
    produce: (lens) => {
      const reason = lens.textAt(voidReasonAt);
      return reason !== null ? { voidReason: reason as R } : parseDate(lens.text());
    },
  });
}
