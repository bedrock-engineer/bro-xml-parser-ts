#!/usr/bin/env npx tsx
/**
 * Copy the object schemas, and the test documents with their expected output, from a
 * bedrock-parsers checkout. bedrock-parsers generates the object schemas from BRO's
 * XSDs; this library only reads them, and must give the same output as its parsers.
 *
 *   schemas/object-schemas/<type>-object.schema.json  ← bro-xml/schemagen/output/object-schemas/
 *   test/conformance/<type>/                          ← bro-xml/testdata/<type>/ (documents and expected output)
 *   schemas/SOURCE.json                               ← the bedrock-parsers commit they came from
 *
 * Usage: npx tsx scripts/sync-object-schemas.ts [types…]   (default: every type the library reads)
 * The checkout is BEDROCK_PARSERS, or else ../bedrock-parsers.
 */
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = path.resolve(process.env["BEDROCK_PARSERS"] ?? path.join(ROOT, "../bedrock-parsers"));
const SCHEMAS = path.join(SOURCE, "bro-xml/schemagen/output/object-schemas");
const TESTDATA = path.join(SOURCE, "bro-xml/testdata");

/** The BRO types the library reads from an object schema. */
const TYPES = ["cpt", "gmw", "bhrgt", "bhrg", "gld"];

/**
 * Test documents that are not copied: every XML element and attribute path in them also
 * occurs in a document that is, so they add size but no coverage. CPT000000200287 (rows
 * out of depth order) and GLD000000030000 (no observations) are kept for what they hold,
 * not for their paths.
 */
const SKIP = new Set([
  "BHR000000336062",
  "BHR000000336085",
  "BHR000000336086",
  "BHR000000336089",
  "BHR000000347394",
  "BHR000000347577",
  "BHR000000351618",
  "BHR000000380390",
  "BHR000000380415",
]);

const types = process.argv.length > 2 ? process.argv.slice(2) : TYPES;
if (!fs.existsSync(SCHEMAS)) throw new Error(`No bedrock-parsers checkout at ${SOURCE}`);

const commit = execFileSync("git", ["-C", SOURCE, "rev-parse", "HEAD"], { encoding: "utf-8" }).trim();
const dirty = execFileSync("git", ["-C", SOURCE, "status", "--porcelain", "bro-xml"], { encoding: "utf-8" }).trim();

const schemasOut = path.join(ROOT, "schemas/object-schemas");
fs.mkdirSync(schemasOut, { recursive: true });
for (const type of types) {
  const name = `${type}-object.schema.json`;
  fs.copyFileSync(path.join(SCHEMAS, name), path.join(schemasOut, name));

  // Only the documents and their expected output: not the corpus archives beside them.
  const testOut = path.join(ROOT, "test/conformance", type);
  fs.rmSync(testOut, { recursive: true, force: true });
  fs.mkdirSync(testOut, { recursive: true });
  for (const file of fs.readdirSync(path.join(TESTDATA, type))) {
    const match = /^(.*?)\.(xml|expected\.json|expected-warnings\.json)$/.exec(file);
    if (match && !SKIP.has(match[1])) {
      fs.copyFileSync(path.join(TESTDATA, type, file), path.join(testOut, file));
    }
  }
  console.log(`${type}: copied the object schema and test documents`);
}

fs.writeFileSync(
  path.join(ROOT, "schemas/SOURCE.json"),
  JSON.stringify({ repository: "bedrock-parsers", commit, uncommittedChanges: dirty !== "" }, null, 2) + "\n",
);
console.log(`from bedrock-parsers ${commit.slice(0, 7)}${dirty ? " (with uncommitted changes)" : ""}`);
