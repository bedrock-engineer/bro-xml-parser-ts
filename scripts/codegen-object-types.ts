#!/usr/bin/env npx tsx
/**
 * Types and schemas from object schemas. Reads `schemas/object-schemas/<type>-object.schema.json`
 * (copied from bedrock-parsers by `sync-object-schemas.ts`) and writes
 * `src/object-schema/generated/<type>.ts` with:
 *
 *   - the object schema, with only what the reader reads, as an `ObjectSchema`:
 *     with the BRO type it is for, and the namespace of its dispatch documents;
 *   - an interface for each object in it, named after its XSD type, with BRO's own
 *     definition of each field as its doc comment;
 *   - the unit BRO fixes for each number, in the shape of the data (`<TYPE>_UNITS`).
 *
 * A field is `| null` exactly when the schema allows `null`.
 *
 * Usage: npx tsx scripts/codegen-object-types.ts [types…]   (default: every synced type)
 */
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCHEMAS = path.join(ROOT, "schemas/object-schemas");
const OUT = path.join(ROOT, "src/object-schema/generated");
const FORMAT_MAJOR = "2";

/** The BRO type each object schema is for, as the library names it. */
const BRO_TYPES: Record<string, string> = {
  cpt: "CPT",
  gmw: "GMW",
  bhrgt: "BHR-GT",
  bhrg: "BHR-G",
  gld: "GLD",
};

/**
 * The keywords the reader reads (src/object-schema/reader.ts). Everything else is
 * for people or for validating output, and is left out of the schema that ships.
 */
const READ = new Set([
  "type",
  "properties",
  "items",
  "anyOf",
  "minItems",
  "bedrock:format",
  "bedrock:namespaces",
  "bedrock:crs",
  "bedrock:at",
  "bedrock:each",
  "bedrock:decode",
  "bedrock:decoder",
  "bedrock:unit",
  "bedrock:nil",
  "bro:voidReason",
  "bro:registrationObjects",
]);
/** Keywords whose value is data, not schema: kept whole. */
const DATA = new Set([
  "bedrock:namespaces",
  "bedrock:crs",
  "bedrock:decoder",
  "bedrock:nil",
  "bro:registrationObjects",
]);

type Schema = Record<string, unknown>;

const pascal = (name: string) =>
  name.charAt(0).toUpperCase() + name.slice(1).replace(/[^A-Za-z0-9]/g, "_");
const key = (name: string) => (/^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name));

/**
 * A schema node with only what the reader reads. The reader follows a `$ref` only
 * to the row of a CSV block, so only those are kept, with the `$defs` they name. A
 * leaf keeps `properties` empty: the reader reads a nil element as null for a node
 * that has them, as bedrock-parsers' parser does.
 */
function forReading(node: Schema, defs: Record<string, Schema>, used: Set<string>): Schema {
  const out: Schema = {};
  for (const [k, v] of Object.entries(node)) {
    if (!READ.has(k)) continue;
    if (DATA.has(k)) out[k] = v;
    else if (k === "properties") {
      out[k] = node["bedrock:decode"]
        ? {}
        : Object.fromEntries(
            Object.entries(v as Record<string, Schema>).map(([name, p]) => [
              name,
              forReading(p, defs, used),
            ]),
          );
    } else if (k === "items" && node["bedrock:decoder"]) {
      const ref = String((v as Schema)["$ref"]).replace("#/$defs/", "");
      used.add(ref);
      out[k] = { $ref: `#/$defs/${ref}` };
    } else if (k === "items") out[k] = forReading(v as Schema, defs, used);
    else if (k === "anyOf") out[k] = (v as Array<Schema>).map((a) => forReading(a, defs, used));
    else out[k] = v;
  }
  return out;
}

/** A tree of units, in the shape of the data: a unit per number, a tree per object. */
type Units = { [field: string]: string | Units };

/**
 * The unit BRO fixes for each number under `node`, in the shape of the data: an
 * object's fields by name, an array's items in its place, and a CSV block's
 * columns by name. Fields without a number of a fixed unit are left out, and so
 * is a node with none of them (undefined).
 */
function units(node: Schema, defs: Record<string, Schema>): string | Units | undefined {
  if (node["bedrock:decoder"]) {
    const ref = String((node["items"] as Schema)["$ref"]).replace("#/$defs/", "");
    return fields((defs[ref]?.["properties"] ?? {}) as Record<string, Schema>, defs);
  }
  if (node["bedrock:decode"]) {
    const unit = node["bedrock:unit"];
    return typeof unit === "string" ? unit : undefined;
  }
  if (node["items"]) return units(node["items"] as Schema, defs);
  return fields((node["properties"] ?? {}) as Record<string, Schema>, defs);
}

