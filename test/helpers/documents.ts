/**
 * The test documents: real BRO documents in test/conformance/<type>/, each with the
 * output bedrock-parsers gives for it. Every test that parses a real document reads it
 * from here.
 */
import { readdirSync, readFileSync, existsSync } from "fs";
import { join } from "path";
import { parseCPT, parseGMW, parseBHRGT, parseBHRG, parseGLD } from "@/xmldom";
import type { BROData } from "@/types";

const CONFORMANCE = join(__dirname, "../conformance");

/** The parse function of each BRO type, by the folder its documents are in. */
export const TYPES: Record<string, (xml: string) => BROData> = {
  cpt: (xml) => parseCPT(xml),
  gmw: (xml) => parseGMW(xml),
  bhrgt: (xml) => parseBHRGT(xml),
  bhrg: (xml) => parseBHRG(xml),
  gld: (xml) => parseGLD(xml),
};

/** The names of the documents of a type, without `.xml`. */
export const documents = (type: string): Array<string> =>
  readdirSync(join(CONFORMANCE, type))
    .filter((f) => f.endsWith(".xml"))
    .map((f) => f.replace(/\.xml$/, ""));

export const readDocument = (type: string, name: string): string =>
  readFileSync(join(CONFORMANCE, type, `${name}.xml`), "utf-8");

const json = (path: string): unknown => JSON.parse(readFileSync(path, "utf-8"));

/** The object bedrock-parsers gives for a document, and its warnings. */
export const expected = (type: string, name: string): { object: unknown; warnings: unknown } => {
  const base = join(CONFORMANCE, type, name);
  return {
    object: json(`${base}.expected.json`),
    warnings: existsSync(`${base}.expected-warnings.json`)
      ? json(`${base}.expected-warnings.json`)
      : [],
  };
};
