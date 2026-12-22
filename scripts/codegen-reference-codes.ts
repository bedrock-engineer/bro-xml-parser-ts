#!/usr/bin/env npx tsx
/**
 * Codegen script for BRO reference codes
 *
 * Fetches all reference code domains from the BRO API and generates
 * TypeScript files with code lookups and descriptions.
 *
 * Usage:
 *   npx tsx scripts/codegen-reference-codes.ts
 *   # or
 *   npm run codegen:reference-codes
 */

import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const BRO_API_BASE = "https://publiek.broservices.nl/bro/refcodes/v1";
const OUTPUT_DIR = path.join(__dirname, "../src/reference-codes");

/**
 * Supported schema versions - must match src/core/version-detector.ts
 */
const SUPPORTED_VERSIONS: Record<string, string> = {
  CPT: "1.1",
  "BHR-GT": "2.1",
  "BHR-G": "3.1",
  GMW: "1.1",
  GLD: "1.0",
};

/**
 * Map URN prefixes to data types for version selection
 */
const URN_PREFIX_TO_DATATYPE: Record<string, string | null> = {
  "urn:bro:cpt:": "CPT",
  "urn:bro:bhrgt:": "BHR-GT",
  "urn:bro:bhrg:": "BHR-G",
  "urn:bro:bhrgcommon:": "BHR-G",
  "urn:bro:gmw:": "GMW",
  "urn:bro:gld:": "GLD",
  "urn:bro:": null, // Common codes - use latest
};

/**
 * Domains to generate (filtered from all available domains).
 *
 * The per-type prefixes plus the shared common domains — those written
 * `urn:bro:<CapitalizedName>` with no sub-namespace segment (e.g.
 * `urn:bro:CoordinateTransformation`). The common ones are load-bearing:
 * coded elements like `brocom:coordinateTransformation` carry a shared domain,
 * and omitting them left `describe` unable to resolve those codes.
 */
const INCLUDED_DOMAIN_PREFIXES = [
  "urn:bro:cpt:",
  "urn:bro:bhrgt:",
  "urn:bro:bhrg:",
  "urn:bro:bhrgcommon:",
  "urn:bro:gmw:",
  "urn:bro:gld:",
];

/** A shared common domain: `urn:bro:` directly followed by a capitalized name. */
function isCommonDomain(uri: string): boolean {
  return /^urn:bro:[A-Z]/.test(uri);
}

