#!/usr/bin/env npx tsx
/**
 * Step 0 — golden output. Parses every fixture of a target with the current TS
 * parser and writes the result to spike/golden/<target>/<dir>__<name>.json. Every
 * later step is diffed against these files.
 *
 * Usage: npx tsx spike/golden.ts [cpt|bhrgt]
 */
import * as fs from "fs";
import * as path from "path";
import { BROParser, XMLAdapter } from "../src/node.js";
import { SPIKE, fixtures, targetFromArgv } from "./targets.js";

const target = targetFromArgv();
const OUT = path.join(SPIKE, "golden", target.key);
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const parser = new BROParser(new XMLAdapter());

for (const [name, file] of fixtures(target)) {
  const parsed = parser.parse(fs.readFileSync(file, "utf-8"));
  const out = path.join(OUT, `${name}.json`);
  fs.writeFileSync(out, JSON.stringify(parsed, null, 2) + "\n", "utf-8");
  console.log(`golden: ${path.relative(process.cwd(), out)}`);
}
