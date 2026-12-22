/**
 * What every entry point exports besides its parse functions, which each binds to
 * its own XML adapter.
 */

export { SCHEMAS, SUPPORTED_VERSIONS } from "./parser.js";
export type { ParseMethod } from "./parser.js";
export type { SelectOptions, SelectedData, DataOf, SelectedOf } from "./object-schema/entry.js";
export type { ObjectSchema, ObjectOf } from "./object-schema/schema.js";

export type {
  EntryData,
  CPTData,
  BHRGTData,
  BHRGData,
  GMWData,
  GLDData,
  BROData,
  BROType,
  ParseMeta,
  RegistrationHistory,
  BROParseErrorCode,
} from "./types/index.js";
export { BROParseError } from "./types/index.js";

// The types generated from the object schemas: one interface per object, named
// after its XSD type, under the type's namespace (`CPT.DeliveredLocation`).
// The unit BRO fixes for each number, in the shape of the data.
export { CPT_UNITS } from "./object-schema/generated/cpt.js";
export { GMW_UNITS } from "./object-schema/generated/gmw.js";
export { BHRGT_UNITS } from "./object-schema/generated/bhrgt.js";
export { BHRG_UNITS } from "./object-schema/generated/bhrg.js";
export { GLD_UNITS } from "./object-schema/generated/gld.js";

export type { CPTObject } from "./object-schema/generated/cpt.js";
export type * as CPT from "./object-schema/generated/cpt.js";
export type { GMWObject } from "./object-schema/generated/gmw.js";
export type * as GMW from "./object-schema/generated/gmw.js";
export type { BHRGTObject } from "./object-schema/generated/bhrgt.js";
export type * as BHRGT from "./object-schema/generated/bhrgt.js";
export type { BHRGObject } from "./object-schema/generated/bhrg.js";
export type * as BHRG from "./object-schema/generated/bhrg.js";
export type { GLDObject } from "./object-schema/generated/gld.js";
export type * as GLD from "./object-schema/generated/gld.js";
export type { Mask, Selected } from "./object-schema/select.js";
export type { Coded, Location, Measure, VoidReason } from "./object-schema/values.js";
