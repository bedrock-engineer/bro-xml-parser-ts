#!/usr/bin/env npx tsx
/**
 * Step 2 — does the IR describe reality? Validates every golden output of a
 * target (minus the non-produced `dataType`/`meta`) against its IR, and checks
 * that the vocabulary catches a misspelled keyword.
 *
 * With `out` as second argument it validates the IR producers' own output
 * (spike/out/<target>, from produce.ts) instead of the golden output.
 *
 * Usage: npx tsx spike/validate.ts [cpt|bhrgt|gld] [out]
 */
import * as fs from "fs";
import * as path from "path";
import Ajv2020 from "ajv/dist/2020.js";
import { addBroVocabulary } from "./ir/vocabulary.js";
import { SPIKE, targetFromArgv } from "./targets.js";

const target = targetFromArgv();
const ir = JSON.parse(fs.readFileSync(path.join(SPIKE, `ir/${target.key}.schema.json`), "utf-8"));
const goldenDir = path.join(SPIKE, process.argv[3] === "out" ? "out" : "golden", target.key);

const ajv = addBroVocabulary(new Ajv2020({ strict: true, allErrors: true }));
const validate = ajv.compile(ir);

let failures = 0;
for (const file of fs.readdirSync(goldenDir)) {
  const { dataType: _dataType, meta: _meta, warnings: _warnings, ...produced } = JSON.parse(
    fs.readFileSync(path.join(goldenDir, file), "utf-8"),
  );
  if (validate(produced)) {
    console.log(`ok    ${file}`);
  } else {
    failures++;
    console.log(`FAIL  ${file}`);
    for (const e of validate.errors ?? []) {
      console.log(`      ${e.instancePath || "/"} ${e.message} ${JSON.stringify(e.params)}`);
    }
  }
}

// The vocabulary must reject a typo'd keyword (strict mode) and a bad keyword value.
for (const [label, broken] of [
  ["misspelled keyword", { type: "string", "bro:dekode": "text" }],
  ["unknown decode", { type: "string", "bro:decode": "txt" }],
] as const) {
  try {
    addBroVocabulary(new Ajv2020({ strict: true })).compile(broken);
    failures++;
    console.log(`FAIL  vocabulary accepted ${label}`);
  } catch (e) {
    console.log(`ok    vocabulary rejects ${label}: ${(e as Error).message.split("\n")[0]}`);
  }
}

process.exitCode = failures ? 1 : 0;
