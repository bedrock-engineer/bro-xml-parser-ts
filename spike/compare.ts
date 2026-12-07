#!/usr/bin/env npx tsx
/**
 * Step 3 — runtime check. Parses every fixture of a target with the producers
 * generated from the IR and deep-compares the result (and warnings) with the
 * golden output.
 *
 * Usage: npx tsx spike/compare.ts [cpt|bhrgt]
 */
import * as fs from "fs";
import * as path from "path";
import { isDeepStrictEqual } from "util";
import { NodeXMLAdapter } from "../src/adapters/node-adapter.js";
import { SchemaParser } from "../src/core/schema-parser.js";
import { BRO_NAMESPACES } from "../src/namespaces.js";
import type { Producer } from "../src/core/producer.js";
import { SPIKE, fixtures, targetFromArgv } from "./targets.js";

const target = targetFromArgv();
const GOLDEN = path.join(SPIKE, "golden", target.key);
const generated = (await import(`./out/${target.key}-schema.from-ir.js`)) as Record<string, unknown>;
const PRODUCER = generated[target.producerConst] as Producer<unknown>;

const adapter = new NodeXMLAdapter();
const parser = new SchemaParser(adapter, BRO_NAMESPACES);

let quantities = 0;

/** A golden `{ value, uom }` against an IR quantity (a bare number in the IR's unit). */
function isMeasure(v: unknown): v is { value: number; uom: string } {
  return typeof v === "object" && v !== null && Object.keys(v).sort().join() === "uom,value";
}

/**
 * First differing path between two JSON values, for a readable failure. A golden
 * measure equals an IR quantity with the same number: the quantity decoder only
 * yields a number when the document's `uom` is the XSD's fixed unit.
 */
function firstDiff(a: unknown, b: unknown, at = ""): string | null {
  if (isMeasure(a) && typeof b === "number" && a.value === b) {
    quantities++;
    return null;
  }
  if (isDeepStrictEqual(a, b)) return null;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) {
    return `${at || "/"}: golden ${JSON.stringify(a)?.slice(0, 80)} ≠ ir ${JSON.stringify(b)?.slice(0, 80)}`;
  }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    const d = firstDiff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${at}/${k}`);
    if (d) return d;
  }
  // Every key matched (some only as measure ≈ quantity).
  return null;
}

let failures = 0;
for (const [file, xml] of fixtures(target)) {
  const doc = adapter.parseXML(fs.readFileSync(xml, "utf-8"));
  const { value, warnings } = parser.produce(doc, PRODUCER, "dispatchDocument");
  const { dataType: _dataType, meta, ...golden } = JSON.parse(
    fs.readFileSync(path.join(GOLDEN, `${file}.json`), "utf-8"),
  );
  // JSON round-trip so `undefined` keys drop exactly as they did in the golden file.
  const diff = firstDiff(golden, JSON.parse(JSON.stringify(value)));
  const warnDiff = isDeepStrictEqual(meta.warnings, warnings) ? null : `warnings ${JSON.stringify(warnings)}`;
  if (diff || warnDiff) {
    failures++;
    console.log(`FAIL  ${file}\n      ${diff ?? warnDiff}`);
  } else {
    console.log(`same  ${file}`);
  }
}
console.log(`(${quantities} measures compared as quantities)`);
process.exitCode = failures ? 1 : 0;
