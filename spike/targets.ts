/**
 * The registration types the spike covers. Each script takes a target key as its
 * first argument (default `cpt`).
 */
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { SCHEMA_HOST } from "../scripts/lib/bro-xsd.js";

export const SPIKE = path.dirname(fileURLToPath(import.meta.url));

export interface Target {
  key: string;
  xsd: string;
  /** Fixture directories under test/fixtures. */
  fixtures: Array<string>;
  producerConst: string;
}

/**
 * Non-BRO namespaces the XSD walk descends into: BRO's own restricted profiles of
 * O&M, WaterML2, GML, SWE and ISO 19139 (schema.broservices.nl/profile/...).
 */
export const PROFILE_PREFIXES = ["om", "wml2", "gml", "swe", "gmd", "gco"];

export const TARGETS: Record<string, Target> = {
  cpt: {
    key: "cpt",
    xsd: `https://${SCHEMA_HOST}/xsd/dscpt/1.1/dscpt-messages.xsd`,
    fixtures: ["cpt"],
    producerConst: "CPT_PRODUCER",
  },
  bhrgt: {
    key: "bhrgt",
    xsd: `https://${SCHEMA_HOST}/xsd/dsbhr-gt/2.1/dsbhr-gt-messages.xsd`,
    fixtures: ["bhr-gt", "BHR-GT-BMA"],
    producerConst: "BORE_PRODUCER",
  },
  bhrg: {
    key: "bhrg",
    xsd: `https://${SCHEMA_HOST}/xsd/dsbhrg/3.1/dsbhr-g-messages.xsd`,
    fixtures: ["bhr-g"],
    producerConst: "BHRG_PRODUCER",
  },
  gmw: {
    key: "gmw",
    xsd: `https://${SCHEMA_HOST}/xsd/dsgmw/1.1/dsgmw-messages.xsd`,
    fixtures: ["gmw"],
    producerConst: "GMW_PRODUCER",
  },
  gld: {
    key: "gld",
    xsd: `https://${SCHEMA_HOST}/xsd/dsgld/1.0/dsgld-messages.xsd`,
    fixtures: ["gld"],
    producerConst: "GLD_PRODUCER",
  },
};

export function targetFromArgv(): Target {
  const key = process.argv[2] ?? "cpt";
  const target = TARGETS[key];
  if (!target) throw new Error(`Unknown target "${key}" (known: ${Object.keys(TARGETS).join(", ")})`);
  return target;
}

/** Every fixture of a target as [golden name, absolute path]. */
export function fixtures(target: Target): Array<[string, string]> {
  return target.fixtures.flatMap((dir) => {
    const abs = path.join(SPIKE, "../test/fixtures", dir);
    return fs
      .readdirSync(abs)
      .filter((f) => f.endsWith(".xml"))
      .map((f): [string, string] => [`${dir}__${f.replace(/\.xml$/, "")}`, path.join(abs, f)]);
  });
}
