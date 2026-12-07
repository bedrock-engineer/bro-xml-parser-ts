#!/usr/bin/env npx tsx
/**
 * Every difference between the current parser's output (spike/golden) and the IR
 * producers' output (spike/out, from produce.ts), grouped by path with array
 * indices collapsed to `[]`. A golden `{ value, uom }` equal to an IR number counts
 * as the same (a quantity). For targets whose IR deliberately departs from the
 * current output, this is the list to check against the intended changes.
 *
 * Usage: npx tsx spike/diff.ts [cpt|bhrgt|bhrg|gmw|gld]
 */
import * as fs from "fs";
import * as path from "path";
import { isDeepStrictEqual } from "util";
import { SPIKE, fixtures, targetFromArgv } from "./targets.js";

const target = targetFromArgv();
type Kind = "only in current" | "only in IR" | "value differs";
const groups = new Map<string, { kind: Kind; count: number; example: string }>();

const show = (v: unknown): string => JSON.stringify(v)?.slice(0, 70) ?? "undefined";
const isMeasure = (v: unknown): v is { value: number } =>
  typeof v === "object" && v !== null && Object.keys(v).sort().join() === "uom,value";

function note(at: string, kind: Kind, example: string): void {
  const key = `${kind}  ${at.replace(/\/\d+(?=\/|$)/g, "[]")}`;
  const g = groups.get(key) ?? { kind, count: 0, example };
  g.count++;
  groups.set(key, g);
}

function walk(a: unknown, b: unknown, at: string): void {
  if (isMeasure(a) && typeof b === "number" && a.value === b) return;
  if (isDeepStrictEqual(a, b)) return;
  const bothObjects = typeof a === "object" && typeof b === "object" && a !== null && b !== null;
  if (!bothObjects || Array.isArray(a) !== Array.isArray(b)) {
    note(at, "value differs", `${show(a)} → ${show(b)}`);
    return;
  }
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  for (const k of new Set([...Object.keys(ra), ...Object.keys(rb)])) {
    if (!(k in rb)) note(`${at}/${k}`, "only in current", show(ra[k]));
    else if (!(k in ra)) note(`${at}/${k}`, "only in IR", show(rb[k]));
    else walk(ra[k], rb[k], `${at}/${k}`);
  }
}

for (const [name] of fixtures(target)) {
  const { dataType: _d, meta: _m, ...golden } = JSON.parse(
    fs.readFileSync(path.join(SPIKE, "golden", target.key, `${name}.json`), "utf-8"),
  );
  const { warnings: _w, ...ir } = JSON.parse(
    fs.readFileSync(path.join(SPIKE, "out", target.key, `${name}.json`), "utf-8"),
  );
  walk(golden, ir, "");
}

const rows = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
console.log(`${target.key}: ${rows.length} differing paths`);
for (const [key, g] of rows) console.log(`  ${key}  (×${g.count})  e.g. ${g.example}`);
