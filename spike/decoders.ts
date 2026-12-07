/**
 * The TS runtime for the IR's `bro:decoder` specs. One generic implementation
 * replaces the hand-written CPT measurement and dissipation producers in
 * src/schemas/cpt-curation.ts; every other language would implement the same spec.
 */
import { custom, type CustomProducer, type MeasureProducer, type NodeLens, type Presence } from "../src/core/producer.js";
import { parseDate, parseFloat } from "../src/decoders/type-decoders.js";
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

const CELL: Record<CellType, ColumnParser<unknown>> = {
  number: col.num,
  integer: col.int,
  string: col.str,
  boolean: col.bool,
};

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
  const numeric = (type: CellType) => type === "number" || type === "integer";
  const cells = spec.columns.map((c) => ({
    name: c.name,
    parse:
      decimal !== "." && numeric(c.type)
        ? (raw: string) => CELL[c.type](raw.replaceAll(decimal, "."))
        : CELL[c.type],
  }));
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
      const value = parseFloat(text, warn);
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

      const [first, second] = (lens.textAt(".//gml:pos") ?? "").split(/\s+/).map(Number);
      if (first === undefined || second === undefined || isNaN(first) || isNaN(second)) return null;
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
