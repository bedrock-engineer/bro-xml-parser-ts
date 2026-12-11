#!/usr/bin/env npx tsx
/**
 * Step 3 — can the TS side live off the IR? Reads spike/ir/<target>.schema.json
 * only (no XSD, no curation TS) and writes spike/out/<target>-schema.from-ir.ts:
 * producers like src/schemas/*-schema.ts. Types are inferred from the producers,
 * as in src/; only the flat CSV row types are emitted, from the IR's row `$defs`.
 *
 * Usage: npx tsx spike/ir-to-ts.ts [cpt|bhrgt]
 */
import * as fs from "fs";
import * as path from "path";
import { IR_FORMAT, type Decode } from "./ir/vocabulary.js";
import { SPIKE, targetFromArgv } from "./targets.js";

const target = targetFromArgv();
const OUT = path.join(SPIKE, "out");
fs.mkdirSync(OUT, { recursive: true });

type Schema = Record<string, unknown>;
const ir = JSON.parse(
  fs.readFileSync(path.join(SPIKE, `ir/${target.key}.schema.json`), "utf-8"),
) as Schema;
const major = (v: unknown) => String(v).split(".")[0];
if (major(ir["bro:format"]) !== major(IR_FORMAT)) {
  throw new Error(`IR format ${String(ir["bro:format"])} is not supported; this generator reads ${IR_FORMAT}`);
}

const used = new Set<string>();
let usesQuantityType = false;
const rowTypes = new Set<string>();

/** `, { presence: "…" }` for a non-default presence, else nothing. */
function presenceOf(s: Schema): string | undefined {
  const p = s["bro:presence"] as string | undefined;
  return p && p !== "optional" ? p : undefined;
}

/** The `voidReason` literals, from the IR's `VoidReason` def (the XSD enumeration). */
function voidReasonType(): string {
  const def = (ir["$defs"] as Record<string, Schema>)["VoidReason"] as Schema;
  const values = ((def["properties"] as Record<string, Schema>)["voidReason"] as Schema)["enum"] as Array<string>;
  return values.map((v) => JSON.stringify(v)).join(" | ");
}

function leafExpr(s: Schema): string {
  const decode = s["bro:decode"] as Decode;
  const voidReasonAt = s["bro:voidReason"] as string | undefined;
  if (voidReasonAt) {
    used.add("partialDate");
    return `partialDate<${voidReasonType()}>(${JSON.stringify(s["bro:at"])}, ${JSON.stringify(voidReasonAt)})`;
  }
  used.add(decode);
  const at = s["bro:at"] as string | undefined;
  const presence = presenceOf(s);
  const unit = s["bro:unit"] as string | undefined;
  const needsAt = presence !== undefined || unit !== undefined;
  const args = [
    at ? JSON.stringify(at) : needsAt ? "undefined" : "",
    unit ? JSON.stringify(unit) : "",
    presence ? `{ presence: "${presence}" }` : "",
  ]
    .filter(Boolean)
    .join(", ");
  return `${decode}(${args})`;
}

function decoderExpr(s: Schema): string {
  const ref = (s["items"] as Schema)["$ref"] as string;
  const row = ref.replace("#/$defs/", "");
  rowTypes.add(row);
  used.add("columnsDecoder");
  return `columnsDecoder<${row}>(${JSON.stringify(s["bro:decoder"])})`;
}

function fieldsExpr(s: Schema, indent: string): string {
  const props = s["properties"] as Record<string, Schema>;
  return Object.entries(props)
    .map(([name, p]) => `${indent}${/^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name)}: ${expr(p, indent)},`)
    .join("\n");
}

function objectExpr(s: Schema, indent: string, at: string | undefined): string {
  used.add("object");
  const presence = presenceOf(s);
  const head = [at ? `at: ${JSON.stringify(at)}` : "", presence ? `presence: "${presence}"` : ""]
    .filter(Boolean)
    .map((p) => `${p}, `)
    .join("");
  return `object({ ${head}fields: {\n${fieldsExpr(s, indent + "  ")}\n${indent}} })`;
}

function isObject(s: Schema): boolean {
  const t = s["type"];
  return t === "object" || (Array.isArray(t) && t.includes("object"));
}

function expr(s: Schema, indent: string): string {
  if (s["bro:decoder"]) return decoderExpr(s);
  if (s["bro:decode"]) return leafExpr(s);
  if (s["type"] === "array") {
    used.add("array");
    const items = s["items"] as Schema;
    const item = isObject(items) ? objectExpr(items, indent, undefined) : leafExpr(items);
    const presence = presenceOf(s);
    const tail = presence ? `, presence: "${presence}"` : "";
    return `array({ each: ${JSON.stringify(s["bro:each"])}, item: ${item}${tail} })`;
  }
  if (isObject(s)) return objectExpr(s, indent, s["bro:at"] as string | undefined);
  throw new Error(`Unhandled IR node: ${JSON.stringify(s).slice(0, 120)}`);
}

/** A CSV row type from its `$defs` entry: flat cell columns, keyed when required. */
function rowType(name: string): string {
  const def = (ir["$defs"] as Record<string, Schema>)[name];
  if (!def) throw new Error(`No $defs/${name}`);
  const required = new Set((def["required"] as Array<string> | undefined) ?? []);
  const cols = Object.entries(def["properties"] as Record<string, Schema>).map(([col, s]) => {
    const unit = s["bro:unit"] as string | undefined;
    if (unit) usesQuantityType = true;
    const types = (s["type"] as Array<string>).map((t) =>
      t === "null" ? t : unit ? `Quantity<${JSON.stringify(unit)}>` : t === "integer" ? "number" : t,
    );
    return `  ${col}${required.has(col) ? "" : "?"}: ${types.join(" | ")};`;
  });
  return `export type ${name} = {\n${cols.join("\n")}\n};`;
}

const fields = fieldsExpr(ir, "    ");
// The spike's own leaves; `number`, `integer` and `measure` read numbers strictly.
const spikeLeaves = ["columnsDecoder", "gmlLocation", "integer", "measure", "number", "partialDate", "quantity"];
const combinators = [...used].filter((c) => !spikeLeaves.includes(c)).sort();
const spikeDecoders = spikeLeaves.filter((d) => used.has(d));
// Rendered first: rendering the row types decides whether `Quantity` is imported.
const rowTypeSource = [...rowTypes].sort().map(rowType).join("\n\n");
const source = `/**
 * ${target.key.toUpperCase()} producers — GENERATED by spike/ir-to-ts.ts from spike/ir/${target.key}.schema.json.
 * Do not edit by hand.
 */

import { ${combinators.join(", ")} } from "../../src/core/producer.js";
${spikeDecoders.length ? `import { ${spikeDecoders.join(", ")} } from "../decoders.js";\n` : ""}${usesQuantityType ? 'import type { Quantity } from "../decoders.js";\n' : ""}
${rowTypeSource}

export const ${target.producerConst} = object({
  fields: {
${fields}
  },
});
`;
const out = path.join(OUT, `${target.key}-schema.from-ir.ts`);
fs.writeFileSync(out, source, "utf-8");
console.log(`producers: wrote ${path.relative(process.cwd(), out)}`);