function isIncludedDomain(uri: string): boolean {
  return INCLUDED_DOMAIN_PREFIXES.some((prefix) => uri.startsWith(prefix)) || isCommonDomain(uri);
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface RefCode {
  code: string;
  description: string;
  imbro: string;
  imbroA: string;
}

interface RefDomainVersion {
  majorVersion: number;
  minorVersion: number;
  refCodes: RefCode[];
}

interface RefDomainResponse {
  name: string;
  refDomainVersions: RefDomainVersion[];
}

interface DomainInfo {
  uri: string;
  name: string;
  description?: string;
}

// ---------------------------------------------------------------------------
// API Functions
// ---------------------------------------------------------------------------

async function fetchDomains(): Promise<DomainInfo[]> {
  const response = await fetch(`${BRO_API_BASE}/domains`);
  if (!response.ok) {
    throw new Error(`Failed to fetch domains: ${response.status}`);
  }
  const data = await response.json();
  return data.refDomains || [];
}

async function fetchDomainCodes(urn: string): Promise<RefDomainResponse | null> {
  const url = `${BRO_API_BASE}/codes?domain=${encodeURIComponent(urn)}`;
  const response = await fetch(url);

  if (response.status === 204) {
    // No content - domain exists but has no codes
    return null;
  }

  if (!response.ok) {
    throw new Error(`Failed to fetch codes for ${urn}: ${response.status}`);
  }

  return response.json();
}

// ---------------------------------------------------------------------------
// Version Selection
// ---------------------------------------------------------------------------

function getDataTypeForUrn(urn: string): string | null {
  for (const [prefix, dataType] of Object.entries(URN_PREFIX_TO_DATATYPE)) {
    if (urn.startsWith(prefix)) {
      return dataType;
    }
  }
  return null;
}

function getTargetVersion(urn: string): { major: number; minor: number } | null {
  const dataType = getDataTypeForUrn(urn);
  if (!dataType) return null;

  const versionStr = SUPPORTED_VERSIONS[dataType];
  if (!versionStr) return null;

  const [major, minor] = versionStr.split(".").map(Number);
  return { major, minor };
}

function selectVersionCodes(domain: RefDomainResponse, urn: string): RefCode[] {
  const versions = domain.refDomainVersions;
  if (!versions || versions.length === 0) return [];

  const target = getTargetVersion(urn);

  if (target) {
    // Find exact version match or closest lower version
    const sorted = [...versions].sort((a, b) => {
      if (a.majorVersion !== b.majorVersion) {
        return b.majorVersion - a.majorVersion;
      }
      return b.minorVersion - a.minorVersion;
    });

    // Find version <= target
    const match = sorted.find(
      (v) =>
        v.majorVersion < target.major ||
        (v.majorVersion === target.major && v.minorVersion <= target.minor),
    );

    if (match) {
      return match.refCodes;
    }
  }

  // Fallback: use latest version
  const latest = versions.reduce((a, b) => {
    if (a.majorVersion !== b.majorVersion) {
      return a.majorVersion > b.majorVersion ? a : b;
    }
    return a.minorVersion > b.minorVersion ? a : b;
  });

  return latest.refCodes;
}

// ---------------------------------------------------------------------------
// Code Generation
// ---------------------------------------------------------------------------

function extractUrnParts(urn: string): { prefix: string; name: string } {
  // urn:bro:bhrgt:GeotechnicalSoilName -> { prefix: 'bhrgt', name: 'GeotechnicalSoilName' }
  const parts = urn.split(":");
  const name = parts.pop() || "unknown";
  const prefix = parts.pop() || "";
  return { prefix, name };
}

function urnToFileName(urn: string): string {
  // urn:bro:bhrgt:GeotechnicalSoilName -> bhrgt-geotechnical-soil-name.ts
  const { prefix, name } = extractUrnParts(urn);
  return toKebabCase(prefix) + "-" + toKebabCase(name) + ".ts";
}

function urnToConstName(urn: string): string {
  // urn:bro:bhrgt:GeotechnicalSoilName -> BHRGT_GEOTECHNICAL_SOIL_NAME_CODES
  const { prefix, name } = extractUrnParts(urn);
  return toScreamingSnakeCase(prefix) + "_" + toScreamingSnakeCase(name) + "_CODES";
}

function toKebabCase(str: string): string {
  return str
    .replace(/([a-z])([A-Z])/g, "$1-$2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1-$2")
    .toLowerCase();
}

function toScreamingSnakeCase(str: string): string {
  return str
    .replace(/([a-z])([A-Z])/g, "$1_$2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1_$2")
    .toUpperCase();
}

function escapeString(str: string): string {
  return str.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n");
}

function isValidIdentifier(str: string): boolean {
  return /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(str);
}

function formatKey(key: string): string {
  return isValidIdentifier(key) ? key : `'${key}'`;
}

function generateFile(urn: string, codes: RefCode[]): string {
  const constName = urnToConstName(urn);
  const domainName = urn.split(":").pop() || "Unknown";

  // Some BRO codes carry a null description (e.g. gmw CoordTransformation,
  // EventName). Skip those: with no description `describe` returns null and the
  // UI falls back to prettifying the code, which is the right behaviour anyway.
  const codeEntries = codes
    .filter((c) => c.description != null)
    .map((c) => `  ${formatKey(c.code)}: '${escapeString(c.description)}',`)
    .join("\n");

  return `/**
 * ${domainName} code descriptions from the official BRO reference.
 *
 * Keyed by code; resolve a {@link Coded} value's description with \`describe\`
 * rather than importing this table directly.
 *
 * @generated from ${urn}
 * @see https://publiek.broservices.nl/bro/refcodes/v1/codes?domain=${encodeURIComponent(urn)}
 */

export const ${constName}: Record<string, string> = {
${codeEntries}
};
`;
}

/**
 * The `CODES_BY_DOMAIN` index that `describe` looks up: full domain URI (the
 * value of an element's `codeSpace`) -> its code->description table.
 */
function generateCodesByDomainFile(domains: Array<{ uri: string; fileName: string }>): string {
  const imports = domains
    .map((d) => {
      const constName = urnToConstName(d.uri);
      const moduleName = d.fileName.replace(".ts", ".js");
      return `import { ${constName} } from "./${moduleName}";`;
    })
    .join("\n");

  const entries = domains
    .map((d) => `  "${d.uri}": ${urnToConstName(d.uri)},`)
    .join("\n");

  return `/**
 * Reference code tables indexed by their full BRO domain URI.
 *
 * The URI is exactly the value a coded element carries in its \`codeSpace\`
 * attribute, so \`describe(coded)\` is a direct two-step lookup with no
 * field-name guessing — the crosswalk this replaces.
 *
 * @generated
 */

${imports}

export const CODES_BY_DOMAIN: Record<string, Record<string, string>> = {
${entries}
};
`;
}

function generateIndexFile(domains: Array<{ uri: string; fileName: string }>): string {
  const exports = domains
    .map((d) => {
      const constName = urnToConstName(d.uri);
      const moduleName = d.fileName.replace(".ts", ".js");
      return `export { ${constName} } from './${moduleName}';`;
    })
    .join("\n");

  return `/**
 * BRO Reference Codes
 *
 * Official code lists from the BRO (Basisregistratie Ondergrond) reference API.
 * These provide human-readable descriptions for coded values in BRO XML files.
 *
 * Resolve a value with \`describe(coded)\`; the per-domain \`*_CODES\` tables and
 * the \`CODES_BY_DOMAIN\` index are exported for advanced use.
 *
 * @generated
 * @see https://publiek.broservices.nl/bro/refcodes/v1/domains
 */

export { describe, prettifyBroCode } from "./describe.js";
export { CODES_BY_DOMAIN } from "./codes-by-domain.js";

${exports}
`;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  console.log("Fetching BRO reference code domains...\n");

  const allDomains = await fetchDomains();
  console.log(`Found ${allDomains.length} total domains\n`);

  // Filter to included prefixes + shared common domains
  const includedDomains = allDomains.filter((d) => d.uri && isIncludedDomain(d.uri));
  console.log(`Filtered to ${includedDomains.length} relevant domains\n`);

  // Fetch and render every table before touching the output directory: an error
  // anywhere stops the run with the existing tables intact, instead of leaving
  // the domain out (and its table deleted) while the rest are written.
  const generated: Array<{ uri: string; fileName: string; content: string }> = [];
  let totalCodes = 0;

  for (const domain of includedDomains) {
    process.stdout.write(`  Fetching ${domain.uri}...`);

    const response = await fetchDomainCodes(domain.uri);

    if (!response) {
      console.log(" (empty)");
      continue;
    }

    const codes = selectVersionCodes(response, domain.uri);

    if (codes.length === 0) {
      console.log(" (no codes)");
      continue;
    }

    generated.push({
      uri: domain.uri,
      fileName: urnToFileName(domain.uri),
      content: generateFile(domain.uri, codes),
    });
    totalCodes += codes.length;

    console.log(` ${codes.length} codes`);
  }

  if (!fs.existsSync(OUTPUT_DIR)) {
    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  }

  // Replace the generated tables. Keep the hand-written `describe.ts` and the
  // regenerated `index.ts` / `codes-by-domain.ts`.
  const KEEP = new Set(["index.ts", "describe.ts", "codes-by-domain.ts"]);
  for (const file of fs.readdirSync(OUTPUT_DIR)) {
    if (file.endsWith(".ts") && !KEEP.has(file)) {
      fs.unlinkSync(path.join(OUTPUT_DIR, file));
    }
  }
  for (const { fileName, content } of generated) {
    fs.writeFileSync(path.join(OUTPUT_DIR, fileName), content, "utf-8");
  }

  // Generate the domain index (CODES_BY_DOMAIN) + the barrel.
  console.log("\nGenerating codes-by-domain.ts...");
  fs.writeFileSync(
    path.join(OUTPUT_DIR, "codes-by-domain.ts"),
    generateCodesByDomainFile(generated),
    "utf-8",
  );

  console.log("Generating index.ts...");
  const indexContent = generateIndexFile(generated);
  fs.writeFileSync(path.join(OUTPUT_DIR, "index.ts"), indexContent, "utf-8");

  console.log("\n" + "=".repeat(60));
  console.log(`Generated ${generated.length} files in ${OUTPUT_DIR}`);
  console.log(`Total: ${totalCodes} codes`);
  console.log("=".repeat(60));
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
