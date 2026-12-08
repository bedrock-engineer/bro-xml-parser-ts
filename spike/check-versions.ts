#!/usr/bin/env npx tsx
/**
 * Is every IR built from the newest schema BRO publishes? For each target, lists
 * the version directories of its messages XSD on schema.broservices.nl, reads the
 * release (`version` attribute) of each, and compares the newest with the IR's
 * `bro:source.version`. Fetches live, past the XSD cache, so a new BRO release
 * shows up here. Exits 1 when an IR is behind.
 *
 * Usage: npx tsx spike/check-versions.ts
 */
import * as fs from "fs";
import * as path from "path";
import { SPIKE, TARGETS } from "./targets.js";

/** `3.2.0` → [3, 2, 0], for ordering releases. */
function parts(version: string): Array<number> {
  return version.split(".").map((p) => Number.parseInt(p, 10) || 0);
}

function compare(a: string, b: string): number {
  const [pa, pb] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

async function text(url: string): Promise<string | null> {
  const res = await fetch(url);
  return res.ok ? res.text() : null;
}

/** The release of each published version of one messages XSD, by its URL. */
async function releases(xsd: string): Promise<Array<{ url: string; version: string }>> {
  const m = /^(.*\/xsd\/[^/]+\/)[^/]+\/([^/]+)$/.exec(xsd);
  if (!m) throw new Error(`Unexpected XSD URL: ${xsd}`);
  const [, family, file] = m as unknown as [string, string, string];
  const listing = (await text(family)) ?? "";
  const dirs = [...listing.matchAll(/href="([^"./][^"]*)\/"/g)].map((d) => d[1]!);
  const out: Array<{ url: string; version: string }> = [];
  for (const dir of dirs) {
    const url = `${family}${dir}/${file}`;
    const schema = await text(url);
    const version = schema && /<(?:\w+:)?schema\b[^>]*?\sversion="([^"]+)"/.exec(schema)?.[1];
    if (version) out.push({ url, version });
  }
  return out;
}

let behind = 0;
for (const target of Object.values(TARGETS)) {
  const ir = JSON.parse(fs.readFileSync(path.join(SPIKE, `ir/${target.key}.schema.json`), "utf-8")) as {
    "bro:source": { xsd: string; version: string };
  };
  const built = ir["bro:source"].version;
  const published = await releases(target.xsd);
  const newest = published.reduce<(typeof published)[number] | undefined>(
    (best, r) => (!best || compare(r.version, best.version) > 0 ? r : best),
    undefined,
  );
  if (!newest) {
    console.log(`?     ${target.key}: no published releases found`);
    behind++;
  } else if (compare(newest.version, built) > 0) {
    console.log(`BEHIND ${target.key}: built from ${built}, BRO publishes ${newest.version} at ${newest.url}`);
    behind++;
  } else {
    console.log(`ok    ${target.key}: ${built} (${published.map((r) => r.version).join(", ")} published)`);
  }
}
process.exit(behind ? 1 : 0);