function fields(props: Record<string, Schema>, defs: Record<string, Schema>): Units | undefined {
  const out: Units = {};
  for (const [name, child] of Object.entries(props)) {
    const unit =
      child["bedrock:unit"] && !child["bedrock:decode"]
        ? String(child["bedrock:unit"])
        : units(child, defs);
    if (unit !== undefined) out[name] = unit;
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * The namespace of the documents the schema reads: the one whose path is that of
 * the XSD, which BRO publishes under its target namespace.
 */
function dispatchNamespace(file: string, root: Schema): string {
  const xsd = new URL(String((root["bedrock:source"] as Schema)["xsd"]));
  const dir = xsd.pathname.replace(/\/[^/]*$/, "");
  const namespaces = Object.values(root["bedrock:namespaces"] as Record<string, string>);
  const found = namespaces.find((uri) => new URL(uri).pathname === dir);
  if (!found) throw new Error(`${file}: no namespace at the path of its XSD, ${dir}`);
  return found;
}

/** A doc comment from BRO's definition and what the schema adds to it. */
function doc(s: Schema, indent: string): string {
  const lines: Array<string> = [];
  if (typeof s["description"] === "string") lines.push(...s["description"].split("\n"));
  const extra: Array<string> = [];
  if (s["bedrock:unit"]) extra.push(`In ${String(s["bedrock:unit"])}.`);
  const codeSpace = (
    (s["properties"] as Schema | undefined)?.["codeSpace"] as Schema | undefined
  )?.["const"];
  if (s["bedrock:decode"] === "code" && codeSpace)
    extra.push(`Code list \`${String(codeSpace)}\`.`);
  if (extra.length) lines.push(...(lines.length ? [""] : []), extra.join(" "));
  if (!lines.length) return "";
  if (lines.length === 1) return `${indent}/** ${lines[0]} */\n`;
  return `${indent}/**\n${lines.map((l) => `${indent} *${l ? ` ${l.replaceAll("*/", "*\\/")}` : ""}`).join("\n")}\n${indent} */\n`;
}

function generate(type: string): void {
  const file = `${type}-object.schema.json`;
  const root = JSON.parse(fs.readFileSync(path.join(SCHEMAS, file), "utf-8")) as Schema;
  const format = String(root["bedrock:format"] ?? "");
  if (format.split(".")[0] !== FORMAT_MAJOR) {
    throw new Error(
      `${file}: object schema format ${format || "unknown"}, this generator reads ${FORMAT_MAJOR}.x`,
    );
  }
  const defs = (root["$defs"] ?? {}) as Record<string, Schema>;
  const PREFIX = type.toUpperCase();
  const broType = BRO_TYPES[type];
  if (!broType) throw new Error(`${file}: add the BRO type of ${type} to BRO_TYPES`);
  /** Interfaces by name, in the order they were first needed. */
  const interfaces = new Map<string, string>();
  const imports = new Set<string>();

  const allowsNull = (s: Schema): boolean => {
    const t = s["type"];
    if (t === "null" || (Array.isArray(t) && t.includes("null"))) return true;
    return ((s["anyOf"] ?? []) as Array<Schema>).some(allowsNull);
  };
  const orNull = (t: string, s: Schema) => (allowsNull(s) ? `${t} | null` : t);

  /** The name for an interface with `body`: its XSD type's, unless another shape has that name. */
  function declare(preferred: string, fallback: string, body: string): string {
    for (const name of [preferred, fallback, ...[2, 3, 4, 5].map((n) => `${fallback}${n}`)]) {
      const seen = interfaces.get(name);
      if (seen === undefined) {
        interfaces.set(name, body);
        return name;
      }
      if (seen === body) return name;
    }
    throw new Error(`${file}: no free name for ${preferred}`);
  }

  function leafType(s: Schema): string {
    switch (s["bedrock:decode"]) {
      case "text":
        return "string";
      case "date":
        if (s["bro:voidReason"]) {
          imports.add("VoidReason");
          const reasons = (((defs["VoidReason"]?.["properties"] as Schema)["voidReason"] as Schema)[
            "enum"
          ] ?? []) as Array<string>;
          return `string | VoidReason<${reasons.map((r) => JSON.stringify(r)).join(" | ")}>`;
        }
        return "string";
      case "number":
      case "integer":
      case "quantity":
        return "number";
      case "boolean":
        return "boolean";
      case "code":
        imports.add("Coded");
        return "Coded";
      case "measure":
        imports.add("Measure");
        return "Measure";
      case "gmlLocation":
        imports.add("Location");
        return "Location";
      case "elementName": {
        const names = (s["enum"] ?? []) as Array<string>;
        return names.length ? names.map((n) => JSON.stringify(n)).join(" | ") : "string";
      }
      default:
        throw new Error(`${file}: unknown bedrock:decode ${String(s["bedrock:decode"])}`);
    }
  }

  function typeOf(s: Schema, owner: string, field: string): string {
    if (s["bedrock:decoder"]) {
      const ref = ((s["items"] as Schema)["$ref"] as string).replace("#/$defs/", "");
      return `Array<${record(ref)}>`;
    }
    if (s["bedrock:decode"]) {
      return orNull(leafType(s), s);
    }
    const types = ([] as Array<unknown>).concat(s["type"]);
    if (types.includes("array")) {
      const item = typeOf(s["items"] as Schema, owner, field);
      return `Array<${item.includes(" | ") ? `(${item})` : item}>`;
    }
    const xsdType =
      String(s["bedrock:type"] ?? "")
        .split(":")
        .pop() ?? "";
    const preferred = xsdType ? pascal(xsdType.replace(/_?Type$/, "")) : `${owner}${pascal(field)}`;
    return orNull(object(s, preferred, `${owner}${pascal(field)}`), s);
  }

  /** An interface per object. The doc of where it is goes on the field, so one XSD type is one interface. */
  function object(s: Schema, preferred: string, fallback: string, comment = ""): string {
    const props = s["properties"] as Record<string, Schema>;
    // Children first, so a child's name never depends on where the parent's ends up.
    const fields = Object.entries(props).map(
      ([name, field]) => `${doc(field, "  ")}  ${key(name)}: ${typeOf(field, preferred, name)};`,
    );
    return declare(
      preferred,
      fallback,
      `${comment}export interface @NAME@ {\n${fields.join("\n")}\n}`,
    );
  }

  function record(name: string): string {
    const def = defs[name];
    if (!def) throw new Error(`${file}: no $defs/${name}`);
    const props = def["properties"] as Record<string, Schema>;
    const fields = Object.entries(props).map(([col, cell]) => {
      const t = ([] as Array<string>)
        .concat(cell["type"] as string | Array<string>)
        .filter((x) => x !== "null")[0];
      return `${doc(cell, "  ")}  ${key(col)}: ${orNull(t === "integer" ? "number" : String(t), cell)};`;
    });
    return declare(
      name,
      name,
      `/** One row of a ${name} block. */\nexport interface @NAME@ {\n${fields.join("\n")}\n}`,
    );
  }

  const rootName = object(
    root,
    `${PREFIX}Object`,
    `${PREFIX}Object`,
    `/** A ${PREFIX} entry, as a BRO-XML file holds it. */\n`,
  );
  const declarations = [...interfaces]
    .map(([name, body]) => body.replace("@NAME@", name))
    .reverse();
  const source = root["bedrock:source"] as Schema;
  const used = new Set<string>();
  const shipped = forReading(root, defs, used);
  if (used.size)
    shipped["$defs"] = Object.fromEntries(
      [...used].map((name) => [name, forReading(defs[name] ?? {}, defs, used)]),
    );

  const out = `/**
 * ${PREFIX} types and object schema — GENERATED by scripts/codegen-object-types.ts from
 * schemas/object-schemas/${file}. Do not edit by hand.
 *
 * The object schema is bedrock-parsers', generated from ${String(source["xsd"])}
 * (release ${String(source["version"])}).
 */
/* eslint-disable @typescript-eslint/naming-convention -- names are BRO's */

import type { ${[...imports].sort().join(", ")} } from "../values.js";
import type { ObjectSchema } from "../schema.js";

/** The object schema the reader reads ${PREFIX} files with. */
export const ${PREFIX}_SCHEMA: ObjectSchema<${JSON.stringify(broType)}, ${rootName}> = ${JSON.stringify(
    {
      broType,
      namespace: dispatchNamespace(file, root),
      release: String(source["version"]),
      node: shipped,
    },
  )};

/**
 * The unit BRO fixes for each number of a ${PREFIX}, in the shape of ${rootName}: an
 * object's fields by name, an array's items in place of the array, and a CSV
 * block's columns by name. Only numbers whose unit BRO fixes are in it, which the
 * parser gives as plain numbers in that unit (a \`Measure\` carries its own).
 */
export const ${PREFIX}_UNITS = ${JSON.stringify(units(root, defs) ?? {})} as const;

${declarations.join("\n\n")}
`;
  fs.mkdirSync(OUT, { recursive: true });
  const target = path.join(OUT, `${type}.ts`);
  fs.writeFileSync(target, out, "utf-8");
  execFileSync("npx", ["prettier", "--write", target], { cwd: ROOT, stdio: "ignore" });
  console.log(
    `${type}: wrote ${path.relative(ROOT, target)} (${rootName} and ${interfaces.size - 1} more interfaces)`,
  );
}

const types =
  process.argv.length > 2
    ? process.argv.slice(2)
    : fs.readdirSync(SCHEMAS).map((f) => f.replace("-object.schema.json", ""));
for (const type of types) generate(type);
