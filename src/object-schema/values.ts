/** The values that the object schemas' leaves read into, for the generated types. */

/**
 * A location from a GML point: `x` and `y` in the CRS that `epsg` names (easting
 * and northing for RD, longitude and latitude for ETRS89 and WGS84).
 */
export interface Location {
  x: number;
  y: number;
  epsg: string;
}

/**
 * A BRO coded value: the `code` text plus the `codeSpace` domain URI that the XML
 * carries as a `codeSpace` attribute (e.g. `urn:bro:cpt:QualityClass`).
 *
 * First-class data, so the domain is never guessed from a field name — the
 * `describe` helper in the `/reference-codes` subpath resolves it correctly by
 * `codeSpace`.
 */
export interface Coded {
  code: string;
  codeSpace: string;
}

/**
 * A number with the unit of measure the XML gives as its `uom` attribute, for a
 * field whose unit BRO does not fix. Where BRO fixes the unit, a field is a plain
 * number in that unit instead.
 */
export interface Measure {
  value: number;
  uom: string;
}

/** A BRO partial date that gives the reason it is unknown instead of a date. */
export interface VoidReason<R extends string = string> {
  voidReason: R;
}
