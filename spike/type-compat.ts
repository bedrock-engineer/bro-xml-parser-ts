/**
 * Step 3 — type check of what the IR-generated producers infer. The output now
 * follows the XSD, so it is no longer compared with the current `*Data` types
 * (spike/diff.ts lists every difference); this checks that units are enforced.
 *
 * Usage: npx tsc -p spike/tsconfig.json
 */
import type { Produced } from "../src/core/producer.js";
import type { BORE_PRODUCER } from "./out/bhrgt-schema.from-ir.js";
import type { Quantity } from "./decoders.js";

declare const bhrgtFromIr: Produced<typeof BORE_PRODUCER>;

// The unit is in the type: the boring's final depth is metres, its stress values kPa.
type Boring = NonNullable<typeof bhrgtFromIr.boring>;
export const finalDepth: Quantity<"m"> | null = bhrgtFromIr.boring!.finalDepthBoring;
// @ts-expect-error -- metres are not kilopascals
export const wrongUnit: Quantity<"kPa"> | null = bhrgtFromIr.boring!.finalDepthBoring;
// @ts-expect-error -- a plain number has no unit, so it cannot pose as a quantity
export const unitless: Boring["finalDepthBoring"] = 12.5;
// Arithmetic works and yields a plain number.
export const inCentimetres: number = (bhrgtFromIr.boring!.finalDepthBoring ?? 0) * 100;
