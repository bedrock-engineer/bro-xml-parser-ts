/**
 * Entry point for runtimes without a native DOM: Node.js, Cloudflare Workers, Deno
 *
 * Reads with @xmldom/xmldom and the pure-JS `xpath` package; install both. The bare
 * package name resolves here under the `workerd`, `deno` and `node` export
 * conditions; import `@bedrock-engineer/bro-xml-parser/xmldom` to choose it yourself,
 * for example in a Web Worker, which bundlers build with the `browser` condition
 * but which has no `DOMParser`.
 *
 * Usage:
 * ```typescript
 * import { parseCPT } from '@bedrock-engineer/bro-xml-parser';
 *
 * const cpt = parseCPT(xmlString);
 * ```
 */

import { adapter } from "./adapters/xmldom-adapter.js";
import { bind, detecting } from "./parser.js";
import { CPT_SCHEMA } from "./object-schema/generated/cpt.js";
import { BHRGT_SCHEMA } from "./object-schema/generated/bhrgt.js";
import { BHRG_SCHEMA } from "./object-schema/generated/bhrg.js";
import { GMW_SCHEMA } from "./object-schema/generated/gmw.js";
import { GLD_SCHEMA } from "./object-schema/generated/gld.js";

export * from "./exports.js";

/**
 * Parse a BRO-XML document of any BRO type the library reads, detecting its BRO
 * type from its namespace. It needs the object schemas of all five types.
 *
 * @throws {BROParseError} `MISSING_NAMESPACE`, or `UNKNOWN_BRO_TYPE` for a
 *   namespace of no BRO type the library reads
 *
 * @example
 * ```typescript
 * const data = parse(xmlString);
 * switch (data.broType) {
 *   case 'CPT':
 *     console.log(data.conePenetrometerSurvey.trajectory.finalDepth);
 *     break;
 *   case 'BHR-GT':
 *   case 'BHR-G':
 *     console.log(data.boring.finalDepthBoring);
 *     break;
 * }
 * ```
 */
export const parse = /*#__PURE__*/ detecting(adapter);

/** Parse a CPT (cone penetration test). */
export const parseCPT = /*#__PURE__*/ bind(adapter, CPT_SCHEMA);

/** Parse a BHR-GT (geotechnical borehole): the borehole, its sample description and its laboratory analysis. */
export const parseBHRGT = /*#__PURE__*/ bind(adapter, BHRGT_SCHEMA);

/** Parse a BHR-G (geological borehole). */
export const parseBHRG = /*#__PURE__*/ bind(adapter, BHRG_SCHEMA);

/** Parse a GMW (groundwater monitoring well). */
export const parseGMW = /*#__PURE__*/ bind(adapter, GMW_SCHEMA);

/**
 * Parse a GLD (groundwater level research). A GLD can be very large (years of
 * measurements): request a bounded period from the BRO API, or `select` what you
 * need.
 */
export const parseGLD = /*#__PURE__*/ bind(adapter, GLD_SCHEMA);
