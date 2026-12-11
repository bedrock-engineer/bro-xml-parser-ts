# The IR spike

This spike describes each BRO registration type once, in a single file that any
language can use to read BRO/XML. That file is the IR (`ir/<type>.schema.json`).
It is generated from BRO's own XSDs, so a new BRO release means regenerating it,
not rewriting parsers. Five types are covered: CPT, BHR-GT, BHR-G, GMW and GLD.

`FINDINGS.md` is the lab notebook: what was tried, what broke, and why each
decision was made. This file is the map.

## How the parts fit

```
BRO XSDs ─┐
          ├─ emit-ir.ts ──► ir/<type>.schema.json ──┬─ ir-to-ts.ts ──► TS producers ──► JSON
curation ─┘                    (the IR)             ├─ py/bro_ir.py ───────────────────► JSON
                                                    └─ py/project.py ──► Parquet + datapackage.json
BRO refcodes API ── refcodes.ts ──► refcodes/<domain>.json   (codelists, chosen by the IR's version)
```

`emit-ir.ts` walks a type's XSD and writes the IR. The walk is the same one the
library's codegen uses (`scripts/lib/bro-xsd.ts`). Most of the IR follows from the
XSD alone. A few things do not, and those are in `ir/<type>.curation.json`: which
published record defines each CSV block's columns, which element fills an open
O&M slot, and a handful of shape choices. Curation is data, not code. A patch
that no longer matches the XSD fails the emit. The IR is compiled with Ajv in
strict mode before it is written, so a misspelled keyword never reaches a reader.

Every reader works from the IR alone. None of them needs the XSD or the curation
file. The rules a reader follows are in `ir/READER.md`.

## What the IR does

The IR is an ordinary JSON Schema 2020-12 document with extra keywords prefixed
`bro:`. Standard tools ignore the `bro:` keywords, and our readers use them. That
lets one file do four jobs.

**It says how to read the XML.** `bro:at` and `bro:each` are XPaths to the
element or elements a value comes from. `bro:decode` says how to turn its text
into a value (a number, a date, a code with its codelist, a location). `bro:decoder`
describes a CSV block: its columns, their types, units and nil values, copied
from the record definitions BRO publishes. `bro:presence` says what happens when
something is missing. `bro:namespaces` lists the namespaces the XPaths use.

**It says what the output looks like.** The plain JSON Schema part (`type`,
`properties`, `items`, `required`) describes the parsed result. Any JSON Schema
validator in any language can check output against it. Both of our readers are
tested that way, the TypeScript side with Ajv and the Python side with `jsonschema`.

**It carries what other tools need to know about each field.** `bro:unit` is the
unit of a quantity, `bro:domain` the codelist of a code, `bro:occurs` the XSD's
cardinality. `description` and `bro:explanation` hold BRO's own Dutch field
definitions from the XSD. The relational projection uses the units and codelists.
The definitions stay in the IR for anyone who looks a field up, and are not copied
into parsed output.

**It records where it came from.** `bro:source` names the XSD and its release
(`3.2.0` for BHR-G). `refcodes.ts` uses the release to pick codelists of the
matching version, and `check-versions.ts` compares it with what BRO currently
publishes. `bro:format` is the version of the IR format itself, so a reader can
refuse an IR written for rules it does not know.

## The readers

The TypeScript reader is generated. `ir-to-ts.ts` turns an IR into producers in the
library's producer DSL (`src/core/producer.ts`), written to `out/<type>-schema.from-ir.ts`.
TypeScript infers the output type from those producers, the same way the library
does today. Because the type is computed from the code that builds the value, the
two cannot disagree. This is why TypeScript generates code while the other
languages do not.

The Python reader is not generated. `py/bro_ir.py` loads an IR and walks it while
reading the XML with lxml. It is about 450 lines and knows nothing about any
particular BRO type. A Rust or Julia reader would work the same way.

> Both readers produce identical output, warnings included, for every sample
> document. `uv run spike/py/bro_ir.py --check <type>` compares the two and
> validates the result against the IR.

## From documents to tables

`py/project.py` derives tables from the IR and writes one Parquet file per table,
plus a Frictionless `datapackage.json` that describes them with units, codelists
and keys. Each document is one row in the main table, and each array becomes a
child table keyed by the document's `broId` and its position. `py/query.py` asks
questions across documents with DuckDB. How best to get BRO data into a database
is still open; `FINDINGS.md` lists the routes considered.

## Checking the IR

| Script | What it checks |
|---|---|
| `validate.ts <type> out` | TypeScript output is valid against the IR |
| `py/bro_ir.py --check <type>` | Python output equals TypeScript output and is valid against the IR |
| `diff.ts <type>` | every difference from the library's current output |
| `py/coverage.py <types…>` | text and attributes in the sample documents that the IR never reads |
| `check-versions.ts` | each IR is built from BRO's newest schema release |
| `tsc -p spike/tsconfig.json` | the generated producers type-check, units included |

The commands to regenerate everything are under "How to run" in `FINDINGS.md`.
