#!/usr/bin/env npx tsx
/**
 * Parse every fixture of a target with the IR-generated producers and write the
 * output to spike/out/<target>/<dir>__<name>.json. For a target whose IR
 * deliberately departs from the current parser (GLD follows the XSD), this output
 * is what `validate.ts <target> out` checks and what gets diffed by eye.
 *
 * Usage: npx tsx spike/produce.ts [cpt|bhrgt|gld]
 */
import * as fs from "fs";
import * as path from "path";
import { NodeXMLAdapter } from "../src/adapters/node-adapter.js";
import { SchemaParser } from "../src/core/schema-parser.js";
import { BRO_NAMESPACES } from "../src/namespaces.js";
import type { Producer } from "../src/core/producer.js";
import { SPIKE, fixtures, targetFromArgv } from "./targets.js";

const target = targetFromArgv();
const OUT = path.join(SPIKE, "out", target.key);
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const generated = (await import(`./out/${target.key}-schema.from-ir.js`)) as Record<string, unknown>;
const PRODUCER = generated[target.producerConst] as Producer<unknown>;

const adapter = new NodeXMLAdapter();
const parser = new SchemaParser(adapter, BRO_NAMESPACES);
for (const [name, xml] of fixtures(target)) {
  const doc = adapter.parseXML(fs.readFileSync(xml, "utf-8"));
  const { value, warnings } = parser.produce(doc, PRODUCER, "dispatchDocument");
  fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify({ ...(value as object), warnings }, null, 2) + "\n");
  console.log(`produced: ${name} (${warnings.length} warnings)`);
}
